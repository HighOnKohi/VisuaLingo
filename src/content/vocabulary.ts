/**
 * Controlled beginner vocabulary and language-specific phrase catalog for ASL and FSL.
 *
 * IMPORTANT:
 *  - ASL and FSL are maintained as strictly separate catalogs.
 *  - External Lifeprint reference URLs (ASL only) were verified HTTP 200 with matching
 *    titles on 2026-12-06 (external links only, never re-hosted).
 *  - FSL word signs never copy ASL word instructions; instructors attach authentic FSL
 *    media in Admin Studio (lesson_items.media_url) or train from FSL-105 / FSL signers.
 *
 * Keep free of React/Expo imports so Node (`npm run test:core`) can import directly.
 */
import type { CustomSign, SignLanguage } from '../lib/types';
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
  /** Gloss displayed in sign sequences (e.g. 'HELLO' in ASL, 'KUMUSTA' in FSL). */
  gloss: string;
  /** Natural English meaning. */
  english: string;
  category: VocabCategory;
  motion: 'static' | 'dynamic';
  hands: 1 | 2;
  instructions: string;
  /** Verified direct video / YouTube / animated GIF demonstration URL (ASL Lifeprint). */
  previewMediaUrl?: string;
  /** Verified external reference page link (Lifeprint ASL source page for attribution). */
  referenceUrl?: string;
  referenceLabel?: string;
  /** Normalized English words/synonyms that map to this single sign. */
  aliases: string[];
  /** True when the entry requires an admin-attached video for full visual accuracy (e.g. FSL words). */
  needsVideoDemo?: boolean;
}

export interface PhraseMapping {
  id: string;
  english: string;
  /** Normalized English inputs accepted for English -> Sign lookup. */
  inputs: string[];
  /** Canonical sign sequence taught for English -> Sign (language-specific grammar). */
  signSequence: string[];
  /** Accepted sign-ID sequences in Sign -> English mode (canonical + common learner variants). */
  acceptedSignSequences: string[][];
  /** Linguistic explanation of ASL/FSL grammar vs English word order. */
  grammarNote: string;
}

const lp = (path: string) => `https://www.lifeprint.com/asl101/pages-signs/${path}.htm`;
const yt = (id: string) => `https://youtu.be/${id}`;
const lpAsset = (path: string) => `https://www.lifeprint.com/asl101/${path}`;

// ---------------------------------------------------------------------------
// Manual alphabet & numbers (shared base handshape descriptions; ASL & FSL
// manual alphabets share historical derivation, while word signs are separate)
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

const NUMBER_INSTRUCTIONS: Record<string, { instructions: string; motion: 'static' | 'dynamic'; word: string; fslWord?: string }> = {
  '0': { instructions: 'Curve all your fingers to touch your thumb, forming an O.', motion: 'static', word: 'zero' },
  '1': { instructions: 'Raise your index finger, palm facing you.', motion: 'static', word: 'one', fslWord: 'isa' },
  '2': { instructions: 'Raise your index and middle fingers, spread apart, palm facing you.', motion: 'static', word: 'two', fslWord: 'dalawa' },
  '3': { instructions: 'Raise your thumb, index, and middle fingers.', motion: 'static', word: 'three', fslWord: 'tatlo' },
  '4': { instructions: 'Raise four fingers spread apart with your thumb tucked into your palm.', motion: 'static', word: 'four', fslWord: 'apat' },
  '5': { instructions: 'Spread all five fingers open.', motion: 'static', word: 'five', fslWord: 'lima' },
  '6': { instructions: 'Touch your pinky to your thumb; keep the other three fingers up.', motion: 'static', word: 'six' },
  '7': { instructions: 'Touch your ring finger to your thumb; keep the other fingers up.', motion: 'static', word: 'seven' },
  '8': { instructions: 'Touch your middle finger to your thumb; keep the other fingers up.', motion: 'static', word: 'eight' },
  '9': { instructions: 'Touch your index finger to your thumb; keep the other fingers up.', motion: 'static', word: 'nine' },
  '10': { instructions: 'Make a thumbs-up and give it a small shake.', motion: 'dynamic', word: 'ten' },
};

const ALPHABET_ENTRIES: VocabEntry[] = Object.entries(ALPHABET_INSTRUCTIONS).map(([letter, meta]) => ({
  id: letter,
  gloss: `fs-${letter}`,
  english: `Letter ${letter}`,
  category: 'alphabet',
  motion: meta.motion,
  hands: 1,
  instructions: meta.instructions,
  // Verified HTTP 200 (1600x1600 HD) Lifeprint ASL manual alphabet illustration (shared base manual alphabet)
  previewMediaUrl: lpAsset(`fingerspelling/abc-gifs/${letter.toLowerCase()}.gif`),
  referenceUrl: lpAsset('fingerspelling/abc.htm'),
  referenceLabel: 'Lifeprint Manual Alphabet',
  aliases: [letter.toLowerCase(), `letter ${letter.toLowerCase()}`],
}));

const ASL_NUMBER_ENTRIES: VocabEntry[] = Object.entries(NUMBER_INSTRUCTIONS).map(([num, meta]) => {
  const n = Number(num);
  return {
    id: num,
    gloss: num,
    english: `Number ${num}`,
    category: 'numbers',
    motion: meta.motion,
    hands: 1,
    instructions: meta.instructions,
    // Verified HTTP 200 Lifeprint number photos (01..10) + O-handshape for 0
    previewMediaUrl:
      n === 0
        ? lpAsset('fingerspelling/abc-gifs/o.gif')
        : lpAsset(`signjpegs/numbers/number${String(n).padStart(2, '0')}.jpg`),
    referenceUrl: lp('n/numbers'),
    referenceLabel: 'Lifeprint ASL Numbers',
    aliases: [num, meta.word, `number ${num}`],
  };
});

const FSL_NUMBER_ENTRIES: VocabEntry[] = ['1', '2', '3', '4', '5'].map((num) => {
  const meta = NUMBER_INSTRUCTIONS[num];
  return {
    id: num,
    gloss: `${num} (${meta.fslWord?.toUpperCase()})`,
    english: `Number ${num} (${meta.fslWord})`,
    category: 'numbers',
    motion: meta.motion,
    hands: 1,
    instructions: meta.instructions,
    aliases: [num, meta.word, meta.fslWord ?? num, `number ${num}`],
  };
});

// ---------------------------------------------------------------------------
// ASL Word Vocabulary (36 words + 26 letters + 11 numbers)
// All 36 Lifeprint URLs below were verified HTTP 200 on 2026-12-06.
// ---------------------------------------------------------------------------
const ASL_WORDS: VocabEntry[] = [
  // Greetings
  {
    id: 'hello',
    gloss: 'HELLO',
    english: 'Hello',
    category: 'greetings',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Touch a flat open hand near the side of your forehead and move it outward in a friendly salute.',
    previewMediaUrl: lpAsset('videos/hello.mp4'),
    referenceUrl: lp('h/hello'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['hello', 'hi', 'hey'],
  },
  {
    id: 'goodbye',
    gloss: 'GOODBYE',
    english: 'Goodbye',
    category: 'greetings',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Hold an open hand up with palm facing out and fold your fingers down and up toward your palm.',
    previewMediaUrl: yt('4e14uNAn2Ao'),
    referenceUrl: lp('g/goodbye'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['goodbye', 'bye', 'bye bye'],
  },
  {
    id: 'morning',
    gloss: 'MORNING',
    english: 'Morning',
    category: 'greetings',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Rest your non-dominant hand in the crook of your dominant arm and raise your dominant flat hand upward like a rising sun.',
    previewMediaUrl: yt('iH8N44QMh7c'),
    referenceUrl: lp('m/morning'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['morning'],
  },
  // Courtesy
  {
    id: 'please',
    gloss: 'PLEASE',
    english: 'Please',
    category: 'courtesy',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Place a flat open hand on your chest and rub it in a gentle circular motion.',
    previewMediaUrl: yt('rnb9FxPO7is'),
    referenceUrl: lp('p/please'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['please'],
  },
  {
    id: 'thank-you',
    gloss: 'THANK-YOU',
    english: 'Thank you',
    category: 'courtesy',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Touch the fingertips of a flat hand to your chin, then move your hand forward and slightly downward toward the person.',
    previewMediaUrl: yt('2W0BDFUjsG0'),
    referenceUrl: lp('t/thankyou'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['thank you', 'thanks'],
  },
  {
    id: 'sorry',
    gloss: 'SORRY',
    english: 'Sorry',
    category: 'courtesy',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Make a closed fist (A handshape) and rub it in a small circle on your chest.',
    previewMediaUrl: lpAsset('gifs-animated/sorry.gif'),
    referenceUrl: lp('s/sorry'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['sorry', 'i am sorry', 'apologies'],
  },
  {
    id: 'excuse',
    gloss: 'EXCUSE-ME',
    english: 'Excuse me',
    category: 'courtesy',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Brush the fingertips of your dominant hand gently across your flat non-dominant palm a couple of times.',
    previewMediaUrl: lpAsset('gifs/e/excuse.gif'),
    referenceUrl: lp('e/excuse'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['excuse me', 'pardon me'],
  },
  // Responses
  {
    id: 'yes',
    gloss: 'YES',
    english: 'Yes',
    category: 'responses',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Make a closed S fist and nod it up and down at the wrist like a nodding head.',
    previewMediaUrl: yt('0usayvOXzHo'),
    referenceUrl: lp('y/yes'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['yes', 'yeah', 'yep'],
  },
  {
    id: 'no',
    gloss: 'NO',
    english: 'No',
    category: 'responses',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Extend your index and middle fingers and snap them down onto your thumb once or twice.',
    previewMediaUrl: yt('QJXKaOSyl4o'),
    referenceUrl: lp('n/no'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['no', 'nope'],
  },
  // People
  {
    id: 'i',
    gloss: 'I / ME',
    english: 'I / Me',
    category: 'people',
    motion: 'static',
    hands: 1,
    instructions: 'Point your index finger cleanly toward the center of your own chest.',
    previewMediaUrl: lpAsset('signjpegs/m/me1.jpg'),
    referenceUrl: lp('m/me'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['i', 'me'],
  },
  {
    id: 'you',
    gloss: 'YOU',
    english: 'You',
    category: 'people',
    motion: 'static',
    hands: 1,
    instructions: 'Point your index finger directly toward the person you are addressing.',
    previewMediaUrl: yt('JyB2t9Gkzos'),
    referenceUrl: lp('y/you'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['you'],
  },
  {
    id: 'my',
    gloss: 'MY',
    english: 'My',
    category: 'people',
    motion: 'static',
    hands: 1,
    instructions: 'Place a flat open palm against the center of your chest.',
    previewMediaUrl: yt('FW_4ABXQ_kQ'),
    referenceUrl: lp('m/my'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['my', 'mine'],
  },
  {
    id: 'your',
    gloss: 'YOUR',
    english: 'Your',
    category: 'people',
    motion: 'static',
    hands: 1,
    instructions: 'Hold a flat open palm facing outward toward the person you are addressing.',
    previewMediaUrl: yt('J5cjDBY1QU0'),
    referenceUrl: lp('y/your'),
    referenceLabel: 'Lifeprint ASL Preview',
    aliases: ['your', 'yours'],
  },
  {
    id: 'friend',
    gloss: 'FRIEND',
    english: 'Friend',
    category: 'people',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Hook your two index fingers together, then flip so the other index finger hooks on top.',
    previewMediaUrl: yt('6RRmIyhkMx0'),
    referenceUrl: lp('f/friend'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['friend'],
  },
  {
    id: 'family',
    gloss: 'FAMILY',
    english: 'Family',
    category: 'people',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Hold both F hands in front of you with thumbs and index fingers touching, then circle outward until your pinkies meet.',
    previewMediaUrl: yt('SxrxUgeTt00'),
    referenceUrl: lp('f/family'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['family'],
  },
  // Needs
  {
    id: 'need',
    gloss: 'NEED',
    english: 'Need',
    category: 'needs',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Form an X handshape (hooked index finger) and bend it downward sharply at the wrist.',
    previewMediaUrl: yt('Eo-vEE1gFxM'),
    referenceUrl: lp('n/need'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['need', 'must'],
  },
  {
    id: 'help',
    gloss: 'HELP',
    english: 'Help',
    category: 'needs',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Place a thumbs-up fist (A handshape) onto your flat non-dominant palm and lift both hands upward together.',
    previewMediaUrl: lpAsset('gifs/h/help.gif'),
    referenceUrl: lp('h/help'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['help', 'assist'],
  },
  {
    id: 'water',
    gloss: 'WATER',
    english: 'Water',
    category: 'needs',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Form a W handshape and tap the side of your index finger gently against your chin twice.',
    previewMediaUrl: yt('-SdOfxGhb0A'),
    referenceUrl: lp('w/water'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['water'],
  },
  {
    id: 'food',
    gloss: 'FOOD',
    english: 'Food',
    category: 'needs',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Bring the gathered fingertips of a flattened O hand to your lips twice.',
    previewMediaUrl: lpAsset('gifs/e/eat-food.gif'),
    referenceUrl: lp('f/food'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['food'],
  },
  {
    id: 'eat',
    gloss: 'EAT',
    english: 'Eat',
    category: 'needs',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Bring the fingertips of a flattened O hand toward your mouth in a single or double tap.',
    previewMediaUrl: lpAsset('gifs/e/eat.gif'),
    referenceUrl: lp('e/eat'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['eat', 'eating'],
  },
  {
    id: 'drink',
    gloss: 'DRINK',
    english: 'Drink',
    category: 'needs',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Form a C handshape as if holding a cup and tip it toward your mouth.',
    previewMediaUrl: yt('LqJM7wcUixQ'),
    referenceUrl: lp('d/drink'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['drink', 'drinking'],
  },
  {
    id: 'bathroom',
    gloss: 'BATHROOM',
    english: 'Bathroom',
    category: 'needs',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Form the letter T handshape (thumb tucked between index and middle fingers) and give it a small side-to-side shake.',
    previewMediaUrl: yt('2xdhyJEgXdI'),
    referenceUrl: lp('b/bathroom'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['bathroom', 'restroom', 'toilet'],
  },
  {
    id: 'more',
    gloss: 'MORE',
    english: 'More',
    category: 'needs',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Make flattened O hands with both hands and tap the fingertips together twice in front of you.',
    previewMediaUrl: lpAsset('gifs/m/more.gif'),
    referenceUrl: lp('m/more'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['more'],
  },
  // Emotions
  {
    id: 'happy',
    gloss: 'HAPPY',
    english: 'Happy',
    category: 'emotions',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Brush a flat hand upward off your upper chest once or twice with a smiling expression.',
    previewMediaUrl: yt('ZXHHO_DY6_A'),
    referenceUrl: lp('h/happy'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['happy', 'glad'],
  },
  {
    id: 'sad',
    gloss: 'SAD',
    english: 'Sad',
    category: 'emotions',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Hold both open hands slightly spread in front of your face and lower them slowly while looking downward.',
    previewMediaUrl: yt('zfkQYQhrZ6Q'),
    referenceUrl: lp('s/sad'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['sad'],
  },
  {
    id: 'love',
    gloss: 'LOVE',
    english: 'Love',
    category: 'emotions',
    motion: 'static',
    hands: 2,
    instructions: 'Cross both closed fists over your chest as if giving a hug.',
    previewMediaUrl: yt('DAZB0eVf5t0'),
    referenceUrl: lp('l/love'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['love'],
  },
  {
    id: 'i-love-you',
    gloss: 'I-LOVE-YOU',
    english: 'I love you',
    category: 'emotions',
    motion: 'static',
    hands: 1,
    instructions: 'Extend your thumb, index finger, and pinky while folding your middle and ring fingers down (combines I, L, and Y).',
    previewMediaUrl: lpAsset('images-signs/i_love_you.jpg'),
    referenceUrl: 'https://www.lifeprint.com/asl101/topics/i_love_you.htm',
    referenceLabel: 'Lifeprint ASL Preview',
    aliases: ['i love you', 'love you'],
  },
  // General & Questions
  {
    id: 'good',
    gloss: 'GOOD',
    english: 'Good',
    category: 'general',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Touch the fingertips of your flat dominant hand to your chin, then bring it down into your open non-dominant palm.',
    previewMediaUrl: yt('KLvLH7I80G0'),
    referenceUrl: lp('g/good'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['good', 'fine'],
  },
  {
    id: 'bad',
    gloss: 'BAD',
    english: 'Bad',
    category: 'general',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Touch your fingertips to your chin, then flip your palm downward away from your chin.',
    previewMediaUrl: yt('prwtXZ1o2As'),
    referenceUrl: lp('b/bad'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['bad'],
  },
  {
    id: 'name',
    gloss: 'NAME',
    english: 'Name',
    category: 'general',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Hold both hands in H handshapes (index and middle extended together) and tap the dominant fingers on top of the non-dominant fingers twice.',
    previewMediaUrl: yt('GbeC9TFuSX4'),
    referenceUrl: lp('n/name'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['name'],
  },
  {
    id: 'what',
    gloss: 'WHAT',
    english: 'What',
    category: 'general',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Hold both hands palms-up in front of you with a small side-to-side shake and furrowed eyebrows.',
    previewMediaUrl: yt('bnnE_k7BYOI'),
    referenceUrl: lp('w/what'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['what'],
  },
  {
    id: 'where',
    gloss: 'WHERE',
    english: 'Where',
    category: 'general',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Raise your index finger and wag it side-to-side with furrowed eyebrows.',
    previewMediaUrl: yt('HS0SXS-GHYY'),
    referenceUrl: lp('w/where'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['where'],
  },
  {
    id: 'how',
    gloss: 'HOW',
    english: 'How',
    category: 'general',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Place bent hands back-to-back in front of your chest, then roll them forward and open upward.',
    previewMediaUrl: yt('BaPzB4Xsq9Y'),
    referenceUrl: lp('h/how'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['how'],
  },
  {
    id: 'nice',
    gloss: 'NICE',
    english: 'Nice',
    category: 'general',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Slide the flat palm of your dominant hand smoothly forward across your upturned non-dominant palm.',
    previewMediaUrl: yt('2PeTh4Ym048'),
    referenceUrl: lp('n/nice'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['nice', 'clean'],
  },
  {
    id: 'meet',
    gloss: 'MEET',
    english: 'Meet',
    category: 'general',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Hold both index fingers upright facing each other and bring them together in front of you.',
    previewMediaUrl: yt('FC1R9kyegJY'),
    referenceUrl: lp('m/meet'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['meet'],
  },
  {
    id: 'learn',
    gloss: 'LEARN',
    english: 'Learn',
    category: 'general',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Pinch imaginary knowledge off your flat non-dominant palm and bring it up to your forehead.',
    previewMediaUrl: yt('78mzpzvN9tc'),
    referenceUrl: lp('l/learn'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['learn', 'learning'],
  },
  {
    id: 'sign',
    gloss: 'SIGN-LANGUAGE',
    english: 'Sign language',
    category: 'general',
    motion: 'dynamic',
    hands: 2,
    instructions: 'Point both index fingers inward and circle them alternately toward your body like turning bicycle pedals.',
    previewMediaUrl: yt('TRLHLtgHyzo'),
    referenceUrl: lp('s/sign'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['sign', 'sign language', 'asl'],
  },
  {
    id: 'see',
    gloss: 'SEE',
    english: 'See',
    category: 'general',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Point a V handshape near your eyes and move it forward.',
    previewMediaUrl: yt('7XQiv-PxecU'),
    referenceUrl: lp('s/see'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['see'],
  },
  {
    id: 'understand',
    gloss: 'UNDERSTAND',
    english: 'Understand',
    category: 'general',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Hold a closed fist near your temple and flick your index finger straight up like a lightbulb turning on.',
    previewMediaUrl: yt('5N10dIavSYc'),
    referenceUrl: lp('u/understand'),
    referenceLabel: 'Watch on Lifeprint (ASL)',
    aliases: ['understand'],
  },
];

// ---------------------------------------------------------------------------
// FSL Word Vocabulary — Strictly separate from ASL.
// Never copies ASL word handshape instructions. Instructors attach authentic
// FSL demo videos in Admin Studio or collect FSL-105 / signer data.
// ---------------------------------------------------------------------------
const FSL_VIDEO_NOTE =
  'Authentic FSL sign: attach a verified FSL video clip in Admin Studio → Lesson Media (or view FSL Resources). VisuaLingo does not substitute ASL word forms for FSL.';

const FSL_TRAINED_DEMO_NOTE =
  'Trained on authentic FSL landmark data (FSL-105 / Transactional FSL). Follow the animated hand skeleton preview for exact handshape, hand count, and movement path.';

const fslWord = (
  id: string,
  gloss: string,
  english: string,
  category: VocabCategory,
  aliases: string[],
  opts: { motion?: 'static' | 'dynamic'; hands?: 1 | 2; instructions?: string; needsVideoDemo?: boolean } = {},
): VocabEntry => ({
  id,
  gloss,
  english,
  category,
  motion: opts.motion ?? 'dynamic',
  hands: opts.hands ?? 1,
  instructions: opts.instructions ?? FSL_VIDEO_NOTE,
  aliases,
  needsVideoDemo: opts.needsVideoDemo ?? true,
});

const FSL_WORDS: VocabEntry[] = [
  fslWord('hello', 'KUMUSTA', 'Hello / How are you?', 'greetings', ['hello', 'hi', 'kumusta'], {
    hands: 1,
    instructions: `${FSL_TRAINED_DEMO_NOTE} Perform clearly in front of the camera, then pause briefly.`,
  }),
  fslWord('goodbye', 'PAALAM', 'Goodbye', 'greetings', ['goodbye', 'bye', 'paalam']),
  fslWord('morning', 'UMAGA', 'Morning', 'greetings', ['morning', 'umaga']),
  fslWord('please', 'PAKI', 'Please', 'courtesy', ['please', 'paki', 'pakiusap'], {
    hands: 1,
    instructions: `${FSL_TRAINED_DEMO_NOTE} Use a clear circular motion in front of your chest, then pause briefly.`,
  }),
  fslWord('thank-you', 'SALAMAT', 'Thank you', 'courtesy', ['thank you', 'thanks', 'salamat'], {
    hands: 2,
    instructions:
      'Authentic FSL SALAMAT (trained for both 2-hand emphatic and 1-hand versions): bring flat open hand(s) from near your chin smoothly forward and downward, then pause briefly.',
  }),
  fslWord('sorry', 'PATAWAD', 'Sorry', 'courtesy', ['sorry', 'patawad']),
  fslWord('yes', 'OO', 'Yes', 'responses', ['yes', 'oo'], {
    hands: 1,
    instructions: `${FSL_TRAINED_DEMO_NOTE} Nod the closed hand clearly, then pause briefly.`,
  }),
  fslWord('no', 'HINDI', 'No', 'responses', ['no', 'hindi'], {
    hands: 1,
    instructions: `${FSL_TRAINED_DEMO_NOTE} Perform the finger-snap / closure cleanly facing the camera.`,
  }),
  fslWord('i', 'AKO', 'I / Me', 'people', ['i', 'me', 'ako'], {
    motion: 'static',
    instructions: 'Point your index finger toward your own chest to indicate yourself (AKO).',
    needsVideoDemo: false,
  }),
  fslWord('you', 'IKAW', 'You', 'people', ['you', 'ikaw'], {
    motion: 'static',
    instructions: 'Point your index finger toward the person you are speaking with (IKAW).',
    needsVideoDemo: false,
  }),
  fslWord('my', 'AKIN', 'My', 'people', ['my', 'akin']),
  fslWord('friend', 'KAIBIGAN', 'Friend', 'people', ['friend', 'kaibigan'], { hands: 2 }),
  fslWord('family', 'PAMILYA', 'Family', 'people', ['family', 'pamilya'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('mother', 'NANAY', 'Mother', 'people', ['mother', 'mom', 'nanay'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('father', 'TATAY', 'Father', 'people', ['father', 'dad', 'tatay'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('need', 'KAILANGAN', 'Need', 'needs', ['need', 'kailangan']),
  fslWord('help', 'TULONG', 'Help', 'needs', ['help', 'tulong'], { hands: 2 }),
  fslWord('water', 'TUBIG', 'Water', 'needs', ['water', 'tubig']),
  fslWord('food', 'PAGKAIN', 'Food', 'needs', ['food', 'pagkain']),
  fslWord('eat', 'KAIN', 'Eat', 'needs', ['eat', 'kain']),
  fslWord('drink', 'INOM', 'Drink', 'needs', ['drink', 'inom']),
  fslWord('bathroom', 'BANYO / CR', 'Bathroom', 'needs', ['bathroom', 'restroom', 'cr', 'banyo']),
  fslWord('happy', 'MASAYA', 'Happy', 'emotions', ['happy', 'masaya']),
  fslWord('sad', 'MALUNGKOT', 'Sad', 'emotions', ['sad', 'malungkot']),
  fslWord('love', 'MAHAL', 'Love', 'emotions', ['love', 'mahal'], { hands: 2 }),
  fslWord('i-love-you', 'MAHAL KITA', 'I love you', 'emotions', ['i love you', 'mahal kita'], {
    motion: 'static',
    instructions: 'Extend your thumb, index finger, and pinky while folding your middle and ring fingers down (widely used in FSL for "Mahal kita").',
    needsVideoDemo: false,
  }),
  fslWord('good', 'MABUTI / MAGANDA', 'Good', 'general', ['good', 'mabuti'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('bad', 'MASAMA', 'Bad', 'general', ['bad', 'masama']),
  fslWord('name', 'PANGALAN', 'Name', 'general', ['name', 'pangalan'], { hands: 2 }),
  fslWord('what', 'ANO', 'What', 'general', ['what', 'ano']),
  fslWord('where', 'SAAN', 'Where', 'general', ['where', 'saan']),
  fslWord('how', 'PAANO', 'How', 'general', ['how', 'paano']),
  fslWord('nice', 'IKINAGAGALAK', 'Nice / Pleased', 'general', ['nice', 'ikinagagalak']),
  fslWord('meet', 'MAKILALA', 'Meet', 'general', ['meet', 'makilala'], { hands: 2 }),
  fslWord('learn', 'ARAL', 'Learn', 'general', ['learn', 'learning', 'aral']),
  fslWord('sign', 'SENYAS (FSL)', 'Sign language (FSL)', 'general', ['sign', 'sign language', 'fsl'], { hands: 2 }),
  fslWord('welcome', 'WALANG ANUMAN', "You're welcome", 'courtesy', ['welcome', 'you are welcome', 'walang anuman'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('understand', 'NAIINTINDIHAN', 'Understand', 'general', ['understand', 'naiintindihan'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('dont-understand', 'HINDI NAIINTINDIHAN', "Don't understand", 'general', ['do not understand', 'i do not understand', 'hindi naiintindihan'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('good-morning', 'MAGANDANG UMAGA', 'Good morning', 'greetings', ['good morning', 'magandang umaga'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('how-are-you', 'KUMUSTA KA', 'How are you?', 'greetings', ['how are you', 'kumusta ka'], {
    hands: 2,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('nice-to-meet-you', 'IKINAGAGALAK KITANG MAKILALA', 'Nice to meet you', 'greetings', ['nice to meet you'], {
    hands: 2,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('wait', 'SANDALI', 'Wait', 'general', ['wait', 'hold on', 'sandali', 'teka'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('again', 'ULIT', 'Again', 'general', ['again', 'repeat', 'ulit'], {
    hands: 2,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('how-much', 'MAGKANO', 'How much?', 'needs', ['how much', 'magkano'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
  fslWord('how-many', 'ILAN', 'How many?', 'needs', ['how many', 'ilan'], {
    hands: 1,
    instructions: FSL_TRAINED_DEMO_NOTE,
  }),
];

export const VOCABULARY: Record<SignLanguage, VocabEntry[]> = {
  asl: [...ASL_WORDS, ...ALPHABET_ENTRIES, ...ASL_NUMBER_ENTRIES],
  fsl: [...FSL_WORDS, ...ALPHABET_ENTRIES, ...FSL_NUMBER_ENTRIES],
};

// ---------------------------------------------------------------------------
// Language-specific phrase mappings
// ---------------------------------------------------------------------------
export const ASL_PHRASES: PhraseMapping[] = [
  {
    id: 'hello',
    english: 'Hello.',
    inputs: ['hello', 'hi', 'hey'],
    signSequence: ['hello'],
    acceptedSignSequences: [['hello']],
    grammarNote: 'Single friendly greeting sign with natural eye contact.',
  },
  {
    id: 'goodbye',
    english: 'Goodbye.',
    inputs: ['goodbye', 'bye', 'bye bye'],
    signSequence: ['goodbye'],
    acceptedSignSequences: [['goodbye']],
    grammarNote: 'Single farewell sign.',
  },
  {
    id: 'thank-you',
    english: 'Thank you.',
    inputs: ['thank you', 'thanks', 'thank you very much'],
    signSequence: ['thank-you'],
    acceptedSignSequences: [['thank-you']],
    grammarNote: 'ASL expresses "thank you" as one sign (not separate THANK + YOU).',
  },
  {
    id: 'please',
    english: 'Please.',
    inputs: ['please'],
    signSequence: ['please'],
    acceptedSignSequences: [['please']],
    grammarNote: 'Single polite request sign on the chest.',
  },
  {
    id: 'how-are-you',
    english: 'How are you?',
    inputs: ['how are you', 'how are you doing'],
    signSequence: ['how', 'you'],
    acceptedSignSequences: [
      ['how', 'you'],
      ['you', 'how'],
    ],
    grammarNote: 'ASL omits "are" and uses a WH-question facial expression (slightly furrowed eyebrows).',
  },
  {
    id: 'my-name-is',
    english: 'My name is...',
    inputs: ['my name is', 'my name'],
    signSequence: ['my', 'name'],
    acceptedSignSequences: [['my', 'name']],
    grammarNote: 'ASL omits "is": sign MY + NAME, then fingerspell your name letter by letter.',
  },
  {
    id: 'i-need-help',
    english: 'I need help.',
    inputs: ['i need help', 'need help', 'help me', 'please help me'],
    signSequence: ['i', 'need', 'help'],
    acceptedSignSequences: [
      ['i', 'need', 'help'],
      ['need', 'help'],
      ['help', 'i'],
      ['please', 'help'],
    ],
    grammarNote: 'Sign I + NEED + HELP (or directional HELP moved toward yourself for "help me").',
  },
  {
    id: 'good-morning',
    english: 'Good morning.',
    inputs: ['good morning'],
    signSequence: ['good', 'morning'],
    acceptedSignSequences: [['good', 'morning']],
    grammarNote: 'Compound greeting formed by signing GOOD followed by MORNING.',
  },
  {
    id: 'what-is-your-name',
    english: 'What is your name?',
    inputs: ['what is your name', 'whats your name', 'your name'],
    signSequence: ['your', 'name', 'what'],
    acceptedSignSequences: [
      ['your', 'name', 'what'],
      ['you', 'name', 'what'],
      ['what', 'your', 'name'],
    ],
    grammarNote: 'In ASL, WH-question words (WHAT) usually go at the end: YOUR + NAME + WHAT with furrowed eyebrows.',
  },
  {
    id: 'nice-to-meet-you',
    english: 'Nice to meet you.',
    inputs: ['nice to meet you', 'pleased to meet you'],
    signSequence: ['nice', 'meet', 'you'],
    acceptedSignSequences: [
      ['nice', 'meet', 'you'],
      ['nice', 'meet'],
    ],
    grammarNote: 'ASL drops the English infinitive "to": sign NICE + MEET + YOU.',
  },
  {
    id: 'i-am-learning-sign-language',
    english: 'I am learning sign language.',
    inputs: [
      'i am learning sign language',
      'i am learning asl',
      'learning sign language',
      'i learn sign language',
    ],
    signSequence: ['i', 'learn', 'sign'],
    acceptedSignSequences: [
      ['i', 'learn', 'sign'],
      ['learn', 'sign'],
    ],
    grammarNote: 'ASL does not use a separate "am" verb: sign I + LEARN + SIGN-LANGUAGE.',
  },
  {
    id: 'where-is-the-bathroom',
    english: 'Where is the bathroom?',
    inputs: [
      'where is the bathroom',
      'where is bathroom',
      'where is the restroom',
      'wheres the bathroom',
    ],
    signSequence: ['bathroom', 'where'],
    acceptedSignSequences: [
      ['bathroom', 'where'],
      ['where', 'bathroom'],
    ],
    grammarNote: 'ASL uses Topic-Comment / WH-final order and drops "is the": BATHROOM + WHERE with furrowed eyebrows.',
  },
  {
    id: 'i-love-you',
    english: 'I love you.',
    inputs: ['i love you', 'love you'],
    signSequence: ['i-love-you'],
    acceptedSignSequences: [['i-love-you'], ['i', 'love', 'you']],
    grammarNote: 'Can be expressed with the iconic single I-LOVE-YOU handshape or I + LOVE + YOU.',
  },
  {
    id: 'yes-please',
    english: 'Yes, please.',
    inputs: ['yes please'],
    signSequence: ['yes', 'please'],
    acceptedSignSequences: [['yes', 'please']],
    grammarNote: 'Sign YES followed by PLEASE.',
  },
  {
    id: 'no-thank-you',
    english: 'No, thank you.',
    inputs: ['no thank you', 'no thanks'],
    signSequence: ['no', 'thank-you'],
    acceptedSignSequences: [['no', 'thank-you']],
    grammarNote: 'Sign NO followed by THANK-YOU.',
  },
  {
    id: 'i-need-water',
    english: 'I need water.',
    inputs: ['i need water', 'water please'],
    signSequence: ['i', 'need', 'water'],
    acceptedSignSequences: [
      ['i', 'need', 'water'],
      ['water', 'please'],
    ],
    grammarNote: 'Sign I + NEED + WATER (or WATER + PLEASE for a polite request).',
  },
  {
    id: 'excuse-me',
    english: 'Excuse me.',
    inputs: ['excuse me', 'pardon me'],
    signSequence: ['excuse'],
    acceptedSignSequences: [['excuse']],
    grammarNote: 'Single courteous phrase sign.',
  },
  {
    id: 'i-do-not-understand',
    english: 'I do not understand.',
    inputs: ['i do not understand', 'i dont understand', 'do not understand'],
    signSequence: ['i', 'no', 'understand'],
    acceptedSignSequences: [
      ['i', 'no', 'understand'],
      ['no', 'understand'],
    ],
    grammarNote: 'In ASL, negation is paired with a headshake while signing UNDERSTAND.',
  },
];

export const FSL_PHRASES: PhraseMapping[] = [
  {
    id: 'hello',
    english: 'Hello.',
    inputs: ['hello', 'hi', 'kumusta'],
    signSequence: ['hello'],
    acceptedSignSequences: [['hello']],
    grammarNote: 'FSL greeting (KUMUSTA) is commonly used for both "Hello" and "How are you?".',
  },
  {
    id: 'goodbye',
    english: 'Goodbye.',
    inputs: ['goodbye', 'bye', 'paalam'],
    signSequence: ['goodbye'],
    acceptedSignSequences: [['goodbye']],
    grammarNote: 'FSL farewell (PAALAM).',
  },
  {
    id: 'thank-you',
    english: 'Thank you.',
    inputs: ['thank you', 'thanks', 'salamat'],
    signSequence: ['thank-you'],
    acceptedSignSequences: [['thank-you']],
    grammarNote: 'Single FSL courtesy sign (SALAMAT).',
  },
  {
    id: 'please',
    english: 'Please.',
    inputs: ['please', 'paki'],
    signSequence: ['please'],
    acceptedSignSequences: [['please']],
    grammarNote: 'FSL polite request (PAKI).',
  },
  {
    id: 'how-are-you',
    english: 'How are you?',
    inputs: ['how are you', 'kumusta ka'],
    signSequence: ['hello', 'you'],
    acceptedSignSequences: [
      ['hello', 'you'],
      ['how', 'you'],
      ['how-are-you'],
    ],
    grammarNote: 'In FSL, KUMUSTA + IKAW (with raised/questioning facial expression) asks "How are you?".',
  },
  {
    id: 'my-name-is',
    english: 'My name is...',
    inputs: ['my name is', 'my name'],
    signSequence: ['my', 'name'],
    acceptedSignSequences: [['my', 'name']],
    grammarNote: 'Sign AKIN + PANGALAN, then fingerspell your name using the FSL manual alphabet.',
  },
  {
    id: 'i-need-help',
    english: 'I need help.',
    inputs: ['i need help', 'need help', 'help me'],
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
    english: 'Good morning.',
    inputs: ['good morning', 'magandang umaga'],
    signSequence: ['good', 'morning'],
    acceptedSignSequences: [['good', 'morning'], ['good-morning']],
    grammarNote: 'FSL greeting: MAGANDA/MABUTI + UMAGA (Magandang umaga).',
  },
  {
    id: 'what-is-your-name',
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
    english: 'Nice to meet you.',
    inputs: ['nice to meet you'],
    signSequence: ['nice', 'meet', 'you'],
    acceptedSignSequences: [['nice', 'meet', 'you'], ['nice-to-meet-you']],
    grammarNote: 'FSL gloss sequence: IKINAGAGALAK + MAKILALA + IKAW.',
  },
  {
    id: 'i-am-learning-sign-language',
    english: 'I am learning sign language.',
    inputs: ['i am learning sign language', 'i am learning fsl', 'learning sign language'],
    signSequence: ['i', 'learn', 'sign'],
    acceptedSignSequences: [['i', 'learn', 'sign']],
    grammarNote: 'FSL gloss sequence: AKO + ARAL + SENYAS (FSL).',
  },
  {
    id: 'where-is-the-bathroom',
    english: 'Where is the bathroom?',
    inputs: ['where is the bathroom', 'where is the restroom', 'where is the cr', 'wheres the bathroom'],
    signSequence: ['bathroom', 'where'],
    acceptedSignSequences: [
      ['bathroom', 'where'],
      ['where', 'bathroom'],
    ],
    grammarNote: 'Topic-first FSL question: BANYO/CR + SAAN with furrowed eyebrows.',
  },
  {
    id: 'i-love-you',
    english: 'I love you.',
    inputs: ['i love you', 'mahal kita'],
    signSequence: ['i-love-you'],
    acceptedSignSequences: [['i-love-you'], ['i', 'love', 'you']],
    grammarNote: 'Single widely recognized MAHAL KITA handshape in FSL.',
  },
];

export const PHRASES: Record<SignLanguage, PhraseMapping[]> = {
  asl: ASL_PHRASES,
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

export function findVocabById(language: SignLanguage, id: string): VocabEntry | null {
  const normalizedId = id === 'excuse-me' ? 'excuse' : id;
  const builtIn =
    VOCABULARY[language].find((v) => v.id === normalizedId) ??
    VOCABULARY[language].find((v) => v.id.toUpperCase() === normalizedId.toUpperCase()) ??
    null;

  const custom = getCustomSignById(language, normalizedId);
  if (custom) {
    const customEntry = customSignToVocabEntry(custom);
    if (!builtIn) return customEntry;
    return {
      ...builtIn,
      gloss: custom.gloss || builtIn.gloss,
      english: custom.english || builtIn.english,
      motion: custom.motion,
      hands: custom.hands,
      instructions: custom.instructions?.trim() || builtIn.instructions,
      previewMediaUrl: custom.preview_url ?? builtIn.previewMediaUrl,
      referenceLabel: custom.preview_url ? 'Tutorial video link' : builtIn.referenceLabel,
      aliases: Array.from(new Set([...builtIn.aliases, ...customEntry.aliases])),
      needsVideoDemo: false,
    };
  }
  return builtIn;
}

export function getAllVocabulary(language: SignLanguage): VocabEntry[] {
  const map = new Map<string, VocabEntry>();
  for (const v of VOCABULARY[language]) {
    map.set(v.id, v);
  }
  for (const custom of getActiveCustomSigns(language)) {
    const merged = findVocabById(language, custom.slug);
    if (merged) map.set(merged.id, merged);
  }
  return Array.from(map.values());
}

export function getSuggestedPhrases(language: SignLanguage): string[] {
  return [
    'Hello',
    'Thank you',
    'Please',
    'How are you?',
    'My name is Alex',
    'I need help.',
    'Good morning.',
    'What is your name?',
    'Nice to meet you.',
    language === 'asl' ? 'I am learning sign language.' : 'I am learning FSL.',
    'Where is the bathroom?',
  ];
}
