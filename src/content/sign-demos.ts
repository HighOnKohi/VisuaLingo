import rawDemos from '@/assets/demos/sign-demos.json';
import type { SignDemoData, SignDemoFrame, SignLanguage } from '@/lib/types';
import { getCustomSignById } from '@/recognition/custom-signs';
import {
  getCustomDynamicLabels,
  getCustomStaticLabels,
  getDynamicLabels,
  getDynamicSource,
  getRecognizer,
  getTrainedDynamicLabels,
  getTrainedStaticLabels,
} from '@/recognition/models';
import { filterStaticLabelsForMode, type RecognitionMode } from '@/recognition/modes';

import { findVocabById } from './vocabulary';

export type { SignDemoData, SignDemoFrame };

interface SignDemoBundle {
  version: number;
  fsl: Record<string, SignDemoData>;
}

const DEMOS = rawDemos as unknown as SignDemoBundle;

export function getSignDemo(language: SignLanguage, label: string): SignDemoData | null {
  const custom = getCustomSignById(language, label);
  if (custom?.demo && custom.demo.frames?.length > 0) {
    return custom.demo;
  }
  const table = DEMOS[language];
  if (!table) return null;
  return table[label] ?? table[label.toUpperCase()] ?? null;
}

export interface SupportedSignInfo {
  id: string;
  gloss: string;
  filipino: string;
  english: string;
  motion: 'static' | 'dynamic';
  hands: 1 | 2;
  backing: 'trained' | 'custom' | 'starter';
  instructions: string;
  previewMediaUrl?: string;
  referenceUrl?: string;
  referenceLabel?: string;
  demo: SignDemoData | null;
  sampleCount?: number;
  consistencyScore?: number | null;
}

const BACKING_RANK: Record<SupportedSignInfo['backing'], number> = {
  custom: 0,
  trained: 1,
  starter: 2,
};

/**
 * Build the complete user-facing list of signs currently recognizable in the chosen
 * language & recognition mode, accurately tagging each sign as Custom AI, Trained AI, or Starter.
 */
export function getSupportedSignCatalog(
  language: SignLanguage,
  mode: RecognitionMode,
): SupportedSignInfo[] {
  const staticRec = getRecognizer(language);
  const trainedStatic = getTrainedStaticLabels(language);
  const trainedDynamic = getTrainedDynamicLabels(language);
  const customStatic = getCustomStaticLabels(language);
  const customDynamic = getCustomDynamicLabels(language);
  const dynSource = getDynamicSource(language);

  const staticIds = filterStaticLabelsForMode(mode, staticRec.labels);
  const dynamicIds = mode === 'alphabet' || mode === 'static' ? [] : getDynamicLabels(language);

  const byId = new Map<string, SupportedSignInfo>();

  const addEntry = (
    id: string,
    motion: 'static' | 'dynamic',
    backing: SupportedSignInfo['backing'],
  ) => {
    const vocab = findVocabById(language, id);
    const demo = getSignDemo(language, id);
    const customRow = getCustomSignById(language, id);
    // Only surface signs that actually have a visual preview (video/image link or animated landmark demo)
    if (!vocab?.previewMediaUrl && !demo) return;
    const existing = byId.get(id);
    if (existing && BACKING_RANK[existing.backing] < BACKING_RANK[backing]) return;
    byId.set(id, {
      id,
      gloss: vocab?.gloss ?? id.toUpperCase(),
      filipino: vocab?.filipino ?? vocab?.english ?? id,
      english: vocab?.english ?? id,
      motion,
      hands: demo?.hands ?? vocab?.hands ?? 1,
      backing,
      instructions:
        vocab?.instructions ??
        (motion === 'dynamic'
          ? 'Perform the movement clearly in frame and pause briefly when finished.'
          : 'Form the handshape clearly and hold steady for half a second.'),
      previewMediaUrl: vocab?.previewMediaUrl,
      referenceUrl: vocab?.referenceUrl,
      referenceLabel: vocab?.referenceLabel,
      demo,
      sampleCount: customRow?.sample_count,
      consistencyScore: customRow?.consistency_score,
    });
  };

  for (const id of dynamicIds) {
    const backing: SupportedSignInfo['backing'] = customDynamic.has(id)
      ? 'custom'
      : dynSource === 'model' && trainedDynamic.has(id)
        ? 'trained'
        : 'starter';
    addEntry(id, 'dynamic', backing);
  }
  for (const id of staticIds) {
    const backing: SupportedSignInfo['backing'] = customStatic.has(id)
      ? 'custom'
      : staticRec.source === 'model' && trainedStatic.has(id)
        ? 'trained'
        : 'starter';
    addEntry(id, 'static', backing);
  }

  return Array.from(byId.values()).sort((a, b) => {
    // Custom AI & Trained AI first, then dynamic before static, then alphabetical by Filipino label
    if (BACKING_RANK[a.backing] !== BACKING_RANK[b.backing]) {
      return BACKING_RANK[a.backing] - BACKING_RANK[b.backing];
    }
    if (a.motion !== b.motion) return a.motion === 'dynamic' ? -1 : 1;
    return a.filipino.localeCompare(b.filipino);
  });
}
