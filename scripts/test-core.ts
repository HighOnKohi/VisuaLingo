/**
 * Node unit tests for core TypeScript logic:
 *  - landmarksV1 + mlpForward (including exact parity against Python ml/visualingo_ml)
 *  - seq_v1 dynamic features, MotionSegmenter, visualingo-seq-v1 & visualingo-gru-v1
 *    (including exact Python <-> TS parity)
 *  - streak calendar math
 *  - embed URL resolution & safety
 *
 * Run: npm run test:core
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';

// Allow Node --experimental-strip-types to resolve extensionless relative imports inside src/
register(
  `data:text/javascript,${encodeURIComponent(`
    import { existsSync } from 'node:fs';
    import { fileURLToPath } from 'node:url';
    export async function resolve(specifier, context, nextResolve) {
      try {
        return await nextResolve(specifier, context);
      } catch (err) {
        if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\\.\\w+$/.test(specifier) && context.parentURL) {
          const candidate = new URL(specifier + '.ts', context.parentURL);
          if (existsSync(fileURLToPath(candidate))) {
            return { url: candidate.href, shortCircuit: true };
          }
        }
        throw err;
      }
    }
  `)}`,
);

import type { CustomSign } from '../src/lib/types.ts';
import type { Landmark, MlpModel } from '../src/recognition/recognizer.ts';
import type { GruModel, HandObservation, SeqModel } from '../src/recognition/sequence.ts';

const { effectiveStreak, nextStreak } = await import('../src/lib/dates.ts');
const {
  buildNativeEmbedDocument,
  buildNativeVimeoEmbedUrl,
  buildNativeYouTubeEmbedUrl,
  detectResourceType,
  extractYouTubeId,
  isSafeHttpUrl,
  NATIVE_EMBED_BASE_URL,
  resolveEmbed,
  shouldAllowInEmbedWebView,
} = await import('../src/lib/embeds.ts');
const { setActiveBuiltInSignSettings } = await import(
  '../src/recognition/built-in-signs.ts'
);
const {
  getAllowedAdminTabs,
  getRoleLabel,
  hasAnyAdminAccess,
  resolvePermissions,
} = await import('../src/lib/permissions.ts');
const {
  buildCustomSignDemo,
  CUSTOM_SEQ_DIM,
  CUSTOM_SEQ_FRAMES,
  CUSTOM_STATIC_DIM,
  evaluateSampleConsistency,
  matchCustomDynamic,
  matchCustomStatic,
  setActiveCustomSigns,
  slugifySign,
} = await import('../src/recognition/custom-signs.ts');
const { createRecognizer, landmarksV1, mlpForward } = await import('../src/recognition/recognizer.ts');
const { createSequenceRecognizer, FRAME_DIM, frameVectorV1, GRU_FORMAT, gruForward, MotionSegmenter, orderHands, SEQ_DIM, SEQ_FORMAT, SEQ_FRAMES, sequenceV1, sequenceV1Timed } = await import('../src/recognition/sequence.ts');
const {
  filterStaticLabelsForMode,
  isDynamicLabelAllowedInMode,
  MODE_CONFIGS,
  PRIMARY_MODES,
} = await import('../src/recognition/modes.ts');
const { SignTranslationSession, translateSignSequence, UNCERTAIN_MESSAGE } = await import(
  '../src/translation/sign-to-english.ts'
);
const { normalizeEnglish, translateEnglishToSign } = await import(
  '../src/translation/english-to-sign.ts'
);
const { findVocabById, getAllVocabulary, getSuggestedPhrases } = await import(
  '../src/content/vocabulary.ts'
);
const {
  computeHandGeometry,
  computeHandScale,
  computeMotionTrail,
  taperedCapsuleSvgPath,
} = await import('../src/components/hand-overlay-geometry.ts');
const {
  evaluatePasswordStrength,
  formatAccountDate,
  isInvalidCredentialsError,
  isReauthRequiredError,
  validateDisplayName,
  validateEmailChange,
  validatePasswordChange,
} = await import('../src/lib/account.ts');

// 1. Streak logic
assert.equal(nextStreak(0, null, '2026-12-03'), 1);
assert.equal(nextStreak(3, '2026-12-03', '2026-12-03'), 3);
assert.equal(nextStreak(3, '2026-12-02', '2026-12-03'), 4);
assert.equal(nextStreak(5, '2026-12-01', '2026-12-03'), 1);
assert.equal(effectiveStreak(5, '2026-12-03', '2026-12-03'), 5);
assert.equal(effectiveStreak(5, '2026-12-02', '2026-12-03'), 5);
assert.equal(effectiveStreak(5, '2026-12-01', '2026-12-03'), 0);

// 2. Embeds
assert.equal(isSafeHttpUrl('https://youtube.com/watch?v=dQw4w9WgXcQ'), true);
assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
const yt = resolveEmbed('https://youtu.be/dQw4w9WgXcQ');
assert.equal(yt.kind, 'youtube');
assert.equal(yt.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1');
assert.equal(yt.videoId, 'dQw4w9WgXcQ');
assert.equal(detectResourceType('https://example.com/chart.png').type, 'image');
assert.equal(detectResourceType('https://example.com/guide.pdf').type, 'pdf');
assert.equal(detectResourceType('https://example.com/clip.m3u8').type, 'video');
assert.equal(extractYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.equal(extractYouTubeId('https://music.youtube.com/watch/?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
assert.equal(extractYouTubeId('https://www.youtube.com/watch?v=bad'), null);
assert.equal(
  resolveEmbed('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUv').embedUrl,
  'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/preview',
);
assert.equal(
  resolveEmbed('https://drive.google.com/uc?id=1AbCdEfGhIjKlMnOpQrStUv').embedUrl,
  'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/preview',
);
assert.ok(
  buildNativeYouTubeEmbedUrl('dQw4w9WgXcQ').startsWith('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?'),
);
assert.ok(
  buildNativeYouTubeEmbedUrl('dQw4w9WgXcQ', { standardDomain: true }).startsWith('https://www.youtube.com/embed/dQw4w9WgXcQ?'),
);
assert.equal(buildNativeVimeoEmbedUrl('123456789'), 'https://player.vimeo.com/video/123456789?playsinline=1&dnt=1');

const ytDoc = buildNativeEmbedDocument(yt, { title: 'Sign "A" <Demo>' });
assert.ok(ytDoc !== null);
assert.equal(ytDoc.baseUrl, NATIVE_EMBED_BASE_URL);
assert.ok(ytDoc.html.includes('strict-origin-when-cross-origin'));
assert.ok(ytDoc.html.includes('youtube-nocookie.com/embed/dQw4w9WgXcQ'));
assert.ok(ytDoc.html.includes('Sign &quot;A&quot; &lt;Demo&gt;'));
assert.ok(ytDoc.html.includes('youtube-error'));

const ytStdDoc = buildNativeEmbedDocument(yt, { title: 'Fallback', standardYouTubeDomain: true });
assert.ok(ytStdDoc && ytStdDoc.html.includes('https://www.youtube.com/embed/dQw4w9WgXcQ'));

const vimeoParsed = resolveEmbed('https://vimeo.com/channels/staffpicks/123456789');
assert.equal(vimeoParsed.kind, 'vimeo');
assert.equal(vimeoParsed.videoId, '123456789');
const vimeoDoc = buildNativeEmbedDocument(vimeoParsed, { title: 'Vimeo Demo' });
assert.ok(vimeoDoc && vimeoDoc.baseUrl === NATIVE_EMBED_BASE_URL && vimeoDoc.html.includes('player.vimeo.com/video/123456789'));

const videoDoc = buildNativeEmbedDocument(resolveEmbed('https://cdn.example.com/lesson.mp4?a=1&b=2'));
assert.ok(videoDoc && videoDoc.baseUrl === NATIVE_EMBED_BASE_URL);
assert.ok(videoDoc.html.includes('preload="metadata"') && videoDoc.html.includes('a=1&amp;b=2'));
assert.ok(videoDoc.html.includes('video-error'));

assert.equal(buildNativeEmbedDocument(resolveEmbed('https://example.com/pic.png')), null);
assert.equal(buildNativeEmbedDocument(resolveEmbed('https://example.com/article')), null);

assert.equal(shouldAllowInEmbedWebView('youtube', 'about:blank'), true);
assert.equal(shouldAllowInEmbedWebView('youtube', 'https://com.visualingo.app/'), true);
assert.equal(shouldAllowInEmbedWebView('youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'), true);
assert.equal(shouldAllowInEmbedWebView('youtube', 'https://accounts.google.com/'), true);
assert.equal(shouldAllowInEmbedWebView('youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'), false);
assert.equal(shouldAllowInEmbedWebView('youtube', 'https://youtu.be/dQw4w9WgXcQ'), false);
assert.equal(shouldAllowInEmbedWebView('youtube', 'https://www.youtube.com/'), false);
assert.equal(shouldAllowInEmbedWebView('vimeo', 'https://player.vimeo.com/video/123456789'), true);
assert.equal(shouldAllowInEmbedWebView('vimeo', 'https://vimeo.com/123456789'), false);
assert.equal(shouldAllowInEmbedWebView('iframe', 'https://drive.google.com/file/d/abc/preview'), true);

// 3. landmarksV1 invariance & MLP forward pass
const rightHand: Landmark[] = Array.from({ length: 21 }, (_, i) => ({
  x: 0.3 + i * 0.015,
  y: 0.5 - (i % 5) * 0.04,
  z: -0.01 * (i % 3),
}));
const mirroredLeft: Landmark[] = rightHand.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z }));
const fRight = landmarksV1(rightHand, 'Right');
const fLeft = landmarksV1(mirroredLeft, 'Left');
assert.equal(fRight.length, 63);
for (let i = 0; i < 63; i++) {
  assert.ok(Math.abs(fRight[i] - fLeft[i]) < 1e-9, `mirror mismatch at ${i}`);
}

const toyModel: MlpModel = {
  format: 'visualingo-mlp-v1',
  labels: ['A', 'B'],
  layers: [
    {
      weights: Array.from({ length: 63 }, (_, i) => [i % 2 === 0 ? 0.5 : -0.1, -0.2]),
      bias: [0.1, 0.2],
      activation: 'relu',
    },
    {
      weights: [
        [2.0, -1.0],
        [-0.5, 1.5],
      ],
      bias: [0.0, 0.0],
      activation: 'softmax',
    },
  ],
};
const probs = mlpForward(toyModel, fRight);
assert.ok(Math.abs(probs[0] + probs[1] - 1) < 1e-9);
const rec = createRecognizer(toyModel);
assert.equal(rec.source, 'model');
assert.equal(rec.predict(fRight).label, probs[0] > probs[1] ? 'A' : 'B');

// 4. Dynamic sequence features (seq_v1), MotionSegmenter, visualingo-seq-v1 & GRU
function synthHand(wx: number, wy: number, scale: number, open: boolean): Landmark[] {
  const pts: Landmark[] = Array.from({ length: 21 }, () => ({ x: wx, y: wy, z: 0 }));
  const bases = [1, 5, 9, 13, 17];
  for (let fi = 0; fi < bases.length; fi++) {
    const base = bases[fi];
    const xOff = (fi - 2) * 0.22 * scale;
    for (let j = 0; j < 4; j++) {
      // MCP is j=0, TIP is j=3: open hand extends far from wrist, fist curls close to MCP
      const mult = open ? 0.35 + j * 0.24 : 0.36 + (j === 0 ? 0 : 0.04);
      pts[base + j] = { x: wx + xOff, y: wy - mult * scale, z: 0 };
    }
  }
  return pts;
}

const hRightObs: HandObservation = { landmarks: synthHand(0.4, 0.5, 0.12, true), handedness: 'Right' };
const hLeftObs: HandObservation = { landmarks: synthHand(0.6, 0.5, 0.1, false), handedness: 'Left' };
const ordered1 = orderHands([hLeftObs, hRightObs]);
assert.equal(ordered1.a?.handedness, 'Right');
assert.equal(ordered1.b?.handedness, 'Left');
assert.equal(ordered1.mirror, false);

const fvTwo = frameVectorV1([hRightObs, hLeftObs]);
assert.ok(fvTwo && fvTwo.length === FRAME_DIM);

// Mirror invariance for single-hand sequences
const seqFramesR: number[][] = [];
const seqFramesL: number[][] = [];
for (let k = 0; k < 8; k++) {
  const ptsR = synthHand(0.35 + k * 0.03, 0.5, 0.12, true);
  const ptsL = ptsR.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z }));
  seqFramesR.push(frameVectorV1([{ landmarks: ptsR, handedness: 'Right' }])!);
  seqFramesL.push(frameVectorV1([{ landmarks: ptsL, handedness: 'Left' }])!);
}
const seqR = sequenceV1(seqFramesR, 800)!;
const seqL = sequenceV1(seqFramesL, 800)!;
assert.equal(seqR.length, SEQ_DIM);
for (let i = 0; i < SEQ_DIM; i++) {
  assert.ok(Math.abs(seqR[i] - seqL[i]) < 1e-9, `seq mirror mismatch at ${i}`);
}

// MotionSegmenter emits a completed clip after move + rest (including bridging a 2-frame dropout)
const seg = new MotionSegmenter();
let foundSeg = null;
for (let k = 0; k < 33; k++) {
  if (k === 10 || k === 11) {
    seg.push(k * 33, null);
    continue;
  }
  const wx = k < 5 ? 0.5 : k < 17 ? 0.5 + (k - 4) * 0.015 : 0.5 + 12 * 0.015;
  const fv = frameVectorV1([{ landmarks: synthHand(wx, 0.5, 0.1, true), handedness: 'Right' }])!;
  const res = seg.push(k * 33, fv);
  if (res) foundSeg = res;
}
assert.ok(foundSeg !== null, 'MotionSegmenter should emit one segment even with 2-frame dropout');

// Sequence recognizer honors background '_' classes and confidence/margin thresholds
const toySeqModel: SeqModel = {
  format: SEQ_FORMAT,
  language: 'fsl',
  features: 'seq_v1',
  frames: SEQ_FRAMES,
  labels: ['_none', 'hello', 'yes'],
  layers: [
    {
      weights: Array.from({ length: SEQ_DIM }, () => [0, 0, 0]),
      bias: [0.0, 4.0, 0.0],
      activation: 'softmax',
    },
  ],
};
const seqRec = createSequenceRecognizer(toySeqModel);
assert.equal(seqRec.available, true);
assert.equal(seqRec.predict(seqR).label, 'hello');

const bgSeqModel: SeqModel = {
  ...toySeqModel,
  layers: [{ weights: Array.from({ length: SEQ_DIM }, () => [0, 0, 0]), bias: [5.0, 0.0, 0.0], activation: 'softmax' }],
};
assert.equal(createSequenceRecognizer(bgSeqModel).predict(seqR).label, null);

// Deterministic visualingo-gru-v1 model test
const H_TOY = 4;
const toyGruModel: GruModel = {
  format: GRU_FORMAT,
  language: 'fsl',
  features: 'seq_v1',
  pooling: 'last_mean_max_dur',
  frames: SEQ_FRAMES,
  input_size: FRAME_DIM,
  hidden_size: H_TOY,
  labels: ['_none', 'hello', 'thank-you'],
  gru: {
    w_ih: Array.from({ length: FRAME_DIM }, (_, i) =>
      Array.from({ length: 3 * H_TOY }, (_, j) => Math.sin(i * 0.3 + j * 0.7) * 0.25),
    ),
    w_hh: Array.from({ length: H_TOY }, (_, i) =>
      Array.from({ length: 3 * H_TOY }, (_, j) => Math.cos(i * 0.5 - j * 0.4) * 0.2),
    ),
    b_ih: Array.from({ length: 3 * H_TOY }, (_, j) => (j % 3) * 0.05 - 0.05),
    b_hh: Array.from({ length: 3 * H_TOY }, (_, j) => ((j + 1) % 3) * 0.04 - 0.04),
  },
  layers: [
    {
      weights: Array.from({ length: 3 * H_TOY + 1 }, (_, i) => [
        Math.sin(i * 0.4) * 0.3,
        Math.cos(i * 0.2) * 0.4,
        -Math.sin(i * 0.3) * 0.2,
      ]),
      bias: [-0.1, 0.5, 0.1],
      activation: 'softmax',
    },
  ],
};
const gruProbsTs = gruForward(toyGruModel, seqR);
assert.equal(gruProbsTs.length, 3);
assert.ok(Math.abs(gruProbsTs.reduce((a, b) => a + b, 0) - 1) < 1e-9);
const gruRec = createSequenceRecognizer(toyGruModel, { minConfidence: 0.2, minMargin: 0.0 });
assert.equal(gruRec.available, true);
assert.equal(gruRec.kind, 'gru');

// 5. Cross-language check against Python ml/visualingo_ml (supports Windows & Unix venvs)
const pyCandidates = [
  join(process.cwd(), 'ml', '.venv', 'Scripts', 'python.exe'),
  join(process.cwd(), 'ml', '.venv', 'bin', 'python'),
];
const pyBin = pyCandidates.find((p) => existsSync(p));
if (pyBin) {
  const twoHandSeqTs = sequenceV1(
    [
      frameVectorV1([hRightObs, hLeftObs])!,
      frameVectorV1([
        { landmarks: synthHand(0.45, 0.48, 0.12, true), handedness: 'Right' },
        { landmarks: synthHand(0.58, 0.49, 0.1, false), handedness: 'Left' },
      ])!,
      frameVectorV1([
        { landmarks: synthHand(0.52, 0.44, 0.12, true), handedness: 'Right' },
        { landmarks: synthHand(0.55, 0.47, 0.1, false), handedness: 'Left' },
      ])!,
    ],
    750,
  )!;
  const unevenTimestamps = [100, 720, 850];
  const twoHandTimedTs = sequenceV1Timed(
    [
      frameVectorV1([hRightObs, hLeftObs])!,
      frameVectorV1([
        { landmarks: synthHand(0.45, 0.48, 0.12, true), handedness: 'Right' },
        { landmarks: synthHand(0.58, 0.49, 0.1, false), handedness: 'Left' },
      ])!,
      frameVectorV1([
        { landmarks: synthHand(0.52, 0.44, 0.12, true), handedness: 'Right' },
        { landmarks: synthHand(0.55, 0.47, 0.1, false), handedness: 'Left' },
      ])!,
    ],
    unevenTimestamps,
    750,
  )!;

  const pyOut = execFileSync(
    pyBin,
    [
      '-c',
      `
import json, sys, numpy as np
sys.path.insert(0, 'ml')
from visualingo_ml.features import landmarks_v1
from visualingo_ml.gru_model import gru_forward
from visualingo_ml.model_io import forward
from visualingo_ml.sequence import frame_vector_v1, sequence_v1, sequence_v1_timed
payload = json.loads(sys.stdin.read())
feats = landmarks_v1(payload['pts'], 'Right')
probs = forward(payload['model'], np.asarray([feats], dtype=np.float32))[0]
seq_frames = [frame_vector_v1([(np.asarray(h['pts']), h['hand']) for h in fr]) for fr in payload['seqFrames']]
seq_vec = sequence_v1(seq_frames, 750.0)
seq_timed = sequence_v1_timed(seq_frames, payload['timestamps'], 750.0)
gru_probs = gru_forward(payload['gruModel'], np.asarray([seq_vec], dtype=np.float64))[0]
print(json.dumps({'feats': feats.tolist(), 'probs': probs.tolist(), 'seq': seq_vec.tolist(), 'seqTimed': seq_timed.tolist(), 'gruProbs': gru_probs.tolist()}))
`,
    ],
    {
      input: JSON.stringify({
        pts: rightHand.map((p) => [p.x, p.y, p.z]),
        model: toyModel,
        gruModel: toyGruModel,
        timestamps: unevenTimestamps,
        seqFrames: [
          [
            { pts: hRightObs.landmarks.map((p) => [p.x, p.y, p.z]), hand: 'Right' },
            { pts: hLeftObs.landmarks.map((p) => [p.x, p.y, p.z]), hand: 'Left' },
          ],
          [
            { pts: synthHand(0.45, 0.48, 0.12, true).map((p) => [p.x, p.y, p.z]), hand: 'Right' },
            { pts: synthHand(0.58, 0.49, 0.1, false).map((p) => [p.x, p.y, p.z]), hand: 'Left' },
          ],
          [
            { pts: synthHand(0.52, 0.44, 0.12, true).map((p) => [p.x, p.y, p.z]), hand: 'Right' },
            { pts: synthHand(0.55, 0.47, 0.1, false).map((p) => [p.x, p.y, p.z]), hand: 'Left' },
          ],
        ],
      }),
      encoding: 'utf8',
    },
  );
  const parsed = JSON.parse(pyOut) as {
    feats: number[];
    probs: number[];
    seq: number[];
    seqTimed: number[];
    gruProbs: number[];
  };
  for (let i = 0; i < 63; i++) {
    assert.ok(Math.abs(fRight[i] - parsed.feats[i]) < 1e-5, `Python/TS feature mismatch at ${i}`);
  }
  for (let k = 0; k < 2; k++) {
    assert.ok(Math.abs(probs[k] - parsed.probs[k]) < 1e-5, `Python/TS MLP mismatch at ${k}`);
  }
  assert.equal(parsed.seq.length, SEQ_DIM);
  for (let i = 0; i < SEQ_DIM; i++) {
    assert.ok(Math.abs(twoHandSeqTs[i] - parsed.seq[i]) < 1e-5, `Python/TS seq_v1 mismatch at ${i}`);
    assert.ok(Math.abs(twoHandTimedTs[i] - parsed.seqTimed[i]) < 1e-5, `Python/TS sequence_v1_timed mismatch at ${i}`);
  }
  const twoHandGruTs = gruForward(toyGruModel, twoHandSeqTs);
  assert.equal(parsed.gruProbs.length, twoHandGruTs.length);
  for (let k = 0; k < twoHandGruTs.length; k++) {
    assert.ok(Math.abs(twoHandGruTs[k] - parsed.gruProbs[k]) < 1e-5, `Python/TS GRU mismatch at ${k}`);
  }
  console.log('Python <-> TypeScript landmarks_v1, seq_v1, sequence_v1_timed, MLP & GRU parity verified!');
}

// 6. Sign-to-English translation tests (mode isolation, stability, duplicates, uncertainty, FSL phrases)
{
  const alphaSession = new SignTranslationSession('fsl', {
    mode: 'alphabet',
    staticHoldMs: 500,
    duplicateCooldownMs: 1500,
  });

  // Static hold stability + duplicate suppression in Alphabet Mode
  let u = alphaSession.pushStatic('A', 0.85, 'starter', 100);
  assert.equal(u.status, 'holding');
  assert.equal(u.tokens.length, 0);
  u = alphaSession.pushStatic('A', 0.85, 'starter', 350);
  assert.equal(u.status, 'holding');
  assert.ok(u.holdProgress > 0.4 && u.holdProgress < 0.6);
  u = alphaSession.pushStatic('A', 0.85, 'starter', 650);
  assert.equal(u.status, 'recognized');
  assert.equal(u.tokens.length, 1);
  assert.equal(u.tokens[0].id, 'A');
  assert.equal(u.translation.kind, 'fingerspell');
  assert.equal(u.translation.english, 'A');

  // Holding the same static sign longer must NOT emit duplicates
  u = alphaSession.pushStatic('A', 0.85, 'starter', 1200);
  assert.equal(u.tokens.length, 1);
  assert.equal(u.committed, null);

  // Dynamic word signs are ignored in Alphabet Mode
  u = alphaSession.pushDynamic({ label: 'hello', confidence: 0.9, source: 'model', uncertain: false }, 1400);
  assert.equal(u.tokens.length, 1);

  // Phrase Mode: strictly blocks alphabet letters & decodes controlled FSL phrases with partial-prefix awareness
  const phraseSession = new SignTranslationSession('fsl', {
    mode: 'phrase',
    staticHoldMs: 500,
    duplicateCooldownMs: 1500,
  });

  // Stray letter 'A' MUST be rejected in Phrase Mode
  u = phraseSession.pushStatic('A', 0.9, 'starter', 1500);
  assert.equal(u.tokens.length, 0);

  // Low-confidence / uncertain dynamic segment surfaces exact message and never appends
  u = phraseSession.pushDynamic({ label: null, confidence: 0.2, source: 'model', uncertain: true }, 1600);
  assert.equal(u.status, 'uncertain');
  assert.equal(u.statusMessage, UNCERTAIN_MESSAGE);
  assert.equal(u.tokens.length, 0);

  // Partial phrase I + NEED -> phrase-in-progress (never prematurely finalized)
  phraseSession.appendManual('i', 2000);
  u = phraseSession.appendManual('need', 2400);
  assert.equal(u.translation.kind, 'phrase-in-progress');
  assert.ok(u.translation.nextExpected?.includes('TULONG'));

  // Completing with dynamic HELP -> "I need help."
  u = phraseSession.pushDynamic({ label: 'help', confidence: 0.8, source: 'model', uncertain: false }, 2800);
  assert.equal(u.translation.kind, 'phrase');
  assert.equal(u.translation.english, 'I need help.');

  // Duplicate dynamic sign within cooldown is suppressed
  u = phraseSession.pushDynamic({ label: 'help', confidence: 0.8, source: 'model', uncertain: false }, 3100);
  assert.equal(u.committed, null);
  assert.equal(u.tokens.length, 3);

  // FSL WH-final phrase recognition: YOU + NAME + WHAT -> "What is your name?"
  const fslWh = translateSignSequence(
    'fsl',
    [
      { id: 'you', gloss: 'IKAW', english: 'You', confidence: 0.9, kind: 'static', source: 'model', at: 1 },
      { id: 'name', gloss: 'PANGALAN', english: 'Name', confidence: 0.9, kind: 'dynamic', source: 'model', at: 2 },
      { id: 'what', gloss: 'ANO', english: 'What', confidence: 0.9, kind: 'dynamic', source: 'model', at: 3 },
    ],
    'phrase',
  );
  assert.equal(fslWh.kind, 'phrase');
  assert.equal(fslWh.english, 'What is your name?');

  // MY + NAME + fingerspelled letters -> "My name is Alex."
  const nameSeq = translateSignSequence(
    'fsl',
    [
      { id: 'my', gloss: 'AKIN', english: 'My', confidence: 0.9, kind: 'static', source: 'model', at: 1 },
      { id: 'name', gloss: 'PANGALAN', english: 'Name', confidence: 0.9, kind: 'dynamic', source: 'model', at: 2 },
      { id: 'A', gloss: 'fs-A', english: 'Letter A', confidence: 0.9, kind: 'static', source: 'starter', at: 3 },
      { id: 'L', gloss: 'fs-L', english: 'Letter L', confidence: 0.9, kind: 'static', source: 'starter', at: 4 },
      { id: 'E', gloss: 'fs-E', english: 'Letter E', confidence: 0.9, kind: 'static', source: 'starter', at: 5 },
      { id: 'X', gloss: 'fs-X', english: 'Letter X', confidence: 0.9, kind: 'static', source: 'starter', at: 6 },
    ],
    'phrase',
  );
  assert.equal(nameSeq.english, 'My name is Alex.');

  // FSL phrase mapping: KUMUSTA + IKAW -> "How are you?"
  const fslHow = translateSignSequence(
    'fsl',
    [
      { id: 'hello', gloss: 'KUMUSTA', english: 'Hello / How are you?', confidence: 0.9, kind: 'dynamic', source: 'model', at: 1 },
      { id: 'you', gloss: 'IKAW', english: 'You', confidence: 0.9, kind: 'static', source: 'model', at: 2 },
    ],
    'phrase',
  );
  assert.equal(fslHow.kind, 'phrase');
  assert.equal(fslHow.english, 'How are you?');
}

// 7. English-to-Sign translation tests (FSL grammar order, alphabet, unsupported)
{
  assert.equal(normalizeEnglish("What's your name?!"), 'what is your name');
  assert.equal(normalizeEnglish("Where's the bathroom?"), 'where is the bathroom');

  // FSL grammar: WH-word at end
  const fslBath = translateEnglishToSign('fsl', 'Where is the bathroom?');
  assert.equal(fslBath.status, 'matched');
  assert.deepEqual(
    fslBath.steps.map((s) => s.id),
    ['bathroom', 'where'],
  );

  // Every individual letter A-Z and number 0-10 is defined in FSL vocabulary
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const entry = findVocabById('fsl', ch);
    assert.ok(entry, `Missing FSL vocab entry for letter ${ch}`);
  }
  for (const n of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']) {
    const entry = findVocabById('fsl', n);
    assert.ok(entry, `Missing FSL vocab entry for number ${n}`);
  }

  // FSL "What is your name?" -> YOU + NAME + WHAT
  const fslNameQ = translateEnglishToSign('fsl', "What's your name?");
  assert.equal(fslNameQ.status, 'matched');
  assert.deepEqual(
    fslNameQ.steps.map((s) => s.id),
    ['you', 'name', 'what'],
  );

  // Dynamic "My name is Ana" -> MY + NAME + A + N + A
  const fslMyName = translateEnglishToSign('fsl', 'My name is Ana.');
  assert.equal(fslMyName.status, 'matched');
  assert.deepEqual(
    fslMyName.steps.map((s) => s.id),
    ['my', 'name', 'A', 'N', 'A'],
  );
  assert.equal(fslMyName.steps[2].isFingerspell, true);

  // FSL Thank you gloss & media override
  const fslThank = translateEnglishToSign('fsl', 'Thank you');
  assert.equal(fslThank.status, 'matched');
  assert.equal(fslThank.steps[0].gloss, 'SALAMAT');
  assert.equal(fslThank.steps[0].previewMediaUrl, null);
  assert.equal(fslThank.steps[0].referenceUrl, null);
  assert.equal(fslThank.steps[0].needsVideoDemo, true);

  // Admin-attached media overrides needsVideoDemo
  const fslWithMedia = translateEnglishToSign('fsl', 'Thank you', {
    'thank-you': 'https://youtu.be/dQw4w9WgXcQ',
  });
  assert.equal(fslWithMedia.steps[0].mediaUrl, 'https://youtu.be/dQw4w9WgXcQ');
  assert.equal(fslWithMedia.steps[0].needsVideoDemo, false);

  // All suggested Filipino examples + English equivalents resolve cleanly in FSL
  const requiredExamples = [
    'Kumusta',
    'Salamat',
    'Paki',
    'Kumusta ka?',
    'Ang pangalan ko ay Alex',
    'Kailangan ko ng tulong.',
    'Magandang umaga',
    'Ano ang pangalan mo?',
    'Ikinagagalak kitang makilala',
    'Hindi ko maintindihan',
    'Nag-aaral ako ng FSL',
    'Saan ang banyo?',
    'Hello',
    'Thank you',
    'Please',
    'How are you?',
    'My name is Alex',
    'I need help.',
    'Good morning.',
    'What is your name?',
    'Nice to meet you.',
    'I am learning sign language.',
    'Where is the bathroom?',
  ];
  for (const ex of requiredExamples) {
    const res = translateEnglishToSign('fsl', ex);
    assert.equal(res.status, 'matched', `Expected fsl match for "${ex}"`);
    assert.ok(res.steps.length > 0);
    assert.ok(res.matchedFilipinoTitle && res.matchedFilipinoTitle.length > 0);
  }
  const filName = translateEnglishToSign('fsl', 'Ang pangalan ko ay Ana.');
  assert.equal(filName.status, 'matched');
  assert.equal(filName.matchedFilipinoTitle, 'Ang pangalan ko ay Ana.');
  assert.deepEqual(
    filName.steps.map((s) => s.id),
    ['my', 'name', 'A', 'N', 'A'],
  );
  const filSpell = translateEnglishToSign('fsl', 'baybayin fsl');
  assert.equal(filSpell.status, 'matched');
  assert.deepEqual(
    filSpell.steps.map((s) => s.id),
    ['F', 'S', 'L'],
  );

  // Unsupported input returns explicit unsupported status (never invents word-by-word)
  const unsupported = translateEnglishToSign('fsl', 'Quantum mechanics is fascinating');
  assert.equal(unsupported.status, 'unsupported');
  assert.equal(unsupported.steps.length, 0);
  assert.ok(unsupported.suggestions.length > 0);
}

// 8. Bundled trained FSL models & demos verification (assets/models/fsl.json & assets/models/fsl-seq.json)
{
  const fslRaw = JSON.parse(readFileSync(join(process.cwd(), 'assets', 'models', 'fsl.json'), 'utf8'));
  assert.equal(fslRaw.language, 'fsl');
  const fslRec = createRecognizer(fslRaw);
  assert.equal(fslRec.source, 'model');
  for (const ch of 'ABCDEFGHIKLMNOPQRSTUVWXY') {
    assert.ok(fslRec.labels.has(ch), `FSL static alphabet model should include letter ${ch}`);
  }
  assert.ok(!fslRec.labels.has('J') && !fslRec.labels.has('Z'), 'Dynamic letters J/Z stay out of static alphabet');
  // Non-letter starter labels ('i-love-you', '1'..'9') must remain preserved when requested
  assert.ok(fslRec.labels.has('i-love-you'));
  assert.ok(fslRec.labels.has('5'));

  const fslSeqRaw = JSON.parse(readFileSync(join(process.cwd(), 'assets', 'models', 'fsl-seq.json'), 'utf8'));
  const fslSeqRec = createSequenceRecognizer(fslSeqRaw);
  assert.equal(fslSeqRec.available, true);
  assert.equal(fslSeqRec.kind, 'gru');
  assert.ok(fslSeqRec.labels.has('_none'), 'FSL GRU model should include _none background class');
  const fslActiveLabels = Array.from(fslSeqRec.labels).filter((l) => !l.startsWith('_'));
  assert.ok(fslActiveLabels.length >= 15, `Expected >= 15 active FSL dynamic labels, got ${fslActiveLabels.length}`);
  for (const lbl of fslActiveLabels) {
    assert.ok(findVocabById('fsl', lbl), `FSL vocabulary must define label "${lbl}"`);
  }

  // FSL-105 single-sign greeting phrases decode cleanly in Phrase Mode
  const fslGm = translateSignSequence(
    'fsl',
    [{ id: 'good-morning', gloss: 'MAGANDANG UMAGA', filipino: 'Magandang umaga', english: 'Good morning', confidence: 0.92, kind: 'dynamic', source: 'model', at: 1 }],
    'phrase',
  );
  assert.equal(fslGm.kind, 'phrase');
  assert.equal(fslGm.filipino, 'Magandang umaga.');
  assert.equal(fslGm.english, 'Good morning.');

  // Every built-in recognizable FSL sign has a consistent 21-pt hand demo in assets/demos/sign-demos.json
  const demosBundle = JSON.parse(
    readFileSync(join(process.cwd(), 'assets', 'demos', 'sign-demos.json'), 'utf8'),
  ) as Record<string, Record<string, { frames: { a: number[][] }[] }>>;
  assert.equal('asl' in demosBundle, false, 'ASL demos must be removed from sign-demos.json');
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    assert.ok(demosBundle.fsl[ch]?.frames?.[0]?.a?.length === 21, `Missing FSL 21-pt demo for ${ch}`);
  }
  for (const n of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']) {
    assert.ok(demosBundle.fsl[n]?.frames?.[0]?.a?.length === 21, `Missing FSL 21-pt demo for ${n}`);
  }
  assert.ok(demosBundle.fsl['i-love-you']?.frames?.[0]?.a?.length === 21, 'Missing FSL 21-pt demo for i-love-you');
  for (const lbl of fslActiveLabels) {
    assert.ok(demosBundle.fsl[lbl]?.frames?.[0]?.a?.length === 21, `Missing FSL 21-pt demo for ${lbl}`);
  }
}

// 9. Admin-trained custom signs: static/dynamic matching, DTW speed tolerance, outlier checks, live sync
{
  assert.equal(slugifySign('Good Evening!'), 'good-evening');
  assert.equal(slugifySign('k', 'alphabet'), 'K');
  assert.equal(slugifySign('7', 'numbers'), '7');

  // Helper to build synthetic 21-pt hand landmarks (open palm vs fist vs index point)
  const makePose = (kind: 'open' | 'fist' | 'point', wx = 0.5, wy = 0.5, scale = 0.14): Landmark[] => {
    const pts: Landmark[] = [];
    for (let i = 0; i < 21; i++) {
      if (i === 0) {
        pts.push({ x: wx, y: wy, z: 0 });
        continue;
      }
      const finger = Math.floor((i - 1) / 4); // 0..4
      const joint = ((i - 1) % 4) + 1; // 1..4
      const extended =
        kind === 'open' || (kind === 'point' && finger === 1);
      const spreadX = (finger - 2) * 0.22 * scale;
      const reachY = extended ? -joint * 0.26 * scale : -Math.min(joint, 1.5) * 0.14 * scale;
      const curlZ = extended ? 0 : -0.05 * joint * scale;
      pts.push({ x: wx + spreadX, y: wy + reachY, z: curlZ });
    }
    return pts;
  };

  const openFeat1 = landmarksV1(makePose('open', 0.5, 0.5, 0.14), 'Right');
  const openFeat2 = landmarksV1(makePose('open', 0.52, 0.48, 0.16), 'Right');
  const openFeat3 = landmarksV1(makePose('open', 0.49, 0.51, 0.13), 'Right');
  const fistFeat = landmarksV1(makePose('fist', 0.5, 0.5, 0.14), 'Right');
  const pointFeat = landmarksV1(makePose('point', 0.5, 0.5, 0.14), 'Right');

  assert.equal(openFeat1.length, CUSTOM_STATIC_DIM);

  // Static consistency check detects an outlier cleanly
  const cleanStaticRep = evaluateSampleConsistency('static', [openFeat1, openFeat2, openFeat3]);
  assert.ok(cleanStaticRep.score > 0.95, `Expected high static consistency, got ${cleanStaticRep.score}`);
  assert.equal(cleanStaticRep.outlierIndices.length, 0);
  assert.equal(cleanStaticRep.tier, 'excellent');

  const dirtyStaticRep = evaluateSampleConsistency('static', [openFeat1, openFeat2, openFeat3, fistFeat]);
  assert.ok(dirtyStaticRep.outlierIndices.includes(3), 'Fist take among open-palm takes must be flagged as outlier');
  assert.notEqual(dirtyStaticRep.medoidIndex, 3);

  // Static custom sign matching (matches open-palm custom sign, rejects unrelated fist)
  const customStaticSign: CustomSign = {
    id: 'cs-1',
    language: 'fsl',
    slug: 'high-five',
    gloss: 'HIGH-FIVE',
    english: 'High five',
    category: 'greetings',
    motion: 'static',
    hands: 1,
    instructions: 'Hold open palm facing forward.',
    preview_url: null,
    demo: null,
    prototypes: [openFeat1, openFeat2, openFeat3],
    sample_count: 3,
    consistency_score: cleanStaticRep.score,
    is_published: true,
  };
  const customStaticOther: CustomSign = {
    ...customStaticSign,
    id: 'cs-2',
    slug: 'pointer-sign',
    gloss: 'POINTER',
    english: 'Pointer',
    prototypes: [pointFeat],
    sample_count: 1,
  };

  const staticHit = matchCustomStatic(openFeat2, [customStaticSign, customStaticOther]);
  assert.equal(staticHit.label, 'high-five');
  assert.ok(staticHit.confidence >= 0.95);
  const staticMiss = matchCustomStatic(fistFeat, [customStaticSign, customStaticOther]);
  assert.equal(staticMiss.label, null);

  // Build dynamic trajectories: swipe right (normal & slightly slower), swipe left (opposite), 2-hand swipe right
  const makeSwipe = (
    dirX: number,
    numFrames: number,
    durationMs: number,
    twoHands = false,
  ) => {
    const frames: number[][] = [];
    for (let i = 0; i < numFrames; i++) {
      const p = i / (numFrames - 1);
      const ease = p * p * (3 - 2 * p);
      const wx = 0.5 + dirX * 0.25 * (ease - 0.5);
      const obs: HandObservation[] = [{ landmarks: makePose('open', wx, 0.5, 0.13), handedness: 'Right' }];
      if (twoHands) {
        obs.push({ landmarks: makePose('fist', 0.35, 0.62, 0.13), handedness: 'Left' });
      }
      const fv = frameVectorV1(obs);
      if (fv) frames.push(fv);
    }
    return { frames, durationMs };
  };

  const swipeRight1 = makeSwipe(1, 14, 900);
  const swipeRight2 = makeSwipe(1, 18, 1250);
  const swipeRight3 = makeSwipe(1, 12, 850);
  const swipeLeft = makeSwipe(-1, 14, 950);
  const swipeRight2H = makeSwipe(1, 14, 950, true);

  const protoR1 = sequenceV1(swipeRight1.frames, swipeRight1.durationMs, CUSTOM_SEQ_FRAMES)!;
  const protoR2 = sequenceV1(swipeRight2.frames, swipeRight2.durationMs, CUSTOM_SEQ_FRAMES)!;
  const protoR3 = sequenceV1(swipeRight3.frames, swipeRight3.durationMs, CUSTOM_SEQ_FRAMES)!;
  const protoL = sequenceV1(swipeLeft.frames, swipeLeft.durationMs, CUSTOM_SEQ_FRAMES)!;
  assert.equal(protoR1.length, CUSTOM_SEQ_DIM);

  // Dynamic consistency check: clean takes pass, opposite-direction outlier is flagged
  const dynClean = evaluateSampleConsistency('dynamic', [protoR1, protoR2, protoR3]);
  assert.ok(dynClean.score >= 0.85, `Expected high dynamic consistency, got ${dynClean.score}`);
  assert.equal(dynClean.outlierIndices.length, 0);

  const dynDirty = evaluateSampleConsistency('dynamic', [protoR1, protoR2, protoR3, protoL]);
  assert.ok(dynDirty.outlierIndices.includes(3), 'Opposite-direction take must be flagged as outlier');

  const demo = buildCustomSignDemo({
    motion: 'dynamic',
    hands: 1,
    durationMs: 900,
    rawFrames: [
      { a: makePose('open', 0.35, 0.5).map((p) => [p.x, p.y] as [number, number]) },
      { a: makePose('open', 0.65, 0.5).map((p) => [p.x, p.y] as [number, number]) },
    ],
    source: 'Admin Webcam Trainer',
  });
  assert.ok(demo && demo.frames.length === 2);
  for (const [x, y] of demo.frames[0].a) {
    assert.ok(x >= 0.1 && x <= 0.9 && y >= 0.1 && y <= 0.9, 'Normalized demo coordinates stay inside [0.1..0.9]');
  }

  const customDynSign: CustomSign = {
    id: 'cs-3',
    language: 'fsl',
    slug: 'kape',
    gloss: 'KAPE',
    english: 'Coffee',
    category: 'needs',
    motion: 'dynamic',
    hands: 1,
    instructions: 'Custom FSL sign for coffee.',
    preview_url: 'https://youtu.be/dQw4w9WgXcQ',
    demo,
    prototypes: [protoR1, protoR2, protoR3],
    sample_count: 3,
    consistency_score: dynClean.score,
    is_published: true,
  };

  // Tempo-shifted swipe right matches cleanly via Sakoe-Chiba DTW
  const dynHit = matchCustomDynamic(makeSwipe(1, 20, 1400), [customDynSign]);
  assert.equal(dynHit.label, 'kape');
  assert.ok(dynHit.confidence >= 0.82);

  // Opposite-direction swipe left must NOT falsely match swipe right
  const dynOpp = matchCustomDynamic(swipeLeft, [customDynSign]);
  assert.equal(dynOpp.label, null, 'Opposite-direction swipe must not match');

  // 2-hand gesture must NOT falsely match a 1-hand custom sign
  const dynWrongHands = matchCustomDynamic(swipeRight2H, [customDynSign]);
  assert.equal(dynWrongHands.label, null, '2-hand gesture must not match 1-hand custom sign');

  // Live registry integration: FSL custom signs resolve in FSL EN->Sign & Sign->EN
  setActiveCustomSigns([customStaticSign, customDynSign]);
  try {
    const fslCoffee = translateEnglishToSign('fsl', 'Coffee');
    assert.equal(fslCoffee.status, 'matched');
    assert.equal(fslCoffee.steps[0].id, 'kape');
    assert.equal(fslCoffee.steps[0].previewMediaUrl, 'https://youtu.be/dQw4w9WgXcQ');

    const fslHighFive = translateEnglishToSign('fsl', 'High five');
    assert.equal(fslHighFive.status, 'matched');
    assert.equal(fslHighFive.steps[0].id, 'high-five');

    const fslSession = new SignTranslationSession('fsl', { mode: 'word' });
    const fslRec = fslSession.pushEvent({
      kind: 'dynamic',
      label: 'kape',
      confidence: 0.91,
      source: 'model',
      handCount: 1,
      at: 5000,
    });
    assert.equal(fslRec.committed?.id, 'kape');
    assert.equal(fslRec.translation.english, 'Coffee');
  } finally {
    setActiveCustomSigns([]);
  }
}

// 9. Pre-built sign enable/disable toggles & label/media overrides
{
  try {
    setActiveBuiltInSignSettings([
      {
        language: 'fsl',
        sign_id: 'hello',
        is_enabled: false,
        filipino_override: null,
        english_override: null,
        gloss_override: null,
        instructions_override: null,
        media_url_override: null,
      },
      {
        language: 'fsl',
        sign_id: 'A',
        is_enabled: false,
        filipino_override: null,
        english_override: null,
        gloss_override: null,
        instructions_override: null,
        media_url_override: null,
      },
    ]);

    assert.equal(findVocabById('fsl', 'hello'), null);
    assert.ok(findVocabById('fsl', 'hello', { includeDisabled: true }) !== null);
    assert.equal(findVocabById('fsl', 'A'), null);

    const vocabIds = new Set(getAllVocabulary('fsl').map((v) => v.id));
    assert.equal(vocabIds.has('hello'), false);
    assert.equal(vocabIds.has('A'), false);

    assert.equal(translateEnglishToSign('fsl', 'Kumusta').status, 'unsupported');
    assert.equal(getSuggestedPhrases('fsl').includes('Kumusta'), false);

    const sess = new SignTranslationSession('fsl', { mode: 'word' });
    assert.equal(sess.appendManual('hello').committed, null);

    setActiveBuiltInSignSettings([
      {
        language: 'fsl',
        sign_id: 'hello',
        is_enabled: true,
        filipino_override: 'Kamusta po',
        english_override: 'Polite hello',
        gloss_override: 'KUMUSTA-PO',
        instructions_override: 'Custom tip',
        media_url_override: 'https://youtu.be/dQw4w9WgXcQ',
      },
    ]);

    const overridden = findVocabById('fsl', 'hello');
    assert.ok(overridden !== null);
    assert.equal(overridden.filipino, 'Kamusta po');
    assert.equal(overridden.english, 'Polite hello');
    assert.equal(overridden.gloss, 'KUMUSTA-PO');
    assert.equal(overridden.instructions, 'Custom tip');
    assert.equal(overridden.previewMediaUrl, 'https://youtu.be/dQw4w9WgXcQ');

    const tr = translateEnglishToSign('fsl', 'Kamusta po');
    assert.equal(tr.status, 'matched');
    assert.equal(tr.steps[0]?.id, 'hello');
  } finally {
    setActiveBuiltInSignSettings([]);
  }
}

// 10. Granular Admin Studio permissions & App Manager rules
{
  const appManager = { is_app_manager: true, is_admin: false, permissions: {} };
  assert.deepEqual(resolvePermissions(appManager), {
    manage_resources: true,
    manage_categories: true,
    manage_lessons: true,
    manage_builtin_signs: true,
    manage_custom_signs: true,
  });
  assert.equal(getRoleLabel(appManager), 'App Manager');
  assert.equal(hasAnyAdminAccess(appManager), true);
  assert.equal(getAllowedAdminTabs(appManager).includes('accounts'), true);

  const legacyAdmin = { is_admin: true, is_app_manager: false, permissions: {} };
  assert.deepEqual(resolvePermissions(legacyAdmin), {
    manage_resources: true,
    manage_categories: true,
    manage_lessons: true,
    manage_builtin_signs: true,
    manage_custom_signs: true,
  });
  assert.equal(getRoleLabel(legacyAdmin), 'Admin');
  assert.equal(getAllowedAdminTabs(legacyAdmin).includes('accounts'), false);

  const customStaff = {
    is_admin: false,
    is_app_manager: false,
    permissions: { manage_resources: true, manage_lessons: true },
  };
  assert.deepEqual(resolvePermissions(customStaff), {
    manage_resources: true,
    manage_categories: false,
    manage_lessons: true,
    manage_builtin_signs: false,
    manage_custom_signs: false,
  });
  assert.equal(getRoleLabel(customStaff), 'Staff');
  assert.equal(hasAnyAdminAccess(customStaff), true);
  assert.deepEqual(getAllowedAdminTabs(customStaff), ['resources', 'lessons']);

  const restrictedAdmin = {
    is_admin: true,
    is_app_manager: false,
    permissions: { manage_custom_signs: false },
  };
  assert.deepEqual(resolvePermissions(restrictedAdmin), {
    manage_resources: true,
    manage_categories: true,
    manage_lessons: true,
    manage_builtin_signs: true,
    manage_custom_signs: false,
  });
  assert.equal(getAllowedAdminTabs(restrictedAdmin).includes('signs'), false);

  const learner = { is_admin: false, is_app_manager: false, permissions: {} };
  assert.equal(getRoleLabel(learner), 'Learner');
  assert.equal(hasAnyAdminAccess(learner), false);
  assert.deepEqual(getAllowedAdminTabs(learner), []);
}

// 11. Primary recognition modes (Mixed / Static / Dynamic) & translator integration
{
  assert.deepEqual(PRIMARY_MODES, ['mixed', 'static', 'dynamic']);
  assert.equal(MODE_CONFIGS.mixed.allowStatic, true);
  assert.equal(MODE_CONFIGS.mixed.allowDynamic, true);
  assert.equal(MODE_CONFIGS.static.allowDynamic, false);
  assert.equal(MODE_CONFIGS.dynamic.allowStatic, false);

  const sampleLabels = ['_none', 'A', '5', 'i-love-you', 'hello'];
  assert.deepEqual(filterStaticLabelsForMode('dynamic', sampleLabels), []);
  assert.deepEqual(filterStaticLabelsForMode('static', sampleLabels), ['A', '5', 'i-love-you', 'hello']);
  assert.deepEqual(filterStaticLabelsForMode('mixed', sampleLabels), ['A', '5', 'i-love-you', 'hello']);
  assert.equal(isDynamicLabelAllowedInMode('static', 'hello'), false);
  assert.equal(isDynamicLabelAllowedInMode('mixed', 'hello'), true);
  assert.equal(isDynamicLabelAllowedInMode('dynamic', 'hello'), true);
  assert.equal(isDynamicLabelAllowedInMode('dynamic', '_none'), false);

  const mixedSess = new SignTranslationSession('fsl', { mode: 'mixed' });
  assert.equal(
    mixedSess.pushEvent({ kind: 'static', label: 'A', confidence: 0.9, source: 'model', handCount: 1, at: 100 }).translation.kind,
    'fingerspell',
  );
  mixedSess.clear();
  const phraseStep = mixedSess.pushEvent({
    kind: 'dynamic',
    label: 'yes',
    confidence: 0.92,
    source: 'model',
    handCount: 1,
    at: 2000,
  });
  assert.equal(phraseStep.committed?.id, 'yes');

  const dynSess = new SignTranslationSession('fsl', { mode: 'dynamic' });
  assert.equal(
    dynSess.pushEvent({ kind: 'static', label: 'L', confidence: 0.95, source: 'model', handCount: 1, at: 100 }).committed,
    null,
  );
  const statSess = new SignTranslationSession('fsl', { mode: 'static' });
  assert.equal(
    statSess.pushEvent({ kind: 'dynamic', label: 'hello', confidence: 0.95, source: 'model', handCount: 1, at: 100 }).committed,
    null,
  );
}

// 12. Hand-overlay preview geometry across all bundled FSL demos
{
  const zeroCap = taperedCapsuleSvgPath({ x: 50, y: 50 }, { x: 50, y: 50 }, 8, 8);
  assert.ok(zeroCap.startsWith('M ') && zeroCap.endsWith(' Z') && !zeroCap.includes('NaN'));
  const nestedCap = taperedCapsuleSvgPath({ x: 40, y: 40 }, { x: 41, y: 41 }, 12, 6);
  assert.ok(!nestedCap.includes('NaN') && !nestedCap.includes('Infinity'));

  const demoBundle = JSON.parse(readFileSync(join(process.cwd(), 'assets', 'demos', 'sign-demos.json'), 'utf8'));
  const entries = Object.entries(demoBundle.fsl) as [string, { kind: 'static' | 'dynamic'; hands: 1 | 2; frames: { a: [number, number][]; b?: [number, number][] }[] }][];
  assert.ok(entries.length >= 57, `expected >= 57 bundled FSL demos, got ${entries.length}`);

  for (const [label, demo] of entries) {
    const scaleA = computeHandScale(demo.frames, 'a');
    assert.ok(Number.isFinite(scaleA) && scaleA >= 0.085 && scaleA <= 0.62, `bad scaleA for ${label}: ${scaleA}`);
    const scaleB = computeHandScale(demo.frames, 'b');
    assert.ok(Number.isFinite(scaleB) && scaleB >= 0.085 && scaleB <= 0.62, `bad scaleB for ${label}: ${scaleB}`);

    for (let fi = 0; fi < demo.frames.length; fi++) {
      const frame = demo.frames[fi];
      const geomA = computeHandGeometry(frame.a, 210, scaleA);
      assert.equal(geomA.fingers.length, 5);
      assert.deepEqual(
        geomA.fingers.map((f) => f.name),
        ['pinky', 'ring', 'middle', 'index', 'thumb'],
      );
      assert.ok(!geomA.palmSvgPath.includes('NaN') && !geomA.palmSvgPath.includes('undefined'), `invalid palm path for ${label}#${fi}`);
      assert.ok(!geomA.cuff.svgPolygon.includes('NaN'), `invalid cuff for ${label}#${fi}`);
      for (const f of geomA.fingers) {
        assert.equal(f.segments.length, 3);
        for (const seg of f.segments) {
          assert.ok(Number.isFinite(seg.avgDiameter) && !seg.svgPath.includes('NaN') && !seg.svgPath.includes('Infinity'), `invalid segment in ${label}#${fi}:${f.name}`);
        }
      }
      if (frame.b) {
        const geomB = computeHandGeometry(frame.b, 210, scaleB);
        assert.ok(!geomB.palmSvgPath.includes('NaN') && !geomB.palmSvgPath.includes('Infinity'), `invalid handB palm for ${label}#${fi}`);
      }
    }

    if (demo.kind === 'dynamic' && demo.frames.length > 1) {
      const trail = computeMotionTrail(demo.frames, 210);
      assert.ok(trail !== null, `missing trail for dynamic demo ${label}`);
      assert.ok(trail.pathA.startsWith('M ') && !trail.pathA.includes('NaN'), `invalid trailA for ${label}`);
      assert.ok(Number.isFinite(trail.endAngleA), `invalid endAngleA for ${label}`);
    }
  }
}

// 13. Personal account validation & formatting helpers
{
  assert.deepEqual(validateDisplayName('  Alex Cruz  '), { ok: true, value: 'Alex Cruz' });
  assert.equal(validateDisplayName('   ').ok, false);
  assert.equal(validateDisplayName('A'.repeat(61)).ok, false);

  assert.deepEqual(validateEmailChange('user@example.com', '  NEW@Example.com '), {
    ok: true,
    value: 'new@example.com',
  });
  assert.equal(validateEmailChange('user@example.com', 'USER@example.com').ok, false);
  assert.equal(validateEmailChange('user@example.com', 'not-an-email').ok, false);

  assert.equal(
    validatePasswordChange({
      currentPassword: '',
      newPassword: 'Password1!',
      confirmPassword: 'Password1!',
    }).ok,
    false,
  );
  assert.equal(
    validatePasswordChange({
      currentPassword: 'oldPassword',
      newPassword: '123',
      confirmPassword: '123',
    }).ok,
    false,
  );
  assert.equal(
    validatePasswordChange({
      currentPassword: 'samePassword',
      newPassword: 'samePassword',
      confirmPassword: 'samePassword',
    }).ok,
    false,
  );
  assert.equal(
    validatePasswordChange({
      currentPassword: 'oldPassword',
      newPassword: 'NewPassword1!',
      confirmPassword: 'MismatchPassword1!',
    }).ok,
    false,
  );
  assert.deepEqual(
    validatePasswordChange({
      currentPassword: 'oldPassword',
      newPassword: 'NewPassword1!',
      confirmPassword: 'NewPassword1!',
    }),
    { ok: true },
  );

  assert.equal(evaluatePasswordStrength('abc').score, 0);
  assert.equal(evaluatePasswordStrength('abcdef').score, 1);
  assert.ok(evaluatePasswordStrength('Str0ng!Passphrase').score >= 4);

  assert.equal(formatAccountDate('2026-04-09T12:00:00Z'), 'Apr 9, 2026');
  assert.equal(formatAccountDate('invalid'), '—');
  assert.equal(formatAccountDate(null), '—');

  assert.equal(isReauthRequiredError(new Error('Password update requires reauthentication')), true);
  assert.equal(isReauthRequiredError(new Error('Invalid nonce')), true);
  assert.equal(isReauthRequiredError(new Error('Network timeout')), false);

  assert.equal(isInvalidCredentialsError(new Error('Invalid login credentials')), true);
  assert.equal(isInvalidCredentialsError(new Error('Email rate limit exceeded')), false);
}

console.log('All core TypeScript tests passed!');
