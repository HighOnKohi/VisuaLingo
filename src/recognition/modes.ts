/**
 * Explicit recognition modes and strict label-category isolation.
 *
 * Separating Alphabet, Word, Phrase, and Practice modes prevents the static alphabet
 * classifier from overriding words/phrases and keeps dynamic signs from leaking into
 * fingerspelling.
 */
import type { SignLanguage } from '../lib/types';

export type RecognitionMode = 'alphabet' | 'word' | 'phrase' | 'practice';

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
    description: 'Recognize individual static and dynamic vocabulary signs. Alphabet letters cannot override words.',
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
 * Returns `null` only in open `practice` mode (meaning unrestricted), or a concrete
 * allow-list enforcing strict output isolation in `alphabet`, `word`, and `phrase` modes.
 */
export function filterStaticLabelsForMode(
  mode: RecognitionMode,
  availableStaticLabels: Iterable<string>,
  explicitAllowed?: string[] | null,
): string[] {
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
  if (mode === 'alphabet') return false;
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
