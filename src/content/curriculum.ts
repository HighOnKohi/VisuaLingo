/**
 * VisuaLingo curriculum — single source of truth.
 *
 * Used by:
 *  - the app (offline / "guest" mode when Supabase isn't configured)
 *  - scripts/generate-seed.ts which emits supabase/seed.sql
 *
 * Keep this file free of app imports so it can run under plain Node (`--experimental-strip-types`).
 *
 * Sign labels: letters 'A'..'Z', digits '0'..'10', words/phrases as kebab-case slugs.
 * `recognizable` marks static handshapes the camera model can be trained to recognize.
 */

export type SignLanguage = 'asl' | 'fsl';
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
  asl: { name: 'American Sign Language', short: 'ASL', flag: '🇺🇸' },
  fsl: { name: 'Filipino Sign Language', short: 'FSL', flag: '🇵🇭' },
};

export const CATEGORIES: Record<LessonCategory, { title: string; icon: string; color: string }> = {
  alphabet: { title: 'Alphabet', icon: 'text', color: '#58CC02' },
  numbers: { title: 'Numbers', icon: 'calculator', color: '#1CB0F6' },
  words: { title: 'Words', icon: 'chatbubble-ellipses', color: '#FF9600' },
  phrases: { title: 'Phrases', icon: 'chatbubbles', color: '#CE82FF' },
};

// ---------------------------------------------------------------------------
// Manual alphabet (ASL). The FSL manual alphabet is derived from the ASL one,
// so the same handshape descriptions are used as a starting point for FSL.
// Admins can refine any instruction or attach demo media from the admin panel.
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

function numberItems(nums: string[]): SeedItem[] {
  return nums.map((n) => ({
    sign_label: n,
    meaning: `Number ${n}`,
    instructions: NUMBERS[n],
    recognizable: n !== '10',
  }));
}

const item = (
  sign_label: string,
  meaning: string,
  instructions: string | null,
  recognizable = false,
): SeedItem => ({ sign_label, meaning, instructions, recognizable });

// ---------------------------------------------------------------------------
// Lessons
// ---------------------------------------------------------------------------
const aslRaw: Omit<SeedLesson, 'language'>[] = [
  { slug: 'alphabet-1', category: 'alphabet', title: 'Alphabet A–G', description: 'Your first letters of the manual alphabet.', xp_reward: 10, items: alphabetItems('ABCDEFG') },
  { slug: 'alphabet-2', category: 'alphabet', title: 'Alphabet H–N', description: 'Keep fingerspelling: H through N.', xp_reward: 10, items: alphabetItems('HIJKLMN') },
  { slug: 'alphabet-3', category: 'alphabet', title: 'Alphabet O–T', description: 'Letters O through T.', xp_reward: 10, items: alphabetItems('OPQRST') },
  { slug: 'alphabet-4', category: 'alphabet', title: 'Alphabet U–Z', description: 'Finish the alphabet!', xp_reward: 10, items: alphabetItems('UVWXYZ') },
  { slug: 'numbers-1', category: 'numbers', title: 'Numbers 0–5', description: 'Count from zero to five.', xp_reward: 10, items: numberItems(['0', '1', '2', '3', '4', '5']) },
  { slug: 'numbers-2', category: 'numbers', title: 'Numbers 6–10', description: 'Count from six to ten.', xp_reward: 10, items: numberItems(['6', '7', '8', '9', '10']) },
  {
    slug: 'words-greetings', category: 'words', title: 'Greetings & Manners', description: 'Polite everyday words.', xp_reward: 15,
    items: [
      item('hello', 'Hello', 'Touch a flat hand to the side of your forehead and move it outward, like a salute.'),
      item('thank-you', 'Thank you', 'Touch the fingertips of a flat hand to your chin, then move the hand forward and down.'),
      item('please', 'Please', 'Rub a flat hand in a circle on your chest.'),
      item('sorry', 'Sorry', 'Rub a fist (A handshape) in a circle on your chest.'),
      item('yes', 'Yes', 'Make an S fist and nod it up and down like a head nodding.'),
      item('no', 'No', 'Snap your extended index and middle fingers down onto your thumb.'),
    ],
  },
  {
    slug: 'words-people', category: 'words', title: 'People & Feelings', description: 'Talk about the people you care about.', xp_reward: 15,
    items: [
      item('family', 'Family', 'Hold both F hands in front of you and circle them outward until the pinkies touch.'),
      item('friend', 'Friend', 'Hook your index fingers together, then switch which hand is on top.'),
      item('love', 'Love', 'Cross your arms over your chest with fists, like a hug.'),
      item('help', 'Help', 'Place a thumbs-up fist on your flat palm and lift both hands together.'),
      item('good', 'Good', 'Touch a flat hand to your chin and bring it down onto your other palm.'),
      item('i-love-you', 'I love you', 'Extend your thumb, index finger and pinky; fold the middle and ring fingers.', true),
    ],
  },
  {
    slug: 'words-food', category: 'words', title: 'Food & Drink', description: 'Signs for mealtime.', xp_reward: 15,
    items: [
      item('eat', 'Eat', 'Bring the fingertips of a flat O hand to your mouth a couple of times.'),
      item('drink', 'Drink', 'Make a C hand like holding a cup and tip it toward your mouth.'),
      item('water', 'Water', 'Tap the index finger of a W hand against your chin.'),
      item('more', 'More', 'Tap the fingertips of both flat O hands together a few times.'),
    ],
  },
  {
    slug: 'phrases-intro', category: 'phrases', title: 'Introductions', description: 'Meet someone new.', xp_reward: 20,
    items: [
      item('nice-to-meet-you', 'Nice to meet you', 'NICE: slide one flat palm across the other. MEET: bring two raised index fingers together. YOU: point at the person.'),
      item('whats-your-name', 'What is your name?', 'YOUR: flat palm toward the person. NAME: tap two H hands together twice. WHAT: palms up with a small shake and a questioning face.'),
      item('my-name-is', 'My name is…', 'MY: flat hand on your chest. NAME: tap two H hands together twice. Then fingerspell your name.'),
      item('how-are-you', 'How are you?', 'HOW: bent hands back-to-back at your chest, roll them forward. YOU: point at the person, with raised eyebrows.'),
    ],
  },
  {
    slug: 'phrases-everyday', category: 'phrases', title: 'Everyday Phrases', description: 'Handy phrases for daily life.', xp_reward: 20,
    items: [
      item('good-morning', 'Good morning', 'GOOD: flat hand from chin onto your palm. MORNING: rest one hand in the crook of the other arm and raise the flat hand like a rising sun.'),
      item('see-you-later', 'See you later', 'SEE: V hand moves out from your eyes. LATER: L hand on your palm tips forward.'),
      item('i-dont-understand', 'I don’t understand', 'Point to yourself, then flick your index finger up near your forehead while shaking your head.'),
      item('excuse-me', 'Excuse me', 'Brush the fingertips of one hand across your other flat palm a few times.'),
    ],
  },
];
const aslLessons: SeedLesson[] = aslRaw.map((l) => ({ ...l, language: 'asl' }));

// FSL content: the manual alphabet and counting handshapes are a starting point;
// word/phrase demos should be attached by an admin (media_url) or reviewed by an FSL instructor.
const FSL_WATCH = 'Watch the demo video attached to this sign (or in Resources) to learn the FSL form.';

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
      item('hello', 'Kumusta / Hello', FSL_WATCH),
      item('thank-you', 'Salamat / Thank you', FSL_WATCH),
      item('please', 'Paki / Please', FSL_WATCH),
      item('sorry', 'Patawad / Sorry', FSL_WATCH),
      item('yes', 'Oo / Yes', FSL_WATCH),
      item('no', 'Hindi / No', FSL_WATCH),
    ],
  },
  {
    slug: 'words-people', category: 'words', title: 'Pamilya at Kaibigan', description: 'Family and friends.', xp_reward: 15,
    items: [
      item('family', 'Pamilya / Family', FSL_WATCH),
      item('friend', 'Kaibigan / Friend', FSL_WATCH),
      item('mother', 'Nanay / Mother', FSL_WATCH),
      item('father', 'Tatay / Father', FSL_WATCH),
      item('i-love-you', 'Mahal kita / I love you', 'Extend your thumb, index finger and pinky; fold the middle and ring fingers.', true),
    ],
  },
  {
    slug: 'phrases-basics', category: 'phrases', title: 'Mga Parirala (Phrases)', description: 'Useful everyday phrases.', xp_reward: 20,
    items: [
      item('good-morning', 'Magandang umaga / Good morning', FSL_WATCH),
      item('whats-your-name', 'Ano ang pangalan mo? / What is your name?', FSL_WATCH),
      item('nice-to-meet-you', 'Ikinagagalak kitang makilala / Nice to meet you', FSL_WATCH),
      item('see-you-later', 'Kita tayo mamaya / See you later', FSL_WATCH),
    ],
  },
];
const fslLessons: SeedLesson[] = fslRaw.map((l) => ({ ...l, language: 'fsl' }));

export const SEED_LESSONS: SeedLesson[] = [...aslLessons, ...fslLessons];

// ---------------------------------------------------------------------------
// Default resource categories (admins add the actual resource links in-app).
// ---------------------------------------------------------------------------
export const SEED_RESOURCE_CATEGORIES: SeedResourceCategory[] = [
  { slug: 'videos', name: 'Video Lessons', description: 'Watch signs performed by fluent signers.', icon: 'play-circle', color: '#FF4B4B' },
  { slug: 'fingerspelling', name: 'Fingerspelling', description: 'Charts and drills for the manual alphabet.', icon: 'hand-left', color: '#58CC02' },
  { slug: 'culture', name: 'Deaf Culture', description: 'History, community and etiquette.', icon: 'people', color: '#CE82FF' },
  { slug: 'dictionaries', name: 'Dictionaries', description: 'Look up any sign.', icon: 'book', color: '#1CB0F6' },
];

// Known, long-standing public sites. Admins can edit/remove these and add embeds.
export const SEED_RESOURCES: SeedResource[] = [
  {
    category_slug: 'dictionaries', title: 'Handspeak ASL Dictionary', description: 'A large online ASL dictionary with videos.',
    url: 'https://www.handspeak.com/', resource_type: 'link', display_mode: 'link', language: 'asl', tags: ['dictionary'],
  },
  {
    category_slug: 'dictionaries', title: 'Lifeprint (ASL University)', description: 'Free ASL lessons and dictionary by Dr. Bill Vicars.',
    url: 'https://www.lifeprint.com/', resource_type: 'link', display_mode: 'link', language: 'asl', tags: ['lessons', 'dictionary'], is_featured: true,
  },
];
