/**
 * Explicit recognition modes and strict category / temporal isolation.
 *
 * Workspace modes:
 *  - 'mixed'   (default): arbitrates static handshapes AND dynamic movement signs seamlessly
 *  - 'static'           : recognizes held handshapes & letters A-Z while ignoring movement
 *  - 'dynamic'          : recognizes movement-based temporal signs while blocking single frames
 *
 * Legacy / specialized category modes preserved for translator & guided lesson/quiz flows:
 *  - 'alphabet', 'word', 'phrase', 'practice'
 */
import type { SignLanguage } from '../lib/types';

export type PrimaryRecognitionMode = 'mixed' | 'static' | 'dynamic';

export type RecognitionMode =
  | PrimaryRecognitionMode
  | 'alphabet'
  | 'word'
  | 'phrase'
  | 'practice';

export const PRIMARY_MODES: PrimaryRecognitionMode[] = ['mixed', 'static', 'dynamic'];

export interface ModeConfig {
  mode: RecognitionMode;
  label: string;
  shortLabel: string;
  description: string;
  allowStatic: boolean;
  allowDynamic: boolean;
  /** Minimum steady hold duration (ms) for static handshapes in this mode. */
  staticHoldMs: number;
  /** Cooldown (ms) after committing any sign in this mode. */
  cooldownMs: number;
}

export const MODE_CONFIGS: Record<RecognitionMode, ModeConfig> = {
  mixed: {
    mode: 'mixed',
    label: 'Mixed',
    shortLabel: 'Mixed',
    description:
      'Automatically switches between steady handshapes and movement signs without stray letters during motion.',
    allowStatic: true,
    allowDynamic: true,
    staticHoldMs: 580,
    cooldownMs: 800,
  },
  static: {
    mode: 'static',
    label: 'Static',
    shortLabel: 'Static',
    description:
      'Recognizes held handshapes, numbers, and letters A–Z. Movement signs are ignored.',
    allowStatic: true,
    allowDynamic: false,
    staticHoldMs: 500,
    cooldownMs: 650,
  },
  dynamic: {
    mode: 'dynamic',
    label: 'Dynamic',
    shortLabel: 'Dynamic',
    description:
      'Tracks temporal movement sequences for motion words and phrases. Single-frame static poses are suppressed.',
    allowStatic: false,
    allowDynamic: true,
    staticHoldMs: 0,
    cooldownMs: 850,
  },
  alphabet: {
    mode: 'alphabet',
    label: 'Alphabet',
    shortLabel: 'A–Z',
    description: 'Fingerspell static letters A–Z only. Movement words and phrases are disabled.',
    allowStatic: true,
    allowDynamic: false,
    staticHoldMs: 500,
    cooldownMs: 700,
  },
  word: {
    mode: 'word',
    label: 'Words',
    shortLabel: 'Words',
    description:
      'Recognize individual static and dynamic vocabulary signs. Alphabet letters cannot override words.',
    allowStatic: true,
    allowDynamic: true,
    staticHoldMs: 650,
    cooldownMs: 900,
  },
  phrase: {
    mode: 'phrase',
    label: 'Phrases',
    shortLabel: 'Phrases',
    description: 'Recognize controlled multi-sign sequences without stray alphabet predictions.',
    allowStatic: true,
    allowDynamic: true,
    staticHoldMs: 650,
    cooldownMs: 850,
  },
  practice: {
    mode: 'practice',
    label: 'Practice',
    shortLabel: 'Practice',
    description: 'Guided lesson, quiz, and free practice mode with optional target sign.',
    allowStatic: true,
    allowDynamic: true,
    staticHoldMs: 750,
    cooldownMs: 800,
  },
};

export function isAlphabetLabel(label: string): boolean {
  return /^[A-Z]$/.test(label);
}

export function isNumberLabel(label: string): boolean {
  return /^(?:[0-9]|10)$/.test(label);
}

export function isBackgroundLabel(label: string): boolean {
  return label.startsWith('_');
}

/** Vocabulary words (static or dynamic), excluding single letters, digits, and background classes. */
export function isWordLabel(label: string): boolean {
  return !isBackgroundLabel(label) && !isAlphabetLabel(label) && !isNumberLabel(label);
}

/**
 * Filter a set of available static recognizer labels according to the active mode.
 */
export function filterStaticLabelsForMode(
  mode: RecognitionMode,
  availableStaticLabels: Iterable<string>,
  explicitAllowed?: string[] | null,
): string[] {
  if (mode === 'dynamic') return [];

  const pool =
    explicitAllowed && explicitAllowed.length > 0
      ? explicitAllowed.filter((l) => !isBackgroundLabel(l))
      : Array.from(availableStaticLabels).filter((l) => !isBackgroundLabel(l));

  if (mode === 'alphabet') {
    return pool.filter(isAlphabetLabel);
  }
  if (mode === 'word' || mode === 'phrase') {
    return pool.filter(isWordLabel);
  }
  return pool;
}

/**
 * Check whether a dynamic prediction label is permitted in the active mode.
 */
export function isDynamicLabelAllowedInMode(
  mode: RecognitionMode,
  label: string,
  explicitAllowed?: string[] | null,
): boolean {
  if (isBackgroundLabel(label)) return false;
  if (mode === 'alphabet' || mode === 'static') return false;
  if (explicitAllowed && explicitAllowed.length > 0) {
    return explicitAllowed.includes(label);
  }
  if (mode === 'word' || mode === 'phrase') {
    return isWordLabel(label);
  }
  return true;
}

/**
 * Helper to check if a target label in practice/quiz mode is handled primarily by dynamic recognition.
 */
export function isTargetDynamic(
  language: SignLanguage,
  targetLabel: string | null | undefined,
  dynamicLabels: Iterable<string>,
): boolean {
  if (!targetLabel) return false;
  void language;
  for (const lbl of dynamicLabels) {
    if (lbl === targetLabel) return true;
  }
  return false;
}
