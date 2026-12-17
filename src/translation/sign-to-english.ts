/**
 * Feature A: Mode-isolated Sign Language -> English translation engine.
 *
 * Explicit modes prevent letter/word/phrase conflicts:
 *  - 'alphabet' : accepts ONLY letters A-Z; outputs fingerspelled text (never phrases)
 *  - 'word'     : accepts ONLY vocabulary words (static & dynamic); blocks stray letters/digits
 *  - 'phrase'   : accepts ONLY vocabulary signs (blocks stray letters); prefix-aware controlled
 *                 phrase decoder that signals incomplete phrases instead of finalizing prematurely
 *
 * Never invents translations or forces uncertain predictions into vocabulary words.
 */
import { findVocabById, PHRASES, type VocabEntry } from '../content/vocabulary';
import type { SignLanguage } from '../lib/types';
import { isBuiltInSignDisabled } from '../recognition/built-in-signs';
import { getCustomSignById } from '../recognition/custom-signs';
import {
  isAlphabetLabel,
  isBackgroundLabel,
  isWordLabel,
  type RecognitionMode,
} from '../recognition/modes';
import type { RecognitionEvent } from '../recognition/temporal-engine';

export const UNCERTAIN_MESSAGE = 'Sign not recognized. Please try again.';

export type TranslatorMode = Exclude<RecognitionMode, 'practice'>;

export interface RecognizedToken {
  id: string;
  gloss: string;
  filipino?: string;
  english: string;
  confidence: number;
  kind: 'static' | 'dynamic';
  source: 'model' | 'starter';
  at: number;
}

export interface TranslationOutput {
  kind: 'empty' | 'phrase' | 'phrase-in-progress' | 'single' | 'fingerspell' | 'gloss-sequence';
  filipino: string;
  english: string;
  grammarNote?: string;
  matchedPhraseId?: string;
  /** Next valid sign glosses when building a partial phrase in Phrase Mode. */
  nextExpected?: string[];
}

export interface SessionUpdate {
  mode: TranslatorMode;
  committed: RecognizedToken | null;
  status: 'idle' | 'holding' | 'recognized' | 'uncertain';
  statusMessage: string;
  holdProgress: number;
  tokens: RecognizedToken[];
  translation: TranslationOutput;
}

export interface SessionOptions {
  mode: TranslatorMode;
  /** Minimum hold time (ms) for legacy pushStatic callers. */
  staticHoldMs: number;
  /** Cooldown (ms) before the exact same sign can be committed twice in a row. */
  duplicateCooldownMs: number;
  staticModelMinConf: number;
  staticStarterMinConf: number;
  dynamicModelMinConf: number;
  dynamicStarterMinConf: number;
  maxTokens: number;
}

export const DEFAULT_SESSION_OPTIONS: SessionOptions = {
  mode: 'word',
  staticHoldMs: 650,
  duplicateCooldownMs: 1400,
  staticModelMinConf: 0.58,
  staticStarterMinConf: 0.7,
  dynamicModelMinConf: 0.6,
  dynamicStarterMinConf: 0.72,
  maxTokens: 12,
};

function formatName(letters: string[]): string {
  if (!letters.length) return '';
  const raw = letters.join('');
  return raw[0].toUpperCase() + raw.slice(1).toLowerCase();
}

function isTokenAllowedInMode(
  mode: TranslatorMode,
  id: string,
  kind?: 'static' | 'dynamic',
): boolean {
  if (isBackgroundLabel(id)) return false;
  if (mode === 'alphabet') return isAlphabetLabel(id);
  if (mode === 'word' || mode === 'phrase') return isWordLabel(id);
  if (mode === 'static') return kind ? kind === 'static' : true;
  if (mode === 'dynamic') return kind ? kind === 'dynamic' && isWordLabel(id) : isWordLabel(id);
  // 'mixed' accepts static handshapes/letters AND dynamic vocabulary signs
  return true;
}

/**
 * Decode a sequence of recognized sign tokens according to the active mode.
 * Accounts for FSL grammar and prevents premature finalization of partial phrases.
 */
export function translateSignSequence(
  language: SignLanguage,
  tokens: RecognizedToken[],
  mode: TranslatorMode = 'phrase',
): TranslationOutput {
  if (tokens.length === 0) {
    return { kind: 'empty', filipino: '', english: '' };
  }

  const ids = tokens.map((t) => t.id);
  const filOf = (tok: RecognizedToken) =>
    tok.filipino ?? findVocabById(language, tok.id)?.filipino ?? tok.english;

  // --- Alphabet Mode or pure fingerspelling in Mixed/Static mode ---
  if (mode === 'alphabet' || ((mode === 'static' || mode === 'mixed') && ids.every(isAlphabetLabel))) {
    const letters = ids.filter(isAlphabetLabel);
    if (letters.length === 0) return { kind: 'empty', filipino: '', english: '' };
    const spelled = letters.join('');
    return {
      kind: 'fingerspell',
      filipino: spelled,
      english: spelled,
      grammarNote:
        letters.length === 1
          ? `Fingerspelled letter ${letters[0]}.`
          : 'Fingerspelled letters combined into text.',
    };
  }

  // --- Static Mode non-alphabet single handshape/word ---
  if (mode === 'static') {
    const latest = tokens[tokens.length - 1];
    return {
      kind: 'single',
      filipino: filOf(latest),
      english: latest.english,
      grammarNote: `${language.toUpperCase()} static sign (${latest.gloss}).`,
    };
  }

  // --- Word Mode: strictly single vocabulary sign ---
  if (mode === 'word') {
    const latest = tokens[tokens.length - 1];
    return {
      kind: 'single',
      filipino: filOf(latest),
      english: latest.english,
      grammarNote: `${language.toUpperCase()} ${latest.kind} vocabulary sign (${latest.gloss}).`,
    };
  }

  // --- Phrase Mode: controlled language-specific phrase decoder ---
  // 1. Dynamic "MY + NAME + <letters>" (only if explicitly present)
  if (
    ids.length >= 3 &&
    ids[0] === 'my' &&
    ids[1] === 'name' &&
    ids.slice(2).every(isAlphabetLabel)
  ) {
    const prettyName = formatName(ids.slice(2));
    return {
      kind: 'phrase',
      filipino: `Ang pangalan ko ay ${prettyName}.`,
      english: `My name is ${prettyName}.`,
      matchedPhraseId: 'my-name-is',
      grammarNote: 'Recognized FSL AKIN + PANGALAN followed by fingerspelled letters.',
    };
  }

  // 2. Exact match against language-specific phrase mappings
  const phrases = PHRASES[language];
  for (const phrase of phrases) {
    for (const seq of phrase.acceptedSignSequences) {
      if (seq.length === ids.length && seq.every((s, i) => s === ids[i])) {
        return {
          kind: 'phrase',
          filipino: phrase.filipino,
          english: phrase.english,
          matchedPhraseId: phrase.id,
          grammarNote: phrase.grammarNote,
        };
      }
    }
  }

  // 3. Partial prefix check -> signal in-progress phrase instead of prematurely finalizing!
  const nextIds = new Set<string>();
  const matchingPhrases: string[] = [];
  for (const phrase of phrases) {
    for (const seq of phrase.acceptedSignSequences) {
      if (seq.length > ids.length && ids.every((id, i) => seq[i] === id)) {
        nextIds.add(seq[ids.length]);
        matchingPhrases.push(phrase.filipino);
      }
    }
  }
  if (nextIds.size > 0) {
    const nextExpected = Array.from(nextIds).map(
      (id) => findVocabById(language, id)?.gloss ?? id.toUpperCase(),
    );
    return {
      kind: 'phrase-in-progress',
      filipino: `${tokens.map(filOf).join(' + ')}…`,
      english: `${tokens.map((t) => t.english).join(' + ')}…`,
      nextExpected,
      grammarNote: `Keep signing to complete phrase (e.g. ${matchingPhrases.slice(0, 2).join(' / ')}).`,
    };
  }

  // 4. Single recognized sign
  if (tokens.length === 1) {
    return {
      kind: 'single',
      filipino: filOf(tokens[0]),
      english: tokens[0].english,
    };
  }

  // 5. Controlled fallback: show individual glosses transparently without inventing grammar
  return {
    kind: 'gloss-sequence',
    filipino: tokens.map(filOf).join(' · '),
    english: tokens.map((t) => t.english).join(' · '),
    grammarNote:
      'Individual signs recognized. No exact phrase rule matched this combination yet.',
  };
}

/**
 * Stateful mode-aware translator session managing recognized tokens, duplicate suppression,
 * uncertain-sign warnings, and live phrase/word/alphabet decoding.
 */
export class SignTranslationSession {
  private language: SignLanguage;
  private mode: TranslatorMode;
  private opts: SessionOptions;
  private tokens: RecognizedToken[] = [];

  private candidateLabel: string | null = null;
  private candidateSince = 0;
  private lockedStaticLabel: string | null = null;
  private lastCommit: { id: string; at: number } | null = null;
  private status: SessionUpdate['status'] = 'idle';
  private statusMessage = 'Show a supported sign to begin.';

  constructor(language: SignLanguage, opts: Partial<SessionOptions> = {}) {
    this.language = language;
    this.opts = { ...DEFAULT_SESSION_OPTIONS, ...opts };
    this.mode = this.opts.mode;
  }

  getLanguage(): SignLanguage {
    return this.language;
  }

  getMode(): TranslatorMode {
    return this.mode;
  }

  setLanguage(language: SignLanguage): SessionUpdate {
    if (this.language !== language) {
      this.language = language;
      this.clear();
    }
    return this.snapshot(null, 0);
  }

  setMode(mode: TranslatorMode): SessionUpdate {
    if (this.mode !== mode) {
      this.mode = mode;
      this.clear();
    }
    return this.snapshot(null, 0);
  }

  private resolveEntry(label: string): VocabEntry | null {
    return findVocabById(this.language, label);
  }

  private commitToken(
    label: string,
    confidence: number,
    kind: 'static' | 'dynamic',
    source: 'model' | 'starter',
    nowMs: number,
  ): RecognizedToken | null {
    // Enforce strict mode & kind isolation
    if (!isTokenAllowedInMode(this.mode, label, kind)) {
      return null;
    }

    if (isBuiltInSignDisabled(this.language, label) && !getCustomSignById(this.language, label)) {
      return null;
    }

    // Duplicate suppression within cooldown
    if (
      this.lastCommit &&
      this.lastCommit.id === label &&
      nowMs - this.lastCommit.at < this.opts.duplicateCooldownMs
    ) {
      return null;
    }

    const entry = this.resolveEntry(label);
    const token: RecognizedToken = {
      id: entry?.id ?? label,
      gloss: entry?.gloss ?? label.toUpperCase(),
      filipino: entry?.filipino ?? entry?.english ?? label,
      english: entry?.english ?? label,
      confidence,
      kind,
      source,
      at: nowMs,
    };

    // In Word Mode, display one clean word at a time (keep up to 6 recent words for undo/history,
    // while translation shows the current word cleanly).
    if (this.mode === 'word') {
      this.tokens = [...this.tokens.slice(-5), token];
    } else {
      this.tokens = [...this.tokens.slice(-(this.opts.maxTokens - 1)), token];
    }

    this.lastCommit = { id: label, at: nowMs };
    this.status = 'recognized';
    this.statusMessage = `Recognized "${token.filipino ?? token.english}" (${Math.round(confidence * 100)}%)`;
    return token;
  }

  /**
   * Consume a verified event emitted by `TemporalRecognitionEngine`.
   * Preferred entrypoint when connected to `HandScanner.onRecognitionEvent`.
   */
  pushEvent(event: RecognitionEvent): SessionUpdate {
    if (event.kind === 'uncertain' || !event.label) {
      this.status = 'uncertain';
      this.statusMessage = UNCERTAIN_MESSAGE;
      return this.snapshot(null, 0);
    }

    if (event.source === 'none') {
      return this.snapshot(null, 0);
    }

    const committed = this.commitToken(
      event.label,
      event.confidence,
      event.kind,
      event.source,
      event.at,
    );
    return this.snapshot(committed, 0);
  }

  /**
   * Legacy helper: process a smoothed static prediction directly.
   * Respects mode isolation (e.g. ignores letters in Word/Phrase mode).
   */
  pushStatic(
    label: string | null,
    confidence: number,
    source: 'model' | 'starter',
    nowMs = Date.now(),
  ): SessionUpdate {
    const minConf = source === 'model' ? this.opts.staticModelMinConf : this.opts.staticStarterMinConf;
    const valid = Boolean(
      label && confidence >= minConf && isTokenAllowedInMode(this.mode, label, 'static'),
    );

    if (!valid || !label) {
      this.candidateLabel = null;
      this.candidateSince = 0;
      this.lockedStaticLabel = null;
      if (this.status === 'holding') {
        this.status = 'idle';
        this.statusMessage = 'Show a supported sign to begin.';
      }
      return this.snapshot(null, 0);
    }

    if (this.lockedStaticLabel === label) {
      return this.snapshot(null, 1);
    }

    if (this.candidateLabel !== label) {
      this.candidateLabel = label;
      this.candidateSince = nowMs;
      this.lockedStaticLabel = null;
      this.status = 'holding';
      const entry = this.resolveEntry(label);
      this.statusMessage = `Hold "${entry?.filipino ?? entry?.english ?? label}" steady…`;
      return this.snapshot(null, 0);
    }

    const elapsed = Math.max(0, nowMs - this.candidateSince);
    const holdProgress = Math.min(1, elapsed / this.opts.staticHoldMs);

    if (elapsed >= this.opts.staticHoldMs) {
      this.lockedStaticLabel = label;
      const committed = this.commitToken(label, confidence, 'static', source, nowMs);
      return this.snapshot(committed, 1);
    }

    this.status = 'holding';
    return this.snapshot(null, holdProgress);
  }

  /**
   * Legacy helper: process a completed dynamic segment directly.
   */
  pushDynamic(
    result: { label: string | null; confidence: number; source: 'model' | 'starter' | 'none'; uncertain: boolean },
    nowMs = Date.now(),
  ): SessionUpdate {
    this.candidateLabel = null;
    this.candidateSince = 0;
    this.lockedStaticLabel = null;

    if (result.source === 'none' || this.mode === 'alphabet' || this.mode === 'static') {
      return this.snapshot(null, 0);
    }

    const minConf =
      result.source === 'model' ? this.opts.dynamicModelMinConf : this.opts.dynamicStarterMinConf;

    if (!result.label || result.uncertain || result.confidence < minConf) {
      this.status = 'uncertain';
      this.statusMessage = UNCERTAIN_MESSAGE;
      return this.snapshot(null, 0);
    }

    const committed = this.commitToken(
      result.label,
      result.confidence,
      'dynamic',
      result.source,
      nowMs,
    );
    return this.snapshot(committed, 0);
  }

  /** Manually append a sign (used e.g. for testing or tapping a sign chip). */
  appendManual(label: string, nowMs = Date.now()): SessionUpdate {
    if (!isTokenAllowedInMode(this.mode, label)) {
      this.status = 'uncertain';
      this.statusMessage = `Switch mode to use "${label}".`;
      return this.snapshot(null, 0);
    }
    if (isBuiltInSignDisabled(this.language, label) && !getCustomSignById(this.language, label)) {
      this.status = 'uncertain';
      this.statusMessage = UNCERTAIN_MESSAGE;
      return this.snapshot(null, 0);
    }
    const entry = this.resolveEntry(label);
    if (!entry) {
      this.status = 'uncertain';
      this.statusMessage = UNCERTAIN_MESSAGE;
      return this.snapshot(null, 0);
    }
    const token: RecognizedToken = {
      id: entry.id,
      gloss: entry.gloss,
      filipino: entry.filipino,
      english: entry.english,
      confidence: 1,
      kind: entry.motion,
      source: 'starter',
      at: nowMs,
    };
    this.tokens =
      this.mode === 'word'
        ? [...this.tokens.slice(-5), token]
        : [...this.tokens.slice(-(this.opts.maxTokens - 1)), token];
    this.status = 'recognized';
    this.statusMessage = `Added "${entry.filipino}"`;
    return this.snapshot(token, 0);
  }

  undo(): SessionUpdate {
    this.tokens = this.tokens.slice(0, -1);
    this.lastCommit = null;
    this.lockedStaticLabel = null;
    this.status = 'idle';
    this.statusMessage = this.tokens.length
      ? 'Removed last sign.'
      : 'Show a supported sign to begin.';
    return this.snapshot(null, 0);
  }

  clear(): SessionUpdate {
    this.tokens = [];
    this.candidateLabel = null;
    this.candidateSince = 0;
    this.lockedStaticLabel = null;
    this.lastCommit = null;
    this.status = 'idle';
    this.statusMessage = 'Show a supported sign to begin.';
    return this.snapshot(null, 0);
  }

  snapshot(committed: RecognizedToken | null = null, holdProgress = 0): SessionUpdate {
    return {
      mode: this.mode,
      committed,
      status: this.status,
      statusMessage: this.statusMessage,
      holdProgress,
      tokens: this.tokens.slice(),
      translation: translateSignSequence(this.language, this.tokens, this.mode),
    };
  }
}
