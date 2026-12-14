/**
 * VisuaLingo curriculum — single source of truth (Filipino Sign Language / FSL).
 *
 * Used by:
 *  - the app (offline / "guest" mode when Supabase isn't configured)
 *  - scripts/generate-seed.ts which emits supabase/seed.sql
 *
 * Keep this file free of app imports so it can run under plain Node (`--experimental-strip-types`).
 *
 * Sign labels: letters 'A'..'Z', digits '0'..'10', words/phrases as kebab-case slugs.
 * `recognizable` marks signs the camera model can recognize.
 */

export type SignLanguage = 'fsl';
export type LessonCategory = 'alphabet' | 'numbers' | 'words' | 'phrases';

export interface SeedItem {
  sign_label: string;
  meaning: string;
  instructions: string | null;
  media_url?: string | null;
  recognizable: boolean;
}

export interface SeedLesson {
  slug: string;
  language: SignLanguage;
  category: LessonCategory;
  title: string;
  description: string;
  xp_reward: number;
  items: SeedItem[];
}

export interface SeedResourceCategory {
  slug: string;
  name: string;
  description: string;
  icon: string;
  color: string;
}

export interface SeedResource {
  category_slug: string;
  title: string;
  description: string;
  url: string;
  resource_type: 'youtube' | 'video' | 'image' | 'article' | 'pdf' | 'link';
  display_mode: 'embed' | 'link';
  language: SignLanguage | null;
  tags: string[];
  is_featured?: boolean;
}

export const LANGUAGES: Record<SignLanguage, { name: string; short: string; flag: string }> = {
  fsl: { name: 'Filipino Sign Language', short: 'FSL', flag: '🇵🇭' },
};

export const CATEGORIES: Record<LessonCategory, { title: string; icon: string; color: string }> = {
  alphabet: { title: 'Alphabet', icon: 'text', color: '#58CC02' },
  numbers: { title: 'Numbers', icon: 'calculator', color: '#1CB0F6' },
  words: { title: 'Words', icon: 'chatbubble-ellipses', color: '#FF9600' },
  phrases: { title: 'Phrases', icon: 'chatbubbles', color: '#CE82FF' },
};

// ---------------------------------------------------------------------------
// FSL Manual Alphabet (A–Z).
// Admins can refine any instruction or attach demo media from Admin Studio.
// ---------------------------------------------------------------------------
const ALPHABET: Record<string, string> = {
  A: 'Make a fist with your thumb resting against the side of your index finger.',
  B: 'Hold your hand flat, fingers together pointing up, thumb folded across your palm.',
  C: 'Curve your fingers and thumb into the shape of the letter C.',
  D: 'Point your index finger up; curve the other fingers so their tips touch your thumb.',
  E: 'Bend your fingertips down over your thumb, which is tucked across your palm.',
  F: 'Touch your index fingertip to your thumb to make a circle; keep the other three fingers up and spread.',
  G: 'Point your index finger and thumb sideways, parallel to each other; other fingers closed.',
  H: 'Extend your index and middle fingers together, pointing sideways; palm faces you.',
  I: 'Make a fist and raise only your pinky finger.',
  J: 'Make the letter I, then trace a J in the air with your pinky.',
  K: 'Raise your index and middle fingers in a V, with your thumb touching the middle finger’s base.',
  L: 'Extend your thumb and index finger to form an L; other fingers closed.',
  M: 'Tuck your thumb under your index, middle and ring fingers.',
  N: 'Tuck your thumb under your index and middle fingers.',
  O: 'Curve all fingers so the fingertips touch your thumb, forming an O.',
  P: 'Make a K handshape and point it downward.',
  Q: 'Make a G handshape and point it downward.',
  R: 'Cross your middle finger over your index finger.',
  S: 'Make a fist with your thumb wrapped across the front of your fingers.',
  T: 'Make a fist with your thumb tucked between your index and middle fingers.',
  U: 'Raise your index and middle fingers together, pointing up.',
  V: 'Raise your index and middle fingers in a V, spread apart.',
  W: 'Raise your index, middle and ring fingers, spread apart; thumb holds the pinky.',
  X: 'Make a fist and raise your index finger in a hook shape.',
  Y: 'Extend your thumb and pinky; fold the other fingers down.',
  Z: 'With your index finger extended, trace a Z in the air.',
};

const MOTION_LETTERS = new Set(['J', 'Z']);

function alphabetItems(letters: string): SeedItem[] {
  return letters.split('').map((l) => ({
    sign_label: l,
    meaning: `Letter ${l}`,
    instructions: ALPHABET[l],
    recognizable: !MOTION_LETTERS.has(l),
  }));
}

const NUMBERS: Record<string, string> = {
  '0': 'Curve all your fingers to touch your thumb, forming an O.',
  '1': 'Raise your index finger, palm facing you.',
  '2': 'Raise your index and middle fingers, spread apart, palm facing you.',
  '3': 'Raise your thumb, index and middle fingers.',
  '4': 'Raise four fingers spread apart with your thumb tucked into your palm.',
  '5': 'Spread all five fingers open.',
  '6': 'Touch your pinky to your thumb; keep the other three fingers up.',
  '7': 'Touch your ring finger to your thumb; keep the other fingers up.',
  '8': 'Touch your middle finger to your thumb; keep the other fingers up.',
  '9': 'Touch your index finger to your thumb; keep the other fingers up.',
  '10': 'Make a thumbs-up and give it a small shake.',
};

const item = (
  sign_label: string,
  meaning: string,
  instructions: string | null,
  recognizable = false,
): SeedItem => ({ sign_label, meaning, instructions, recognizable });

// ---------------------------------------------------------------------------
// FSL Lessons
// ---------------------------------------------------------------------------
const FSL_WATCH = 'Follow the animated FSL hand preview (or attached video tutorial) to learn this FSL sign.';

const fslRaw: Omit<SeedLesson, 'language'>[] = [
  { slug: 'alphabet-1', category: 'alphabet', title: 'Alpabeto A–G', description: 'Unang mga titik ng FSL manual alphabet.', xp_reward: 10, items: alphabetItems('ABCDEFG') },
  { slug: 'alphabet-2', category: 'alphabet', title: 'Alpabeto H–N', description: 'Mga titik H hanggang N.', xp_reward: 10, items: alphabetItems('HIJKLMN') },
  { slug: 'alphabet-3', category: 'alphabet', title: 'Alpabeto O–T', description: 'Mga titik O hanggang T.', xp_reward: 10, items: alphabetItems('OPQRST') },
  { slug: 'alphabet-4', category: 'alphabet', title: 'Alpabeto U–Z', description: 'Tapusin ang alpabeto!', xp_reward: 10, items: alphabetItems('UVWXYZ') },
  {
    slug: 'numbers-1', category: 'numbers', title: 'Numero 1–5', description: 'Magbilang mula isa hanggang lima.', xp_reward: 10,
    items: ['1', '2', '3', '4', '5'].map((n) => ({
      sign_label: n,
      meaning: `Number ${n} (${['isa', 'dalawa', 'tatlo', 'apat', 'lima'][Number(n) - 1]})`,
      instructions: NUMBERS[n],
      recognizable: true,
    })),
  },
  {
    slug: 'words-greetings', category: 'words', title: 'Pagbati (Greetings)', description: 'Basic greetings and polite words.', xp_reward: 15,
    items: [
      item('hello', 'Kumusta / Hello', FSL_WATCH, true),
      item('thank-you', 'Salamat / Thank you', FSL_WATCH, true),
      item('please', 'Paki / Please', FSL_WATCH, true),
      item('yes', 'Oo / Yes', FSL_WATCH, true),
      item('no', 'Hindi / No', FSL_WATCH, true),
      item('welcome', 'Walang anuman / You’re welcome', FSL_WATCH, true),
    ],
  },
  {
    slug: 'words-people', category: 'words', title: 'Pamilya (Family)', description: 'Family and everyday words.', xp_reward: 15,
    items: [
      item('family', 'Pamilya / Family', FSL_WATCH, true),
      item('mother', 'Nanay / Mother', FSL_WATCH, true),
      item('father', 'Tatay / Father', FSL_WATCH, true),
      item('good', 'Mabuti / Good', FSL_WATCH, true),
      item('understand', 'Naiintindihan / Understand', FSL_WATCH, true),
    ],
  },
  {
    slug: 'phrases-basics', category: 'phrases', title: 'Mga Parirala (Phrases)', description: 'Useful everyday phrases.', xp_reward: 20,
    items: [
      item('good-morning', 'Magandang umaga / Good morning', FSL_WATCH, true),
      item('how-are-you', 'Kumusta ka? / How are you?', FSL_WATCH, true),
      item('nice-to-meet-you', 'Ikinagagalak kitang makilala / Nice to meet you', FSL_WATCH, true),
      item('dont-understand', 'Hindi naiintindihan / Don’t understand', FSL_WATCH, true),
    ],
  },
];

export const SEED_LESSONS: SeedLesson[] = fslRaw.map((l) => ({ ...l, language: 'fsl' }));

// ---------------------------------------------------------------------------
// Default resource categories (admins add authentic FSL resources in Admin Studio).
// ---------------------------------------------------------------------------
export const SEED_RESOURCE_CATEGORIES: SeedResourceCategory[] = [
  { slug: 'videos', name: 'Video Lessons', description: 'Watch FSL signs performed by fluent signers.', icon: 'play-circle', color: '#FF4B4B' },
  { slug: 'fingerspelling', name: 'Fingerspelling', description: 'Charts and drills for the FSL manual alphabet.', icon: 'hand-left', color: '#58CC02' },
  { slug: 'culture', name: 'Deaf Culture', description: 'Filipino Deaf history, community, and etiquette.', icon: 'people', color: '#CE82FF' },
  { slug: 'dictionaries', name: 'Dictionaries', description: 'Look up Filipino Sign Language signs.', icon: 'book', color: '#1CB0F6' },
];

export const SEED_RESOURCES: SeedResource[] = [
  {
    category_slug: 'dictionaries',
    title: 'SpreadTheSign International Sign Dictionary',
    description: 'Searchable multi-language visual sign dictionary with FSL and international signs.',
    url: 'https://www.spreadthesign.com/',
    resource_type: 'link',
    display_mode: 'link',
    language: 'fsl',
    tags: ['dictionary', 'fsl', 'signs'],
    is_featured: true,
  },
  {
    category_slug: 'culture',
    title: 'Republic Act No. 11106 — The Filipino Sign Language Act',
    description: 'Official Philippine law recognizing FSL as the national sign language of the Filipino Deaf.',
    url: 'https://lawphil.net/statutes/repacts/ra2018/ra_11106_2018.html',
    resource_type: 'article',
    display_mode: 'link',
    language: 'fsl',
    tags: ['ra-11106', 'law', 'deaf-rights'],
    is_featured: true,
  },
  {
    category_slug: 'culture',
    title: 'Filipino Sign Language Overview (Wikipedia)',
    description: 'History, linguistic background, and community context of Filipino Sign Language.',
    url: 'https://en.wikipedia.org/wiki/Filipino_Sign_Language',
    resource_type: 'article',
    display_mode: 'link',
    language: 'fsl',
    tags: ['history', 'linguistics', 'fsl'],
  },
  {
    category_slug: 'videos',
    title: 'DLS-CSB School of Deaf Education & Applied Studies (SDEAS)',
    description: 'Programs, advocacy, and Filipino Deaf education resources from Benilde SDEAS.',
    url: 'https://www.benilde.edu.ph/undergraduate-deaf-studies/',
    resource_type: 'link',
    display_mode: 'link',
    language: 'fsl',
    tags: ['benilde', 'education', 'community'],
  },
  {
    category_slug: 'fingerspelling',
    title: 'Manual Alphabet & Fingerspelling Guide',
    description: 'Reference overview of one-handed manual alphabet fingerspelling used in FSL.',
    url: 'https://en.wikipedia.org/wiki/Fingerspelling',
    resource_type: 'article',
    display_mode: 'link',
    language: 'fsl',
    tags: ['alphabet', 'fingerspelling'],
  },
];
