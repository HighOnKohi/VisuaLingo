import aslSeqModel from '@/assets/models/asl-seq.json';
import aslModel from '@/assets/models/asl.json';
import fslSeqModel from '@/assets/models/fsl-seq.json';
import fslModel from '@/assets/models/fsl.json';
import type { SignLanguage } from '@/lib/types';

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

export function getRecognizer(language: SignLanguage): Recognizer {
  let rec = staticCache[language];
  if (!rec) {
    rec = createRecognizer(RAW_MODELS[language]);
    staticCache[language] = rec;
  }
  return rec;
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
 * Uses the trained `visualingo-seq-v1` model when installed; otherwise falls back to the
 * conservative ASL starter dynamic recognizer (ASL only — never reused for FSL).
 */
export function evaluateDynamicSegment(language: SignLanguage, segment: Segment): DynamicEvaluation {
  const seqRec = getSequenceRecognizer(language);
  if (seqRec.available) {
    const vec = sequenceV1(segment.frames, segment.durationMs, seqRec.frames);
    if (!vec) {
      return {
        prediction: { label: null, confidence: 0, best: null, margin: 0 },
        source: 'model',
      };
    }
    return { prediction: seqRec.predict(vec), source: 'model' };
  }
  if (language === 'asl') {
    return { prediction: classifyStarterDynamicAsl(segment), source: 'starter' };
  }
  return {
    prediction: { label: null, confidence: 0, best: null, margin: 0 },
    source: 'none',
  };
}

/** Build a ready-to-inject dynamic classifier adapter for TemporalRecognitionEngine. */
export function getDynamicClassifier(language: SignLanguage): DynamicClassifierFn {
  const source = getDynamicSource(language);
  const labels = getDynamicLabels(language);
  return {
    source,
    labels,
    classify: (segment) => evaluateDynamicSegment(language, segment).prediction,
  };
}

export function getDynamicSource(language: SignLanguage): 'model' | 'starter' | 'none' {
  if (getSequenceRecognizer(language).available) return 'model';
  return language === 'asl' ? 'starter' : 'none';
}

export function getDynamicLabels(language: SignLanguage): string[] {
  const seqRec = getSequenceRecognizer(language);
  if (seqRec.available) return Array.from(seqRec.labels).filter((l) => !l.startsWith('_'));
  return language === 'asl' ? [...ASL_STARTER_DYNAMIC_LABELS] : [];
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

export function isSignRecognizable(language: SignLanguage, label: string): boolean {
  return (
    getRecognizer(language).labels.has(label) ||
    getDynamicLabels(language).includes(label)
  );
}
