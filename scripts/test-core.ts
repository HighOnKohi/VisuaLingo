/**
 * Node unit tests for core TypeScript logic:
 *  - landmarksV1 + mlpForward (including exact parity against Python ml/visualingo_ml)
 *  - seq_v1 dynamic features, MotionSegmenter, visualingo-seq-v1, starter dynamic ASL classifier
 *    (including exact Python <-> TS parity)
 *  - streak calendar math
 *  - embed URL resolution & safety
 *
 * Run: npm run test:core
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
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

import type { Landmark, MlpModel } from '../src/recognition/recognizer.ts';
import type { HandObservation, SeqModel } from '../src/recognition/sequence.ts';

const { effectiveStreak, nextStreak } = await import('../src/lib/dates.ts');
const { detectResourceType, isSafeHttpUrl, resolveEmbed } = await import('../src/lib/embeds.ts');
const { classifyStarterDynamicAsl } = await import('../src/recognition/dynamic-starter.ts');
const { createRecognizer, landmarksV1, mlpForward } = await import('../src/recognition/recognizer.ts');
const {
  createSequenceRecognizer,
  FRAME_DIM,
  frameVectorV1,
  MotionSegmenter,
  orderHands,
  SEQ_DIM,
  SEQ_FORMAT,
  SEQ_FRAMES,
  sequenceV1,
} = await import('../src/recognition/sequence.ts');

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
assert.equal(detectResourceType('https://example.com/chart.png').type, 'image');
assert.equal(detectResourceType('https://example.com/guide.pdf').type, 'pdf');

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

// 4. Dynamic sequence features (seq_v1), MotionSegmenter, visualingo-seq-v1 & ASL starter dynamic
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

// MotionSegmenter emits a completed clip after move + rest
const seg = new MotionSegmenter();
let foundSeg = null;
for (let k = 0; k < 29; k++) {
  const wx = k < 5 ? 0.5 : k < 17 ? 0.5 + (k - 4) * 0.015 : 0.5 + 12 * 0.015;
  const fv = frameVectorV1([{ landmarks: synthHand(wx, 0.5, 0.1, true), handedness: 'Right' }])!;
  const res = seg.push(k * 33, fv);
  if (res) foundSeg = res;
}
assert.ok(foundSeg !== null, 'MotionSegmenter should emit one segment');

// Sequence recognizer honors background '_' classes and confidence/margin thresholds
const toySeqModel: SeqModel = {
  format: SEQ_FORMAT,
  language: 'asl',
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

// Starter dynamic ASL classifier tests (all 6 signs + uncertain rejection)
const makeSeq = (gen: (u: number) => HandObservation[]) => ({
  frames: Array.from({ length: 18 }, (_, i) => frameVectorV1(gen(i / 17))!),
  durationMs: 900,
});

assert.equal(
  classifyStarterDynamicAsl(
    makeSeq((u) => [{ landmarks: synthHand(0.35 + 0.25 * Math.sin(u * Math.PI * 2), 0.5, 0.12, true), handedness: 'Right' }]),
  ).label,
  'hello',
);
assert.equal(
  classifyStarterDynamicAsl(
    makeSeq((u) => [{ landmarks: synthHand(0.5, 0.5 + 0.08 * Math.sin(u * Math.PI * 4), 0.12, false), handedness: 'Right' }]),
  ).label,
  'yes',
);
assert.equal(
  classifyStarterDynamicAsl(
    makeSeq((u) => [
      {
        landmarks: synthHand(0.5 + 0.09 * Math.cos(u * Math.PI * 2.2), 0.5 + 0.09 * Math.sin(u * Math.PI * 2.2), 0.12, true),
        handedness: 'Right',
      },
    ]),
  ).label,
  'please',
);
assert.equal(
  classifyStarterDynamicAsl(
    makeSeq((u) => [
      {
        landmarks: synthHand(0.5 + 0.09 * Math.cos(u * Math.PI * 2.2), 0.5 + 0.09 * Math.sin(u * Math.PI * 2.2), 0.12, false),
        handedness: 'Right',
      },
    ]),
  ).label,
  'sorry',
);
assert.equal(
  classifyStarterDynamicAsl(
    makeSeq((u) => [
      { landmarks: synthHand(0.5, 0.65 - 0.22 * u, 0.12, false), handedness: 'Right' },
      { landmarks: synthHand(0.52, 0.72 - 0.22 * u, 0.12, true), handedness: 'Left' },
    ]),
  ).label,
  'help',
);
assert.equal(
  classifyStarterDynamicAsl(
    makeSeq((u) => {
      const sep = 0.04 + 0.07 * Math.abs(Math.sin(u * Math.PI * 2));
      return [
        { landmarks: synthHand(0.5 - sep, 0.5, 0.12, false), handedness: 'Right' },
        { landmarks: synthHand(0.5 + sep, 0.5, 0.12, false), handedness: 'Left' },
      ];
    }),
  ).label,
  'more',
);
// Uncertain / jitter movement must return null (never invent a translation)
assert.equal(
  classifyStarterDynamicAsl(
    makeSeq((u) => [{ landmarks: synthHand(0.5 + 0.01 * u, 0.5 - 0.01 * u, 0.12, true), handedness: 'Right' }]),
  ).label,
  null,
);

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

  const pyOut = execFileSync(
    pyBin,
    [
      '-c',
      `
import json, sys, numpy as np
sys.path.insert(0, 'ml')
from visualingo_ml.features import landmarks_v1
from visualingo_ml.model_io import forward
from visualingo_ml.sequence import frame_vector_v1, sequence_v1
payload = json.loads(sys.stdin.read())
feats = landmarks_v1(payload['pts'], 'Right')
probs = forward(payload['model'], np.asarray([feats], dtype=np.float32))[0]
seq_frames = [frame_vector_v1([(np.asarray(h['pts']), h['hand']) for h in fr]) for fr in payload['seqFrames']]
seq_vec = sequence_v1(seq_frames, 750.0)
print(json.dumps({'feats': feats.tolist(), 'probs': probs.tolist(), 'seq': seq_vec.tolist()}))
`,
    ],
    {
      input: JSON.stringify({
        pts: rightHand.map((p) => [p.x, p.y, p.z]),
        model: toyModel,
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
  const parsed = JSON.parse(pyOut) as { feats: number[]; probs: number[]; seq: number[] };
  for (let i = 0; i < 63; i++) {
    assert.ok(Math.abs(fRight[i] - parsed.feats[i]) < 1e-5, `Python/TS feature mismatch at ${i}`);
  }
  for (let k = 0; k < 2; k++) {
    assert.ok(Math.abs(probs[k] - parsed.probs[k]) < 1e-5, `Python/TS MLP mismatch at ${k}`);
  }
  assert.equal(parsed.seq.length, SEQ_DIM);
  for (let i = 0; i < SEQ_DIM; i++) {
    assert.ok(Math.abs(twoHandSeqTs[i] - parsed.seq[i]) < 1e-5, `Python/TS seq_v1 mismatch at ${i}`);
  }
  console.log('Python <-> TypeScript landmarks_v1, seq_v1 & MLP parity verified!');
}

console.log('All core TypeScript tests passed!');
