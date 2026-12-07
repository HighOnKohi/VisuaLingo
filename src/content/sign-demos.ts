import rawDemos from '@/assets/demos/sign-demos.json';
import type { SignLanguage } from '@/lib/types';
import {
  getDynamicLabels,
  getDynamicSource,
  getRecognizer,
  getTrainedDynamicLabels,
  getTrainedStaticLabels,
} from '@/recognition/models';
import { filterStaticLabelsForMode, type RecognitionMode } from '@/recognition/modes';

import { findVocabById } from './vocabulary';

export interface SignDemoFrame {
  /** Primary hand: 21 normalized [x, y] points in [0..1] viewport. */
  a: [number, number][];
  /** Optional secondary hand: 21 normalized [x, y] points in [0..1] viewport. */
  b?: [number, number][];
}

export interface SignDemoData {
  kind: 'static' | 'dynamic';
  hands: 1 | 2;
  durationMs: number;
  frames: SignDemoFrame[];
  source: string;
}

interface SignDemoBundle {
  version: number;
  asl: Record<string, SignDemoData>;
  fsl: Record<string, SignDemoData>;
}

const DEMOS = rawDemos as unknown as SignDemoBundle;

export function getSignDemo(language: SignLanguage, label: string): SignDemoData | null {
  const table = DEMOS[language];
  if (!table) return null;
  return table[label] ?? table[label.toUpperCase()] ?? null;
}

export interface SupportedSignInfo {
  id: string;
  gloss: string;
  english: string;
  motion: 'static' | 'dynamic';
  hands: 1 | 2;
  backing: 'trained' | 'starter';
  instructions: string;
  previewMediaUrl?: string;
  referenceUrl?: string;
  referenceLabel?: string;
  demo: SignDemoData | null;
}

/**
 * Build the complete user-facing list of signs currently recognizable in the chosen
 * language & recognition mode, accurately tagging each sign as Trained AI vs. Starter.
 */
export function getSupportedSignCatalog(
  language: SignLanguage,
  mode: RecognitionMode,
): SupportedSignInfo[] {
  const staticRec = getRecognizer(language);
  const trainedStatic = getTrainedStaticLabels(language);
  const trainedDynamic = getTrainedDynamicLabels(language);
  const dynSource = getDynamicSource(language);

  const staticIds = filterStaticLabelsForMode(mode, staticRec.labels);
  const dynamicIds = mode === 'alphabet' ? [] : getDynamicLabels(language);

  const byId = new Map<string, SupportedSignInfo>();

  const addEntry = (id: string, motion: 'static' | 'dynamic', backing: 'trained' | 'starter') => {
    const vocab = findVocabById(language, id);
    const demo = getSignDemo(language, id);
    // Only surface signs that actually have a visual preview (Lifeprint photo/video or animated landmark demo)
    if (!vocab?.previewMediaUrl && !demo) return;
    const existing = byId.get(id);
    if (existing && existing.backing === 'trained' && backing !== 'trained') return;
    byId.set(id, {
      id,
      gloss: vocab?.gloss ?? id.toUpperCase(),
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
    });
  };

  for (const id of dynamicIds) {
    const backing =
      dynSource === 'model' && trainedDynamic.has(id) ? 'trained' : 'starter';
    addEntry(id, 'dynamic', backing);
  }
  for (const id of staticIds) {
    const backing =
      staticRec.source === 'model' && trainedStatic.has(id) ? 'trained' : 'starter';
    addEntry(id, 'static', backing);
  }

  return Array.from(byId.values()).sort((a, b) => {
    // Trained AI first, then dynamic before static, then alphabetical by English meaning
    if (a.backing !== b.backing) return a.backing === 'trained' ? -1 : 1;
    if (a.motion !== b.motion) return a.motion === 'dynamic' ? -1 : 1;
    return a.english.localeCompare(b.english);
  });
}
