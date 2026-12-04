import aslModel from '@/assets/models/asl.json';
import fslModel from '@/assets/models/fsl.json';
import type { SignLanguage } from '@/lib/types';

import { createRecognizer, type Recognizer } from './recognizer';

const RAW_MODELS: Record<SignLanguage, unknown> = {
  asl: aslModel,
  fsl: fslModel,
};

const cache: Partial<Record<SignLanguage, Recognizer>> = {};

export function getRecognizer(language: SignLanguage): Recognizer {
  let rec = cache[language];
  if (!rec) {
    rec = createRecognizer(RAW_MODELS[language]);
    cache[language] = rec;
  }
  return rec;
}

export function isSignRecognizable(language: SignLanguage, label: string): boolean {
  return getRecognizer(language).labels.has(label);
}
