/**
 * Feature A: Sign Language -> English translation engine.
 *
 * Responsibilities:
 *  - Confidence gating & explicit uncertain-sign messaging ("Sign not recognized. Please try again.")
 *  - Stability hold tracking for static handshapes so transient frames don't emit words
 *  - Duplicate prediction suppression & cooldowns
 *  - Language-specific controlled phrase mapping (ASL and FSL strictly separate)
 *  - Consecutive fingerspelling aggregation (e.g. MY + NAME + A + L + E + X -> "My name is Alex.")
 *
 * Never invents translations or forces uncertain predictions into vocabulary words.
 */
import { findVocabById, PHRASES, type VocabEntry } from '../content/vocabulary';
import type { SignLanguage } from '../lib/types';

export const UNCERTAIN_MESSAGE = 'Sign not recognized. Please try again.';

export interface RecognizedToken {
  id: string;
  gloss: string;
  english: string;
  confidence: number;
  kind: 'static' | 'dynamic';
  source: 'model' | 'starter';
  at: number;
}

export interface TranslationOutput {
  kind: 'empty' | 'phrase' | 'single' | 'fingerspell' | 'gloss-sequence';
  english: string;
  grammarNote?: string;
  matchedPhraseId?: string;
}

export interface SessionUpdate {
  committed: RecognizedToken | null;
  status: 'idle' | 'holding' | 'recognized' | 'uncertain';
  statusMessage: string;
  holdProgress: number;
  tokens: RecognizedToken[];
  translation: TranslationOutput;
}

export interface SessionOptions {
  /** Minimum hold time (ms) for static handshapes before committing. */
  staticHoldMs: number;
  /** Cooldown (ms) before the exact same sign can be committed twice in a row. */
  duplicateCooldownMs: number;
  /** Confidence threshold for trained static MLP predictions. */
  staticModelMinConf: number;
  /** Confidence threshold for starter heuristic static predictions. */
  staticStarterMinConf: number;
  /** Confidence threshold for dynamic model predictions. */
  dynamicModelMinConf: number;
  /** Confidence threshold for starter dynamic predictions. */
  dynamicStarterMinConf: number;
  /** Max tokens retained in the active sign buffer. */
  maxTokens: number;
}

export const DEFAULT_SESSION_OPTIONS: SessionOptions = {
  staticHoldMs: 650,
  duplicateCooldownMs: 1600,
  staticModelMinConf: 0.6,
  staticStarterMinConf: 0.7,
  dynamicModelMinConf: 0.6,
  dynamicStarterMinConf: 0.72,
  maxTokens: 12,
};

function isSingleLetter(id: string): boolean {
  return /^[A-Z]$/.test(id);
}

function formatName(letters: string[]): string {
  if (!letters.length) return '';
  const raw = letters.join('');
  return raw[0].toUpperCase() + raw.slice(1).toLowerCase();
}

/**
 * Map a sequence of recognized sign IDs for a given language into an English output.
 * Accounts for language-specific phrase grammar and fingerspelled names without ever
 * hallucinating unsupported sentences.
 */
export function translateSignSequence(
  language: SignLanguage,
  tokens: RecognizedToken[],
): TranslationOutput {
  if (tokens.length === 0) {
    return { kind: 'empty', english: '' };
  }

  const ids = tokens.map((t) => t.id);

  // 1. Dynamic "MY + NAME + <fingerspelled letters>" -> "My name is <Name>."
  if (
    ids.length >= 3 &&
    ids[0] === 'my' &&
    ids[1] === 'name' &&
    ids.slice(2).every(isSingleLetter)
  ) {
    return {
      kind: 'phrase',
      english: `My name is ${formatName(ids.slice(2))}.`,
      matchedPhraseId: 'my-name-is',
      grammarNote:
        language === 'asl'
          ? 'Recognized ASL MY + NAME followed by fingerspelled letters.'
          : 'Recognized FSL AKIN + PANGALAN followed by fingerspelled letters.',
    };
  }

  // 2. Exact full-sequence match against controlled language-specific phrases
  const phrases = PHRASES[language];
  for (const phrase of phrases) {
    for (const seq of phrase.acceptedSignSequences) {
      if (seq.length === ids.length && seq.every((s, i) => s === ids[i])) {
        return {
          kind: 'phrase',
          english: phrase.english,
          matchedPhraseId: phrase.id,
          grammarNote: phrase.grammarNote,
        };
      }
    }
  }

  // 3. Pure fingerspelling sequence (2+ letters, e.g. H-E-L-L-O or A-L-E-X)
  if (ids.length >= 2 && ids.every(isSingleLetter)) {
    return {
      kind: 'fingerspell',
      english: ids.join(''),
      grammarNote: 'Fingerspelled letters combined into text.',
    };
  }

  // 4. Single recognized sign
  if (tokens.length === 1) {
    return {
      kind: 'single',
      english: tokens[0].english,
    };
  }

  // 5. Fallback: show individual glosses transparently without inventing sentence grammar
  return {
    kind: 'gloss-sequence',
    english: tokens.map((t) => t.english).join(' · '),
    grammarNote:
      'Individual signs recognized. No exact phrase rule matched this combination yet.',
  };
}

/**
 * Stateful real-time translator session managing stability checks, duplicate prevention,
 * uncertain-sign warnings, and live phrase translation.
 */
export class SignTranslationSession {
  private language: SignLanguage;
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
  }

  getLanguage(): SignLanguage {
    return this.language;
  }

  setLanguage(language: SignLanguage): SessionUpdate {
    if (this.language !== language) {
      this.language = language;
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
      english: entry?.english ?? label,
      confidence,
      kind,
      source,
      at: nowMs,
    };
    this.tokens = [...this.tokens.slice(-(this.opts.maxTokens - 1)), token];
    this.lastCommit = { id: label, at: nowMs };
    this.status = 'recognized';
    this.statusMessage = `Recognized "${token.english}" (${Math.round(confidence * 100)}%)`;
    return token;
  }

  /**
   * Process a smoothed static prediction from HandScanner.
   * Requires sustained hold stability before committing and locks until hand changes.
   */
  pushStatic(
    label: string | null,
    confidence: number,
    source: 'model' | 'starter',
    nowMs = Date.now(),
  ): SessionUpdate {
    const minConf = source === 'model' ? this.opts.staticModelMinConf : this.opts.staticStarterMinConf;
    const valid = Boolean(label && confidence >= minConf);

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

    // Same static sign is still being held after already committing -> prevent duplicates
    if (this.lockedStaticLabel === label) {
      return this.snapshot(null, 1);
    }

    if (this.candidateLabel !== label) {
      this.candidateLabel = label;
      this.candidateSince = nowMs;
      this.lockedStaticLabel = null;
      this.status = 'holding';
      const entry = this.resolveEntry(label);
      this.statusMessage = `Hold "${entry?.english ?? label}" steady…`;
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
   * Process a completed dynamic motion segment result from HandScanner.
   * Explicitly surfaces UNCERTAIN_MESSAGE when the movement is not recognized.
   */
  pushDynamic(
    result: { label: string | null; confidence: number; source: 'model' | 'starter' | 'none'; uncertain: boolean },
    nowMs = Date.now(),
  ): SessionUpdate {
    // Reset static hold state when a motion gesture completes
    this.candidateLabel = null;
    this.candidateSince = 0;
    this.lockedStaticLabel = null;

    if (result.source === 'none') {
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

  /** Manually append a sign (used e.g. for testing or tapping a sign). */
  appendManual(label: string, nowMs = Date.now()): SessionUpdate {
    const entry = this.resolveEntry(label);
    if (!entry) {
      this.status = 'uncertain';
      this.statusMessage = UNCERTAIN_MESSAGE;
      return this.snapshot(null, 0);
    }
    const token: RecognizedToken = {
      id: entry.id,
      gloss: entry.gloss,
      english: entry.english,
      confidence: 1,
      kind: entry.motion,
      source: 'starter',
      at: nowMs,
    };
    this.tokens = [...this.tokens.slice(-(this.opts.maxTokens - 1)), token];
    this.status = 'recognized';
    this.statusMessage = `Added "${entry.english}"`;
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
      committed,
      status: this.status,
      statusMessage: this.statusMessage,
      holdProgress,
      tokens: this.tokens.slice(),
      translation: translateSignSequence(this.language, this.tokens),
    };
  }
}
