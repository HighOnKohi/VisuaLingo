/**
 * Node unit tests for core TypeScript logic:
 *  - landmarksV1 + mlpForward (including exact parity against Python ml/visualingo_ml)
 *  - streak calendar math
 *  - embed URL resolution & safety
 *
 * Run: npm run test:core
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { effectiveStreak, nextStreak } from '../src/lib/dates.ts';
import { detectResourceType, isSafeHttpUrl, resolveEmbed } from '../src/lib/embeds.ts';
import { createRecognizer, landmarksV1, mlpForward, type Landmark, type MlpModel } from '../src/recognition/recognizer.ts';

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

// 4. Cross-language check against Python ml/visualingo_ml/features.py & model_io.py
const pyBin = join(process.cwd(), 'ml', '.venv', 'bin', 'python');
if (existsSync(pyBin)) {
  const pyOut = execFileSync(
    pyBin,
    [
      '-c',
      `
import json, sys, numpy as np
sys.path.insert(0, 'ml')
from visualingo_ml.features import landmarks_v1
from visualingo_ml.model_io import forward
payload = json.loads(sys.stdin.read())
feats = landmarks_v1(payload['pts'], 'Right')
probs = forward(payload['model'], np.asarray([feats], dtype=np.float32))[0]
print(json.dumps({'feats': feats.tolist(), 'probs': probs.tolist()}))
`,
    ],
    {
      input: JSON.stringify({
        pts: rightHand.map((p) => [p.x, p.y, p.z]),
        model: toyModel,
      }),
      encoding: 'utf8',
    },
  );
  const parsed = JSON.parse(pyOut) as { feats: number[]; probs: number[] };
  for (let i = 0; i < 63; i++) {
    assert.ok(Math.abs(fRight[i] - parsed.feats[i]) < 1e-5, `Python/TS feature mismatch at ${i}`);
  }
  for (let k = 0; k < 2; k++) {
    assert.ok(Math.abs(probs[k] - parsed.probs[k]) < 1e-5, `Python/TS MLP mismatch at ${k}`);
  }
  console.log('Python <-> TypeScript feature & MLP parity verified!');
}

console.log('All core TypeScript tests passed!');
