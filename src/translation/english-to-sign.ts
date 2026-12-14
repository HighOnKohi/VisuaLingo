/**
 * Feature B: Filipino / English -> Filipino Sign Language (FSL) translation engine.
 *
 * Uses verified FSL phrase and vocabulary mappings instead of blind
 * word-by-word translation. Unsupported inputs are reported transparently with
 * suggestions rather than generating misleading sign sequences.
 */
import {
  findVocabById,
  getAllVocabulary,
  getSuggestedPhrases,
  PHRASES,
  type VocabEntry,
} from '../content/vocabulary';
import type { SignLanguage } from '../lib/types';

export interface SignDemoStep {
  id: string;
  gloss: string;
  filipino: string;
  english: string;
  motion: 'static' | 'dynamic';
  hands: 1 | 2;
  instructions: string;
  /** Admin-attached media_url from Supabase lesson_items (rendered via ResourceEmbed). */
  mediaUrl: string | null;
  /** Optional direct video / YouTube / image demonstration URL. */
  previewMediaUrl: string | null;
  /** Optional external demonstration reference link. */
  referenceUrl: string | null;
  referenceLabel: string | null;
  isFingerspell: boolean;
  needsVideoDemo: boolean;
}

export interface EnglishToSignResult {
  status: 'matched' | 'unsupported' | 'empty';
  language: SignLanguage;
  normalizedInput: string;
  matchedTitle: string | null;
  matchedFilipinoTitle: string | null;
  steps: SignDemoStep[];
  grammarNote: string | null;
  message: string | null;
  suggestions: string[];
}

const CONTRACTIONS: [RegExp, string][] = [
  [/\bwhat['’]s\b/g, 'what is'],
  [/\bwhere['’]s\b/g, 'where is'],
  [/\bwho['’]s\b/g, 'who is'],
  [/\bi['’]m\b/g, 'i am'],
  [/\bdon['’]t\b/g, 'do not'],
  [/\bcan['’]t\b/g, 'cannot'],
  [/\bit['’]s\b/g, 'it is'],
  [/\byou['’]re\b/g, 'you are'],
];

export function normalizeEnglish(raw: string): string {
  let s = raw.trim().toLowerCase();
  for (const [re, rep] of CONTRACTIONS) s = s.replace(re, rep);
  s = s.replace(/[^a-z0-9\s]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function buildStep(
  entry: VocabEntry,
  mediaByLabel?: Record<string, string | null>,
  isFingerspell = false,
): SignDemoStep {
  const adminMedia = mediaByLabel?.[entry.id] ?? null;
  return {
    id: entry.id,
    gloss: entry.gloss,
    filipino: entry.filipino,
    english: entry.english,
    motion: entry.motion,
    hands: entry.hands,
    instructions: entry.instructions,
    mediaUrl: adminMedia,
    previewMediaUrl: entry.previewMediaUrl ?? null,
    referenceUrl: entry.referenceUrl ?? null,
    referenceLabel: entry.referenceLabel ?? null,
    isFingerspell,
    needsVideoDemo: Boolean(entry.needsVideoDemo && !adminMedia),
  };
}

function buildFingerspellSteps(
  language: SignLanguage,
  word: string,
  mediaByLabel?: Record<string, string | null>,
): SignDemoStep[] {
  const letters = word.toUpperCase().replace(/[^A-Z]/g, '').split('');
  const steps: SignDemoStep[] = [];
  for (const ch of letters) {
    const entry = findVocabById(language, ch);
    if (entry) steps.push(buildStep(entry, mediaByLabel, true));
  }
  return steps;
}

/**
 * Translate an English word or beginner phrase into an FSL sign sequence.
 */
export function translateEnglishToSign(
  language: SignLanguage,
  input: string,
  mediaByLabel?: Record<string, string | null>,
): EnglishToSignResult {
  const suggestions = getSuggestedPhrases(language);
  const normalized = normalizeEnglish(input);
  if (!normalized) {
    return {
      status: 'empty',
      language,
      normalizedInput: '',
      matchedTitle: null,
      matchedFilipinoTitle: null,
      steps: [],
      grammarNote: null,
      message: 'Type a Filipino word or phrase, or tap an example below.',
      suggestions,
    };
  }

  // 1. Dynamic "Ang pangalan ko ay <Name>" / "My name is <Name>" (supports fingerspelling any Latin name)
  const nameMatch = normalized.match(/^(?:my name is|ang pangalan ko ay|pangalan ko ay) ([a-z]{1,20})$/);
  if (nameMatch) {
    const rawName = nameMatch[1];
    const prettyName = rawName[0].toUpperCase() + rawName.slice(1);
    const myEntry = findVocabById(language, 'my');
    const nameEntry = findVocabById(language, 'name');
    const spellSteps = buildFingerspellSteps(language, rawName, mediaByLabel);
    if (myEntry && nameEntry && spellSteps.length > 0) {
      return {
        status: 'matched',
        language,
        normalizedInput: normalized,
        matchedTitle: `My name is ${prettyName}.`,
        matchedFilipinoTitle: `Ang pangalan ko ay ${prettyName}.`,
        steps: [buildStep(myEntry, mediaByLabel), buildStep(nameEntry, mediaByLabel), ...spellSteps],
        grammarNote: `FSL signs AKIN + PANGALAN, then fingerspells ${rawName.toUpperCase()}.`,
        message: null,
        suggestions,
      };
    }
  }

  // 2. Explicit "baybayin <word>" / "spell <word>" helper for fingerspelling practice
  const spellMatch = normalized.match(/^(?:spell|fingerspell|baybayin) ([a-z]{1,20})$/);
  if (spellMatch) {
    const word = spellMatch[1];
    const steps = buildFingerspellSteps(language, word, mediaByLabel);
    if (steps.length > 0) {
      return {
        status: 'matched',
        language,
        normalizedInput: normalized,
        matchedTitle: `Fingerspell “${word.toUpperCase()}”`,
        matchedFilipinoTitle: `Baybayin: “${word.toUpperCase()}”`,
        steps,
        grammarNote: `Fingerspelling each letter using the ${language.toUpperCase()} manual alphabet.`,
        message: null,
        suggestions,
      };
    }
  }

  // 3. Exact verified phrase match for the chosen language
  const phrases = PHRASES[language];
  const matchedPhrase = phrases.find(
    (p) =>
      p.inputs.includes(normalized) &&
      p.signSequence.every((sid) => Boolean(findVocabById(language, sid))),
  );
  if (matchedPhrase) {
    const steps: SignDemoStep[] = [];
    for (const signId of matchedPhrase.signSequence) {
      const entry = findVocabById(language, signId);
      if (entry) steps.push(buildStep(entry, mediaByLabel));
    }
    return {
      status: 'matched',
      language,
      normalizedInput: normalized,
      matchedTitle: matchedPhrase.english,
      matchedFilipinoTitle: matchedPhrase.filipino,
      steps,
      grammarNote: matchedPhrase.grammarNote,
      message: null,
      suggestions,
    };
  }

  // 4. Single vocabulary word / alias / letter / number / admin custom sign match
  const vocab = getAllVocabulary(language);
  const matchedWord = vocab.find((v) => v.aliases.includes(normalized));
  if (matchedWord) {
    return {
      status: 'matched',
      language,
      normalizedInput: normalized,
      matchedTitle: matchedWord.english,
      matchedFilipinoTitle: matchedWord.filipino,
      steps: [buildStep(matchedWord, mediaByLabel, matchedWord.category === 'alphabet')],
      grammarNote:
        matchedWord.category === 'alphabet'
          ? `${language.toUpperCase()} manual alphabet handshape.`
          : null,
      message: null,
      suggestions,
    };
  }

  // 5. Unsupported input — never invent a word-by-word translation
  const nearby = phrases
    .filter((p) =>
      normalized
        .split(' ')
        .some((w) => w.length >= 3 && p.inputs.some((inp) => inp.includes(w))),
    )
    .map((p) => p.filipino);

  return {
    status: 'unsupported',
    language,
    normalizedInput: normalized,
    matchedTitle: null,
    matchedFilipinoTitle: null,
    steps: [],
    grammarNote: null,
    message: `“${input.trim()}” is not in the verified ${language.toUpperCase()} beginner library yet. To avoid inaccurate translations, VisuaLingo only displays verified signs and phrases. Try one of the supported phrases below, or type “baybayin <word>” to fingerspell.`,
    suggestions: nearby.length > 0 ? nearby : suggestions,
  };
}
