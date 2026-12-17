import fslSeqModel from '@/assets/models/fsl-seq.json';
import fslModel from '@/assets/models/fsl.json';
import type { CustomSign, SignLanguage } from '@/lib/types';

import { getDisabledBuiltInSignIds } from './built-in-signs';
import {
  getActiveCustomSigns,
  matchCustomDynamic,
  matchCustomStatic,
} from './custom-signs';
import { createRecognizer, isUsableModel, type Recognizer } from './recognizer';
import {
  createSequenceRecognizer,
  isUsableGruModel,
  isUsableSeqModel,
  sequenceV1Timed,
  type Segment,
  type SeqPrediction,
  type SequenceRecognizer,
} from './sequence';
import type { DynamicClassifierFn } from './temporal-engine';

const RAW_MODELS: Record<SignLanguage, unknown> = {
  fsl: fslModel,
};

const RAW_SEQ_MODELS: Record<SignLanguage, unknown> = {
  fsl: fslSeqModel,
};

const staticCache: Partial<Record<SignLanguage, Recognizer>> = {};
const seqCache: Partial<Record<SignLanguage, SequenceRecognizer>> = {};

function resolveCustomSigns(
  language: SignLanguage,
  explicit?: CustomSign[] | null,
): CustomSign[] {
  const pool = explicit ?? getActiveCustomSigns(language);
  return pool.filter(
    (s) => s.language === language && s.is_published && Array.isArray(s.prototypes) && s.prototypes.length > 0,
  );
}

function resolveDisabledSet(
  language: SignLanguage,
  explicit?: Iterable<string> | null,
): Set<string> {
  return explicit != null ? new Set(explicit) : getDisabledBuiltInSignIds(language);
}

function getBaseRecognizer(language: SignLanguage): Recognizer {
  let rec = staticCache[language];
  if (!rec) {
    rec = createRecognizer(RAW_MODELS[language]);
    staticCache[language] = rec;
  }
  return rec;
}

export function getRecognizer(
  language: SignLanguage,
  customSigns?: CustomSign[] | null,
  disabledSignIds?: Iterable<string> | null,
): Recognizer {
  const base = getBaseRecognizer(language);
  const customStatic = resolveCustomSigns(language, customSigns).filter(
    (s) => s.motion === 'static',
  );
  const disabled = resolveDisabledSet(language, disabledSignIds);
  if (customStatic.length === 0 && disabled.size === 0) return base;

  const activeBaseLabels = Array.from(base.labels).filter((l) => !disabled.has(l));
  const combinedLabels = new Set<string>([
    ...activeBaseLabels,
    ...customStatic.map((s) => s.slug),
  ]);

  return {
    source: base.source === 'model' || customStatic.length > 0 ? 'model' : base.source,
    labels: combinedLabels,
    predict(features, allowed) {
      const customPred =
        customStatic.length > 0
          ? matchCustomStatic(features, customStatic, allowed)
          : { label: null, confidence: 0, matches: [] };
      const baseAllowed = allowed
        ? allowed.filter((l) => !disabled.has(l))
        : activeBaseLabels;
      let basePred =
        baseAllowed.length === 0
          ? { label: null, confidence: 0, matches: [] }
          : base.predict(features, baseAllowed);
      if (basePred.label && disabled.has(basePred.label)) {
        basePred = { label: null, confidence: 0, matches: [] };
      }

      if (customPred.label) {
        if (!basePred.label) return customPred;
        if (customPred.label === basePred.label) {
          return {
            label: customPred.label,
            confidence: Math.max(customPred.confidence, basePred.confidence),
            matches: Array.from(new Set([...basePred.matches, ...customPred.matches])),
          };
        }
        if (
          base.source === 'starter' ||
          (customPred.confidence >= 0.88 && customPred.confidence > basePred.confidence + 0.05)
        ) {
          return customPred;
        }
      }
      return basePred;
    },
  };
}

export function getSequenceRecognizer(language: SignLanguage): SequenceRecognizer {
  let rec = seqCache[language];
  if (!rec) {
    rec = createSequenceRecognizer(RAW_SEQ_MODELS[language]);
    seqCache[language] = rec;
  }
  return rec;
}

export interface DynamicEvaluation {
  prediction: SeqPrediction;
  source: 'model' | 'starter' | 'none';
}

/**
 * Classify a completed motion segment for FSL.
 * Combines the trained `visualingo-gru-v1`/`visualingo-seq-v1` model with any
 * published admin-trained custom dynamic signs.
 */
export function evaluateDynamicSegment(
  language: SignLanguage,
  segment: Segment,
  customSigns?: CustomSign[] | null,
  disabledSignIds?: Iterable<string> | null,
): DynamicEvaluation {
  const seqRec = getSequenceRecognizer(language);
  const disabled = resolveDisabledSet(language, disabledSignIds);
  let baseEval: DynamicEvaluation;

  if (seqRec.available) {
    const vec = sequenceV1Timed(segment.frames, segment.timestamps, segment.durationMs, seqRec.frames);
    let pred: SeqPrediction = vec
      ? seqRec.predict(vec)
      : { label: null, confidence: 0, best: null, margin: 0 };
    if (
      (pred.label && disabled.has(pred.label)) ||
      (pred.best && disabled.has(pred.best) && !pred.label)
    ) {
      pred = { label: null, confidence: 0, best: null, margin: 0 };
    }
    baseEval = {
      prediction: pred,
      source: 'model',
    };
  } else {
    baseEval = {
      prediction: { label: null, confidence: 0, best: null, margin: 0 },
      source: 'none',
    };
  }

  const customDynamic = resolveCustomSigns(language, customSigns).filter(
    (s) => s.motion === 'dynamic',
  );
  if (customDynamic.length === 0) return baseEval;

  const customPred = matchCustomDynamic(segment, customDynamic);
  if (customPred.label) {
    if (!baseEval.prediction.label || baseEval.source === 'starter') {
      return { prediction: customPred, source: 'model' };
    }
    if (customPred.label === baseEval.prediction.label) {
      return {
        prediction: {
          ...baseEval.prediction,
          confidence: Math.max(baseEval.prediction.confidence, customPred.confidence),
        },
        source: 'model',
      };
    }
    if (customPred.confidence > baseEval.prediction.confidence + 0.08) {
      return { prediction: customPred, source: 'model' };
    }
  }

  if (baseEval.source === 'none') {
    return { prediction: customPred, source: 'model' };
  }
  return baseEval;
}

/** Build a ready-to-inject dynamic classifier adapter for TemporalRecognitionEngine. */
export function getDynamicClassifier(
  language: SignLanguage,
  customSigns?: CustomSign[] | null,
  disabledSignIds?: Iterable<string> | null,
): DynamicClassifierFn {
  const source = getDynamicSource(language, customSigns, disabledSignIds);
  const labels = getDynamicLabels(language, customSigns, disabledSignIds);
  return {
    source,
    labels,
    classify: (segment) =>
      evaluateDynamicSegment(language, segment, customSigns, disabledSignIds).prediction,
  };
}

export function getDynamicSource(
  language: SignLanguage,
  customSigns?: CustomSign[] | null,
  disabledSignIds?: Iterable<string> | null,
): 'model' | 'starter' | 'none' {
  const disabled = resolveDisabledSet(language, disabledSignIds);
  const seqRec = getSequenceRecognizer(language);
  const hasEnabledBase =
    seqRec.available &&
    Array.from(seqRec.labels).some((l) => !l.startsWith('_') && !disabled.has(l));
  if (hasEnabledBase) return 'model';
  const hasCustomDyn = resolveCustomSigns(language, customSigns).some(
    (s) => s.motion === 'dynamic',
  );
  if (hasCustomDyn) return 'model';
  return 'none';
}

export function getDynamicLabels(
  language: SignLanguage,
  customSigns?: CustomSign[] | null,
  disabledSignIds?: Iterable<string> | null,
): string[] {
  const disabled = resolveDisabledSet(language, disabledSignIds);
  const seqRec = getSequenceRecognizer(language);
  const baseLabels = seqRec.available
    ? Array.from(seqRec.labels).filter((l) => !l.startsWith('_') && !disabled.has(l))
    : [];
  const customLabels = resolveCustomSigns(language, customSigns)
    .filter((s) => s.motion === 'dynamic')
    .map((s) => s.slug);
  return Array.from(new Set([...baseLabels, ...customLabels]));
}

export function getTrainedStaticLabels(language: SignLanguage): Set<string> {
  const raw = RAW_MODELS[language];
  if (isUsableModel(raw)) {
    return new Set(raw.labels.filter((l) => !l.startsWith('_')));
  }
  return new Set();
}

export function getTrainedDynamicLabels(language: SignLanguage): Set<string> {
  const raw = RAW_SEQ_MODELS[language];
  if (isUsableGruModel(raw) || isUsableSeqModel(raw)) {
    return new Set(raw.labels.filter((l) => !l.startsWith('_')));
  }
  return new Set();
}

export function getCustomStaticLabels(
  language: SignLanguage,
  customSigns?: CustomSign[] | null,
): Set<string> {
  return new Set(
    resolveCustomSigns(language, customSigns)
      .filter((s) => s.motion === 'static')
      .map((s) => s.slug),
  );
}

export function getCustomDynamicLabels(
  language: SignLanguage,
  customSigns?: CustomSign[] | null,
): Set<string> {
  return new Set(
    resolveCustomSigns(language, customSigns)
      .filter((s) => s.motion === 'dynamic')
      .map((s) => s.slug),
  );
}

export function isSignRecognizable(
  language: SignLanguage,
  label: string,
  customSigns?: CustomSign[] | null,
  disabledSignIds?: Iterable<string> | null,
): boolean {
  return (
    getRecognizer(language, customSigns, disabledSignIds).labels.has(label) ||
    getDynamicLabels(language, customSigns, disabledSignIds).includes(label)
  );
}
