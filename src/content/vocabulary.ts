/**
 * Controlled beginner vocabulary and phrase catalog for Filipino Sign Language (FSL).
 *
 * Instructors can attach authentic FSL demo videos in Admin Studio (lesson_items.media_url
 * or custom_signs.preview_url) or train additional signs via the Admin Sign Trainer.
 *
 * Keep free of React/Expo imports so Node (`npm run test:core`) can import directly.
 */
import type { CustomSign, SignLanguage } from '../lib/types';
import { getBuiltInSignSetting } from '../recognition/built-in-signs';
import { getActiveCustomSigns, getCustomSignById } from '../recognition/custom-signs';

export type VocabCategory =
  | 'greetings'
  | 'courtesy'
  | 'responses'
  | 'people'
  | 'needs'
  | 'emotions'
  | 'general'
  | 'alphabet'
  | 'numbers';

export interface VocabEntry {
  /** Recognizer / curriculum label slug (e.g. 'hello', 'thank-you', 'A', '5'). */
  id: string;
  /** Gloss displayed in sign sequences (e.g. 'KUMUSTA', 'SALAMAT'). */
  gloss: string;
  /** Natural Filipino / Tagalog label displayed across the FSL UI. */
  filipino: string;
  /** Natural English meaning (secondary reference & search alias). */
  english: string;
  category: VocabCategory;
  motion: 'static' | 'dynamic';
  hands: 1 | 2;
  instructions: string;
  /** Optional direct video / YouTube / image tutorial URL (e.g. admin-attached FSL clip). */
  previewMediaUrl?: string;
  /** Optional external reference page link. */
  referenceUrl?: string;
  referenceLabel?: string;
  /** Normalized Filipino / English words & synonyms that map to this single sign. */
  aliases: string[];
  /** True when the entry benefits from an admin-attached FSL video for full visual accuracy. */
  needsVideoDemo?: boolean;
}

export interface PhraseMapping {
  id: string;
  /** Primary Filipino phrase displayed in the FSL UI. */
  filipino: string;
  /** Natural English meaning. */
  english: string;
  /** Normalized Filipino / English inputs accepted for FIL -> Sign lookup. */
  inputs: string[];
  /** Canonical FSL sign sequence taught for FIL -> Sign. */
  signSequence: string[];
  /** Accepted sign-ID sequences in Sign -> FIL mode (canonical + common learner variants). */
  acceptedSignSequences: string[][];
  /** Linguistic explanation of FSL grammar. */
  grammarNote: string;
}

// ---------------------------------------------------------------------------
// FSL Manual Alphabet & Numbers
// ---------------------------------------------------------------------------
const ALPHABET_INSTRUCTIONS: Record<string, { instructions: string; motion: 'static' | 'dynamic' }> = {
  A: { instructions: 'Make a fist with your thumb resting against the side of your index finger.', motion: 'static' },
  B: { instructions: 'Hold your hand flat, fingers together pointing up, thumb folded across your palm.', motion: 'static' },
  C: { instructions: 'Curve your fingers and thumb into the shape of the letter C.', motion: 'static' },
  D: { instructions: 'Point your index finger up; curve the other fingers so their tips touch your thumb.', motion: 'static' },
  E: { instructions: 'Bend your fingertips down over your thumb, which is tucked across your palm.', motion: 'static' },
  F: { instructions: 'Touch your index fingertip to your thumb to form a circle; keep the other three fingers up and spread.', motion: 'static' },
  G: { instructions: 'Point your index finger and thumb sideways, parallel to each other; other fingers closed.', motion: 'static' },
  H: { instructions: 'Extend your index and middle fingers together, pointing sideways; palm faces you.', motion: 'static' },
  I: { instructions: 'Make a fist and raise only your pinky finger.', motion: 'static' },
  J: { instructions: 'Make the letter I, then trace a J in the air with your pinky.', motion: 'dynamic' },
  K: { instructions: 'Raise your index and middle fingers in a V, with your thumb touching the middle finger’s base.', motion: 'static' },
  L: { instructions: 'Extend your thumb and index finger to form an L; other fingers closed.', motion: 'static' },
  M: { instructions: 'Tuck your thumb under your index, middle, and ring fingers.', motion: 'static' },
  N: { instructions: 'Tuck your thumb under your index and middle fingers.', motion: 'static' },
  O: { instructions: 'Curve all fingers so the fingertips touch your thumb, forming an O.', motion: 'static' },
  P: { instructions: 'Make a K handshape and point it downward.', motion: 'static' },
  Q: { instructions: 'Make a G handshape and point it downward.', motion: 'static' },
  R: { instructions: 'Cross your middle finger over your index finger.', motion: 'static' },
  S: { instructions: 'Make a fist with your thumb wrapped across the front of your fingers.', motion: 'static' },
  T: { instructions: 'Make a fist with your thumb tucked between your index and middle fingers.', motion: 'static' },
  U: { instructions: 'Raise your index and middle fingers together, pointing up.', motion: 'static' },
  V: { instructions: 'Raise your index and middle fingers in a V, spread apart.', motion: 'static' },
  W: { instructions: 'Raise your index, middle, and ring fingers spread apart; thumb holds the pinky.', motion: 'static' },
  X: { instructions: 'Make a fist and raise your index finger in a hook shape.', motion: 'static' },
  Y: { instructions: 'Extend your thumb and pinky; fold the other fingers down.', motion: 'static' },
  Z: { instructions: 'With your index finger extended, trace a Z in the air.', motion: 'dynamic' },
};

const NUMBER_INSTRUCTIONS: Record<string, { instructions: string; motion: 'static' | 'dynamic'; word: string; fslWord: string }> = {
  '0': { instructions: 'Curve all your fingers to touch your thumb, forming an O.', motion: 'static', word: 'zero', fslWord: 'sero' },
  '1': { instructions: 'Raise your index finger, palm facing you.', motion: 'static', word: 'one', fslWord: 'isa' },
  '2': { instructions: 'Raise your index and middle fingers, spread apart, palm facing you.', motion: 'static', word: 'two', fslWord: 'dalawa' },
  '3': { instructions: 'Raise your thumb, index, and middle fingers.', motion: 'static', word: 'three', fslWord: 'tatlo' },
  '4': { instructions: 'Raise four fingers spread apart with your thumb tucked into your palm.', motion: 'static', word: 'four', fslWord: 'apat' },
  '5': { instructions: 'Spread all five fingers open.', motion: 'static', word: 'five', fslWord: 'lima' },
  '6': { instructions: 'Touch your pinky to your thumb; keep the other three fingers up.', motion: 'static', word: 'six', fslWord: 'anim' },
  '7': { instructions: 'Touch your ring finger to your thumb; keep the other fingers up.', motion: 'static', word: 'seven', fslWord: 'pito' },
  '8': { instructions: 'Touch your middle finger to your thumb; keep the other fingers up.', motion: 'static', word: 'eight', fslWord: 'walo' },
  '9': { instructions: 'Touch your index finger to your thumb; keep the other fingers up.', motion: 'static', word: 'nine', fslWord: 'siyam' },
  '10': { instructions: 'Make a thumbs-up and give it a small shake.', motion: 'dynamic', word: 'ten', fslWord: 'sampu' },
};

const ALPHABET_ENTRIES: VocabEntry[] = Object.entries(ALPHABET_INSTRUCTIONS).map(([letter, meta]) => ({
  id: letter,
  gloss: `fs-${letter}`,
  filipino: `Titik ${letter}`,
  english: `Letter ${letter}`,
  category: 'alphabet',
  motion: meta.motion,
  hands: 1,
  instructions: meta.instructions,
  aliases: [letter.toLowerCase(), `letter ${letter.toLowerCase()}`, `titik ${letter.toLowerCase()}`],
}));

const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

const FSL_NUMBER_ENTRIES: VocabEntry[] = Object.entries(NUMBER_INSTRUCTIONS).map(([num, meta]) => ({
  id: num,
  gloss: `${num} (${meta.fslWord.toUpperCase()})`,
  filipino: `${num} (${capitalize(meta.fslWord)})`,
  english: `Number ${num} (${meta.fslWord})`,
  category: 'numbers',
  motion: meta.motion,
  hands: 1,
  instructions: meta.instructions,
  aliases: [num, meta.word, meta.fslWord, `number ${num}`, `numero ${num}`],
}));

// ---------------------------------------------------------------------------
// FSL Word Vocabulary
// ---------------------------------------------------------------------------
const FSL_VIDEO_NOTE =
  'Authentic FSL sign: attach a verified FSL video clip in Admin Studio → Lesson Media (or view FSL Resources).';

const FSL_TRAINED_DEMO_NOTE =
  'Trained on authentic FSL landmark data (FSL-105 / Transactional FSL). Follow the animated hand skeleton preview for exact handshape, hand count, and movement path.';

const fslWord = (
  id: string,
  gloss: string,
  filipino: string,
  english: string,
  category: VocabCategory,
  aliases: string[],
  opts: { motion?: 'static' | 'dynamic'; hands?: 1 | 2; instructions?: string; needsVideoDemo?: boolean } = {},
): VocabEntry => ({
  id,
  gloss,
  filipino,
  english,
  category,
  motion: opts.motion ?? 'dynamic',
  hands: opts.hands ?? 1,
  instructions: opts.instructions ?? FSL_VIDEO_NOTE,
  aliases,
  needsVideoDemo: opts.needsVideoDemo ?? true,
});

const FSL_WORDS: VocabEntry[] = [
  fslWord('hello', 'KUMUSTA', 'Kumusta', 'Hello / How are you?', 'greetings', ['hello', 'hi', 'kumusta'], {
    hands: 1,
    instructions: `${FSL_TRAINED_DEMO_NOTE} Perform clearly in front of the camera, then pause briefly.`,
  }),
  fslWord('goodbye', 'PAALAM', 'Paalam', 'Goodbye', 'greetings', ['goodbye', 'bye', 'paalam']),
  fslWord('morning', 'UMAGA', 'Umaga', 'Morning', 'greetings', ['morning', 'umaga']),
  fslWord('please', 'PAKI', 'Paki', 'Please', 'courtesy', ['please', 'paki', 'pakiusap'], {
    hands: 1,
    instructions: `${FSL_TRAINED_DEMO_NOTE} Use a clear circular motion in front of your chest, then pause briefly.`,
  }),
  fslWord('thank-you', 'SALAMAT', 'Salamat', 'Thank you', 'courtesy', ['thank you', 'thanks', 'salamat'], {
    hands: 2,
    instructions:
      'Authentic FSL SALAMAT (trained for both 2-hand emphatic and 1-hand versions): bring flat open hand(s) from near your chin smoothly forward and downward, then pause briefly.',
  }),
  fslWord('sorry', 'PATAWAD', 'Patawad', 'Sorry', 'courtesy', ['sorry', 'patawad']),
  fslWord('yes', 'OO', 'Oo', 'Yes', 'responses', ['yes', 'oo'], {
    hands: 1,
    instructions: `${FSL_TRAINED_DEMO_NOTE} Nod the closed hand clearly, then pause briefly.`,
  }),
  fslWord('no', 'HINDI', 'Hindi', 'No', 'responses', ['no', 'hindi'], {
    hands: 1,
    instructions: `${FSL_TRAINED_DEMO_NOTE} Perform the finger-snap / closure cleanly facing the camera.`,
  }),
  fslWord('i', 'AKO', 'Ako', 'I / Me', 'people', ['i', 'me', 'ako'], {
    motion: 'static',
    instructions: 'Point your index finger toward your own chest to indicate yourself (AKO).',
    needsVideoDemo: false,
  }),
  fslWord('you', 'IKAW', 'Ikaw', 'You', 'people', ['you', 'ikaw'], {
    motion: 'static',
    instructions: 'Point your index finger toward the person you are speaking with (IKAW).',
    needsVideoDemo: false,
  }),
  fslWord('my', 'AKIN', 'Akin', 'My', 'people', ['my', 'akin']),
  fslWord('friend', 'KAIBIGAN', 'Kaibigan', 'Friend', 'people', ['friend', 'kaibigan'], { hands: 2 }),
  fslWord('family', 'PAMILYA', 'Pamilya', 'Family', 'people', ['family', 'pamilya'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('mother', 'NANAY', 'Nanay', 'Mother', 'people', ['mother', 'mom', 'nanay'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('father', 'TATAY', 'Tatay', 'Father', 'people', ['father', 'dad', 'tatay'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('need', 'KAILANGAN', 'Kailangan', 'Need', 'needs', ['need', 'kailangan']),
  fslWord('help', 'TULONG', 'Tulong', 'Help', 'needs', ['help', 'tulong'], { hands: 2 }),
  fslWord('water', 'TUBIG', 'Tubig', 'Water', 'needs', ['water', 'tubig']),
  fslWord('food', 'PAGKAIN', 'Pagkain', 'Food', 'needs', ['food', 'pagkain']),
  fslWord('eat', 'KAIN', 'Kain', 'Eat', 'needs', ['eat', 'kain']),
  fslWord('drink', 'INOM', 'Inom', 'Drink', 'needs', ['drink', 'inom']),
  fslWord('bathroom', 'BANYO / CR', 'Banyo / CR', 'Bathroom', 'needs', ['bathroom', 'restroom', 'cr', 'banyo']),
  fslWord('happy', 'MASAYA', 'Masaya', 'Happy', 'emotions', ['happy', 'masaya']),
  fslWord('sad', 'MALUNGKOT', 'Malungkot', 'Sad', 'emotions', ['sad', 'malungkot']),
  fslWord('love', 'MAHAL', 'Mahal', 'Love', 'emotions', ['love', 'mahal'], { hands: 2 }),
  fslWord('i-love-you', 'MAHAL KITA', 'Mahal kita', 'I love you', 'emotions', ['i love you', 'mahal kita'], {
    motion: 'static',
    instructions: 'Extend your thumb, index finger, and pinky while folding your middle and ring fingers down (widely used in FSL for "Mahal kita").',
    needsVideoDemo: false,
  }),
  fslWord('good', 'MABUTI / MAGANDA', 'Mabuti', 'Good', 'general', ['good', 'mabuti', 'maganda'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('bad', 'MASAMA', 'Masama', 'Bad', 'general', ['bad', 'masama']),
  fslWord('name', 'PANGALAN', 'Pangalan', 'Name', 'general', ['name', 'pangalan'], { hands: 2 }),
  fslWord('what', 'ANO', 'Ano', 'What', 'general', ['what', 'ano']),
  fslWord('where', 'SAAN', 'Saan', 'Where', 'general', ['where', 'saan']),
  fslWord('how', 'PAANO', 'Paano', 'How', 'general', ['how', 'paano']),
  fslWord('nice', 'IKINAGAGALAK', 'Ikinagagalak', 'Nice / Pleased', 'general', ['nice', 'ikinagagalak']),
  fslWord('meet', 'MAKILALA', 'Makilala', 'Meet', 'general', ['meet', 'makilala'], { hands: 2 }),
  fslWord('learn', 'ARAL', 'Aral', 'Learn', 'general', ['learn', 'learning', 'aral']),
  fslWord('sign', 'SENYAS (FSL)', 'Senyas (FSL)', 'Sign language (FSL)', 'general', ['sign', 'sign language', 'fsl', 'senyas'], { hands: 2 }),
  fslWord('welcome', 'WALANG ANUMAN', 'Walang anuman', "You're welcome", 'courtesy', ['welcome', 'you are welcome', 'walang anuman'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('understand', 'NAIINTINDIHAN', 'Naiintindihan', 'Understand', 'general', ['understand', 'naiintindihan', 'maintindihan'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('dont-understand', 'HINDI NAIINTINDIHAN', 'Hindi naiintindihan', "Don't understand", 'general', ['do not understand', 'i do not understand', 'hindi naiintindihan', 'hindi ko maintindihan'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('good-morning', 'MAGANDANG UMAGA', 'Magandang umaga', 'Good morning', 'greetings', ['good morning', 'magandang umaga'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('how-are-you', 'KUMUSTA KA', 'Kumusta ka?', 'How are you?', 'greetings', ['how are you', 'kumusta ka'], {
    hands: 2,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('nice-to-meet-you', 'IKINAGAGALAK KITANG MAKILALA', 'Ikinagagalak kitang makilala', 'Nice to meet you', 'greetings', ['nice to meet you', 'ikinagagalak kitang makilala'], {
    hands: 2,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('wait', 'SANDALI', 'Sandali', 'Wait', 'general', ['wait', 'hold on', 'sandali', 'teka'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('again', 'ULIT', 'Ulit', 'Again', 'general', ['again', 'repeat', 'ulit'], {
    hands: 2,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('how-much', 'MAGKANO', 'Magkano?', 'How much?', 'needs', ['how much', 'magkano'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('how-many', 'ILAN', 'Ilan?', 'How many?', 'needs', ['how many', 'ilan'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
];

export const VOCABULARY: Record<SignLanguage, VocabEntry[]> = {
  fsl: [...FSL_WORDS, ...ALPHABET_ENTRIES, ...FSL_NUMBER_ENTRIES],
};

// ---------------------------------------------------------------------------
// FSL phrase mappings
// ---------------------------------------------------------------------------
export const FSL_PHRASES: PhraseMapping[] = [
  {
    id: 'hello',
    filipino: 'Kumusta.',
    english: 'Hello.',
    inputs: ['hello', 'hi', 'kumusta'],
    signSequence: ['hello'],
    acceptedSignSequences: [['hello']],
    grammarNote: 'FSL greeting (KUMUSTA) is commonly used for both "Kumusta" and "Hello / How are you?".',
  },
  {
    id: 'goodbye',
    filipino: 'Paalam.',
    english: 'Goodbye.',
    inputs: ['goodbye', 'bye', 'paalam'],
    signSequence: ['goodbye'],
    acceptedSignSequences: [['goodbye']],
    grammarNote: 'FSL farewell (PAALAM).',
  },
  {
    id: 'thank-you',
    filipino: 'Salamat.',
    english: 'Thank you.',
    inputs: ['thank you', 'thanks', 'salamat'],
    signSequence: ['thank-you'],
    acceptedSignSequences: [['thank-you']],
    grammarNote: 'Single FSL courtesy sign (SALAMAT).',
  },
  {
    id: 'please',
    filipino: 'Paki.',
    english: 'Please.',
    inputs: ['please', 'paki', 'pakiusap'],
    signSequence: ['please'],
    acceptedSignSequences: [['please']],
    grammarNote: 'FSL polite request (PAKI).',
  },
  {
    id: 'yes-please',
    filipino: 'Oo, paki.',
    english: 'Yes, please.',
    inputs: ['yes please', 'oo paki'],
    signSequence: ['yes', 'please'],
    acceptedSignSequences: [['yes', 'please']],
    grammarNote: 'FSL gloss sequence: OO + PAKI.',
  },
  {
    id: 'no-thank-you',
    filipino: 'Hindi, salamat.',
    english: 'No, thank you.',
    inputs: ['no thank you', 'no thanks', 'hindi salamat'],
    signSequence: ['no', 'thank-you'],
    acceptedSignSequences: [['no', 'thank-you']],
    grammarNote: 'FSL gloss sequence: HINDI + SALAMAT.',
  },
  {
    id: 'how-are-you',
    filipino: 'Kumusta ka?',
    english: 'How are you?',
    inputs: ['how are you', 'kumusta ka'],
    signSequence: ['how-are-you'],
    acceptedSignSequences: [
      ['how-are-you'],
      ['hello', 'you'],
      ['how', 'you'],
    ],
    grammarNote: 'In FSL, KUMUSTA KA (with questioning facial expression) asks "Kumusta ka?".',
  },
  {
    id: 'my-name-is',
    filipino: 'Ang pangalan ko ay...',
    english: 'My name is...',
    inputs: ['my name is', 'my name', 'ang pangalan ko ay', 'pangalan ko ay'],
    signSequence: ['my', 'name'],
    acceptedSignSequences: [['my', 'name']],
    grammarNote: 'Sign AKIN + PANGALAN, then fingerspell your name using the FSL manual alphabet.',
  },
  {
    id: 'i-need-help',
    filipino: 'Kailangan ko ng tulong.',
    english: 'I need help.',
    inputs: ['i need help', 'need help', 'help me', 'kailangan ko ng tulong', 'tulong po'],
    signSequence: ['i', 'need', 'help'],
    acceptedSignSequences: [
      ['i', 'need', 'help'],
      ['need', 'help'],
      ['help', 'i'],
    ],
    grammarNote: 'FSL gloss sequence: AKO + KAILANGAN + TULONG.',
  },
  {
    id: 'good-morning',
    filipino: 'Magandang umaga.',
    english: 'Good morning.',
    inputs: ['good morning', 'magandang umaga'],
    signSequence: ['good-morning'],
    acceptedSignSequences: [['good-morning'], ['good', 'morning']],
    grammarNote: 'FSL greeting: MAGANDANG UMAGA.',
  },
  {
    id: 'what-is-your-name',
    filipino: 'Ano ang pangalan mo?',
    english: 'What is your name?',
    inputs: ['what is your name', 'whats your name', 'ano ang pangalan mo'],
    signSequence: ['you', 'name', 'what'],
    acceptedSignSequences: [
      ['you', 'name', 'what'],
      ['what', 'name', 'you'],
    ],
    grammarNote: 'FSL WH-question with questioning facial expression: IKAW + PANGALAN + ANO.',
  },
  {
    id: 'nice-to-meet-you',
    filipino: 'Ikinagagalak kitang makilala.',
    english: 'Nice to meet you.',
    inputs: ['nice to meet you', 'ikinagagalak kitang makilala'],
    signSequence: ['nice-to-meet-you'],
    acceptedSignSequences: [['nice-to-meet-you'], ['nice', 'meet', 'you']],
    grammarNote: 'FSL gloss: IKINAGAGALAK KITANG MAKILALA.',
  },
  {
    id: 'i-am-learning-sign-language',
    filipino: 'Nag-aaral ako ng FSL.',
    english: 'I am learning sign language.',
    inputs: [
      'i am learning sign language',
      'i am learning fsl',
      'learning sign language',
      'nag aaral ako ng fsl',
      'nag aaral ako ng sign language',
      'nagaaral ako ng fsl',
    ],
    signSequence: ['i', 'learn', 'sign'],
    acceptedSignSequences: [['i', 'learn', 'sign']],
    grammarNote: 'FSL gloss sequence: AKO + ARAL + SENYAS (FSL).',
  },
  {
    id: 'where-is-the-bathroom',
    filipino: 'Saan ang banyo?',
    english: 'Where is the bathroom?',
    inputs: [
      'where is the bathroom',
      'where is the restroom',
      'where is the cr',
      'wheres the bathroom',
      'saan ang banyo',
      'saan ang cr',
    ],
    signSequence: ['bathroom', 'where'],
    acceptedSignSequences: [
      ['bathroom', 'where'],
      ['where', 'bathroom'],
    ],
    grammarNote: 'Topic-first FSL question: BANYO/CR + SAAN with furrowed eyebrows.',
  },
  {
    id: 'i-love-you',
    filipino: 'Mahal kita.',
    english: 'I love you.',
    inputs: ['i love you', 'mahal kita'],
    signSequence: ['i-love-you'],
    acceptedSignSequences: [['i-love-you'], ['i', 'love', 'you']],
    grammarNote: 'Single widely recognized MAHAL KITA handshape in FSL.',
  },
  {
    id: 'i-do-not-understand',
    filipino: 'Hindi ko maintindihan.',
    english: 'I do not understand.',
    inputs: [
      'i do not understand',
      'i dont understand',
      'do not understand',
      'hindi naiintindihan',
      'hindi ko maintindihan',
    ],
    signSequence: ['dont-understand'],
    acceptedSignSequences: [['dont-understand'], ['no', 'understand']],
    grammarNote: 'FSL negation: HINDI NAIINTINDIHAN paired with a natural headshake.',
  },
];

export const PHRASES: Record<SignLanguage, PhraseMapping[]> = {
  fsl: FSL_PHRASES,
};

export function customSignToVocabEntry(sign: CustomSign): VocabEntry {
  const norm = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const aliases = Array.from(
    new Set([norm(sign.english), norm(sign.gloss), norm(sign.slug)].filter(Boolean)),
  );
  return {
    id: sign.slug,
    gloss: sign.gloss,
    filipino: sign.english,
    english: sign.english,
    category: sign.category,
    motion: sign.motion,
    hands: sign.hands,
    instructions:
      sign.instructions?.trim() ||
      (sign.motion === 'dynamic'
        ? 'Admin-trained custom movement sign. Follow the demo and perform clearly in front of the camera.'
        : 'Admin-trained custom handshape. Form the handshape cleanly and hold steady.'),
    previewMediaUrl: sign.preview_url ?? undefined,
    referenceLabel: sign.preview_url ? 'Tutorial video link' : undefined,
    aliases,
    needsVideoDemo: false,
  };
}

export function getRawBuiltInVocabulary(language: SignLanguage): VocabEntry[] {
  return VOCABULARY[language];
}

export function findVocabById(
  language: SignLanguage,
  id: string,
  opts: { includeDisabled?: boolean } = {},
): VocabEntry | null {
  const normalizedId = id === 'excuse-me' ? 'excuse' : id;
  const builtIn =
    VOCABULARY[language].find((v) => v.id === normalizedId) ??
    VOCABULARY[language].find((v) => v.id.toUpperCase() === normalizedId.toUpperCase()) ??
    null;

  const setting = getBuiltInSignSetting(language, builtIn?.id ?? normalizedId);
  const custom = getCustomSignById(language, normalizedId);

  if (!opts.includeDisabled && setting && !setting.is_enabled && !custom) {
    return null;
  }

  let resolvedBuiltIn = builtIn;
  if (builtIn && setting) {
    const extraAliases = [
      setting.filipino_override?.trim().toLowerCase(),
      setting.english_override?.trim().toLowerCase(),
    ].filter((x): x is string => Boolean(x));

    resolvedBuiltIn = {
      ...builtIn,
      gloss: setting.gloss_override?.trim() || builtIn.gloss,
      filipino: setting.filipino_override?.trim() || builtIn.filipino,
      english: setting.english_override?.trim() || builtIn.english,
      instructions: setting.instructions_override?.trim() || builtIn.instructions,
      previewMediaUrl: setting.media_url_override?.trim() || builtIn.previewMediaUrl,
      referenceLabel: setting.media_url_override?.trim()
        ? 'Tutorial video link'
        : builtIn.referenceLabel,
      aliases: Array.from(new Set([...builtIn.aliases, ...extraAliases])),
      needsVideoDemo:
        builtIn.needsVideoDemo && !(setting.media_url_override?.trim() || builtIn.previewMediaUrl),
    };
  }

  if (custom) {
    const customEntry = customSignToVocabEntry(custom);
    if (!resolvedBuiltIn) return customEntry;
    return {
      ...resolvedBuiltIn,
      gloss: custom.gloss || resolvedBuiltIn.gloss,
      filipino: custom.english || resolvedBuiltIn.filipino,
      english: custom.english || resolvedBuiltIn.english,
      motion: custom.motion,
      hands: custom.hands,
      instructions: custom.instructions?.trim() || resolvedBuiltIn.instructions,
      previewMediaUrl: custom.preview_url ?? resolvedBuiltIn.previewMediaUrl,
      referenceLabel: custom.preview_url ? 'Tutorial video link' : resolvedBuiltIn.referenceLabel,
      aliases: Array.from(new Set([...resolvedBuiltIn.aliases, ...customEntry.aliases])),
      needsVideoDemo: false,
    };
  }
  return resolvedBuiltIn;
}

export function getAllVocabulary(
  language: SignLanguage,
  opts: { includeDisabled?: boolean } = {},
): VocabEntry[] {
  const map = new Map<string, VocabEntry>();
  for (const v of VOCABULARY[language]) {
    const resolved = findVocabById(language, v.id, opts);
    if (resolved) map.set(resolved.id, resolved);
  }
  for (const custom of getActiveCustomSigns(language)) {
    const merged = findVocabById(language, custom.slug, opts);
    if (merged) map.set(merged.id, merged);
  }
  return Array.from(map.values());
}

const DEFAULT_SUGGESTIONS = [
  'Kumusta',
  'Salamat',
  'Paki',
  'Kumusta ka?',
  'Ang pangalan ko ay Alex',
  'Magandang umaga',
  'Ikinagagalak kitang makilala',
  'Hindi ko maintindihan',
  'Nag-aaral ako ng FSL',
  'Saan ang banyo?',
];

export function getSuggestedPhrases(language: SignLanguage = 'fsl'): string[] {
  const vocab = getAllVocabulary(language);
  const phrases = PHRASES[language];

  return DEFAULT_SUGGESTIONS.filter((phraseText) => {
    const norm = phraseText
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (norm === 'ang pangalan ko ay alex') {
      return Boolean(findVocabById(language, 'my') && findVocabById(language, 'name'));
    }

    const phraseMatch = phrases.find((p) => p.inputs.includes(norm));
    if (phraseMatch) {
      return phraseMatch.signSequence.every((sid) => Boolean(findVocabById(language, sid)));
    }

    return vocab.some((v) => v.aliases.includes(norm));
  });
}
