import aslSeqModel from '@/assets/models/asl-seq.json';
import aslModel from '@/assets/models/asl.json';
import fslSeqModel from '@/assets/models/fsl-seq.json';
import fslModel from '@/assets/models/fsl.json';
import type { CustomSign, SignLanguage } from '@/lib/types';

import {
  getActiveCustomSigns,
  matchCustomDynamic,
  matchCustomStatic,
} from './custom-signs';
import { ASL_STARTER_DYNAMIC_LABELS, classifyStarterDynamicAsl } from './dynamic-starter';
import { createRecognizer, isUsableModel, type Recognizer } from './recognizer';
import {
  createSequenceRecognizer,
  isUsableGruModel,
  isUsableSeqModel,
  sequenceV1,
  type Segment,
  type SeqPrediction,
  type SequenceRecognizer,
} from './sequence';
import type { DynamicClassifierFn } from './temporal-engine';

const RAW_MODELS: Record<SignLanguage, unknown> = {
  asl: aslModel,
  fsl: fslModel,
};

const RAW_SEQ_MODELS: Record<SignLanguage, unknown> = {
  asl: aslSeqModel,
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
): Recognizer {
  const base = getBaseRecognizer(language);
  const customStatic = resolveCustomSigns(language, customSigns).filter(
    (s) => s.motion === 'static',
  );
  if (customStatic.length === 0) return base;

  const combinedLabels = new Set<string>([
    ...base.labels,
    ...customStatic.map((s) => s.slug),
  ]);

  return {
    source: 'model',
    labels: combinedLabels,
    predict(features, allowed) {
      const customPred = matchCustomStatic(features, customStatic, allowed);
      const basePred = base.predict(features, allowed);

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
 * Classify a completed motion segment for the given language.
 * Combines the trained `visualingo-gru-v1`/`visualingo-seq-v1` model (or ASL starter
 * heuristic) with any published admin-trained custom dynamic signs for that language.
 */
export function evaluateDynamicSegment(
  language: SignLanguage,
  segment: Segment,
  customSigns?: CustomSign[] | null,
): DynamicEvaluation {
  const seqRec = getSequenceRecognizer(language);
  let baseEval: DynamicEvaluation;

  if (seqRec.available) {
    const vec = sequenceV1(segment.frames, segment.durationMs, seqRec.frames);
    baseEval = {
      prediction: vec
        ? seqRec.predict(vec)
        : { label: null, confidence: 0, best: null, margin: 0 },
      source: 'model',
    };
  } else if (language === 'asl') {
    baseEval = { prediction: classifyStarterDynamicAsl(segment), source: 'starter' };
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
): DynamicClassifierFn {
  const source = getDynamicSource(language, customSigns);
  const labels = getDynamicLabels(language, customSigns);
  return {
    source,
    labels,
    classify: (segment) => evaluateDynamicSegment(language, segment, customSigns).prediction,
  };
}

export function getDynamicSource(
  language: SignLanguage,
  customSigns?: CustomSign[] | null,
): 'model' | 'starter' | 'none' {
  if (getSequenceRecognizer(language).available) return 'model';
  const hasCustomDyn = resolveCustomSigns(language, customSigns).some(
    (s) => s.motion === 'dynamic',
  );
  if (hasCustomDyn) return 'model';
  return language === 'asl' ? 'starter' : 'none';
}

export function getDynamicLabels(
  language: SignLanguage,
  customSigns?: CustomSign[] | null,
): string[] {
  const seqRec = getSequenceRecognizer(language);
  const baseLabels = seqRec.available
    ? Array.from(seqRec.labels).filter((l) => !l.startsWith('_'))
    : language === 'asl'
      ? [...ASL_STARTER_DYNAMIC_LABELS]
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
): boolean {
  return (
    getRecognizer(language, customSigns).labels.has(label) ||
    getDynamicLabels(language, customSigns).includes(label)
  );
}
