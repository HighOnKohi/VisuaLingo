/**
 * Conservative starter dynamic-sign classifier for ASL only.
 *
 * Used ONLY when no trained `assets/models/asl-seq.json` (`visualingo-seq-v1`) model is
 * installed yet. NEVER applied to FSL — ASL and FSL are separate sign languages.
 *
 * Operates on raw `frameVectorV1` frames from a completed `MotionSegmenter` segment and
 * recognizes 7 mutually exclusive, high-contrast ASL motion signatures:
 *   - hello     : 1-hand open palm, horizontal wave/outward motion
 *   - thank-you : 1-hand open palm, single smooth forward/downward arc from chin
 *   - yes       : 1-hand closed fist, vertical nodding oscillation
 *   - please    : 1-hand open palm, circular motion
 *   - sorry     : 1-hand closed fist, circular motion
 *   - help      : 2 hands (1 fist + 1 open palm), lifting upward together
 *   - more      : 2 hands oscillating horizontally together/apart
 *
 * Strict thresholds ensure casual movement returns `null` rather than guessing.
 */
import { FRAME_DIM, SHAPE_DIM, type Segment, type SeqPrediction } from './sequence';

export const ASL_STARTER_DYNAMIC_LABELS = [
  'hello',
  'thank-you',
  'yes',
  'please',
  'sorry',
  'help',
  'more',
] as const;

const A_POS = SHAPE_DIM; // 30
const B_PRESENT = SHAPE_DIM + 3; // 33
const B_SHAPE = SHAPE_DIM + 4; // 34
const B_POS = B_SHAPE + SHAPE_DIM; // 64

// Indices within the 10-point SEQ_POINTS shape block:
// [0]=lm2(thumbMCP), [1]=lm4(thumbTip), [2]=lm5(indexMCP), [3]=lm8(indexTip),
// [4]=lm9(midMCP), [5]=lm12(midTip), [6]=lm13(ringMCP), [7]=lm16(ringTip),
// [8]=lm17(pinkyMCP), [9]=lm20(pinkyTip)
function pointDist(f: number[], base: number, idx: number): number {
  const o = base + idx * 3;
  return Math.hypot(f[o], f[o + 1], f[o + 2]);
}

type HandForm = 'open' | 'fist' | 'other';

function classifyHandForm(f: number[], shapeOffset: number): HandForm {
  const pairs: [number, number][] = [
    [3, 2], // index tip vs MCP
    [5, 4], // middle tip vs MCP
    [7, 6], // ring tip vs MCP
    [9, 8], // pinky tip vs MCP
  ];
  let extCount = 0;
  let curlCount = 0;
  for (const [tip, mcp] of pairs) {
    const td = pointDist(f, shapeOffset, tip);
    const md = pointDist(f, shapeOffset, mcp) || 1e-6;
    if (td > md * 1.42) extCount++;
    if (td < md * 1.28) curlCount++;
  }
  if (extCount === 4) return 'open';
  if (curlCount === 4) return 'fist';
  return 'other';
}

function countReversals(values: number[], minDelta: number): number {
  if (values.length < 3) return 0;
  let reversals = 0;
  let dir = 0;
  let anchor = values[0];
  for (let i = 1; i < values.length; i++) {
    const diff = values[i] - anchor;
    if (Math.abs(diff) < minDelta) continue;
    const nextDir = diff > 0 ? 1 : -1;
    if (dir !== 0 && nextDir !== dir) reversals++;
    dir = nextDir;
    anchor = values[i];
  }
  return reversals;
}

function angularWinding(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 5) return 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += xs[i];
    cy += ys[i];
  }
  cx /= n;
  cy /= n;
  let total = 0;
  let prev = Math.atan2(ys[0] - cy, xs[0] - cx);
  for (let i = 1; i < n; i++) {
    const cur = Math.atan2(ys[i] - cy, xs[i] - cx);
    let delta = cur - prev;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    total += delta;
    prev = cur;
  }
  return Math.abs(total);
}

/**
 * Evaluate a completed motion segment against conservative ASL starter dynamic rules.
 * Returns `{ label: null, ... }` whenever criteria are not clearly met.
 */
export function classifyStarterDynamicAsl(segment: Segment): SeqPrediction {
  const frames = segment.frames.filter((f) => f.length === FRAME_DIM);
  const n = frames.length;
  if (n < 5 || segment.durationMs < 280) {
    return { label: null, confidence: 0, best: null, margin: 0 };
  }

  let meanScale = 0;
  let twoHandFrames = 0;
  let openA = 0;
  let fistA = 0;
  let openB = 0;
  let fistB = 0;

  for (const f of frames) {
    meanScale += f[A_POS + 2];
    const formA = classifyHandForm(f, 0);
    if (formA === 'open') openA++;
    else if (formA === 'fist') fistA++;

    if (f[B_PRESENT] > 0.5) {
      twoHandFrames++;
      const formB = classifyHandForm(f, B_SHAPE);
      if (formB === 'open') openB++;
      else if (formB === 'fist') fistB++;
    }
  }
  meanScale /= n;
  if (!(meanScale > 1e-4)) {
    return { label: null, confidence: 0, best: null, margin: 0 };
  }

  const twoHandRatio = twoHandFrames / n;

  // --- Two-handed ASL starter signs ---
  if (twoHandRatio >= 0.65) {
    const both = frames.filter((f) => f[B_PRESENT] > 0.5);
    const m = both.length;
    if (m >= 5) {
      const aOpenRatio = openA / n;
      const aFistRatio = fistA / n;
      const bOpenRatio = openB / m;
      const bFistRatio = fistB / m;

      const dyA = (both[m - 1][A_POS + 1] - both[0][A_POS + 1]) / meanScale;
      const dyB = (both[m - 1][B_POS + 1] - both[0][B_POS + 1]) / meanScale;
      const dxA = (both[m - 1][A_POS] - both[0][A_POS]) / meanScale;
      const dxB = (both[m - 1][B_POS] - both[0][B_POS]) / meanScale;

      // HELP: one fist + one open palm lifting upward together (negative dy in image coords)
      const hasFistAndPalm =
        (aFistRatio >= 0.55 && bOpenRatio >= 0.55) ||
        (aOpenRatio >= 0.55 && bFistRatio >= 0.55);
      if (
        hasFistAndPalm &&
        dyA <= -0.45 &&
        dyB <= -0.45 &&
        Math.abs(dyA) > Math.abs(dxA) * 1.2 &&
        Math.abs(dyB) > Math.abs(dxB) * 1.2
      ) {
        return { label: 'help', confidence: 0.78, best: 'help', margin: 0.3 };
      }

      // MORE: two hands tapping together and apart horizontally
      const seps = both.map(
        (f) => Math.hypot(f[A_POS] - f[B_POS], f[A_POS + 1] - f[B_POS + 1]) / meanScale,
      );
      const sepMin = Math.min(...seps);
      const sepMax = Math.max(...seps);
      const sepRange = sepMax - sepMin;
      const sepReversals = countReversals(seps, 0.14);
      if (sepRange >= 0.4 && sepMin <= 1.35 && sepReversals >= 2) {
        return { label: 'more', confidence: 0.76, best: 'more', margin: 0.28 };
      }
    }
    return { label: null, confidence: 0, best: null, margin: 0 };
  }

  // --- One-handed ASL starter signs ---
  if (twoHandRatio > 0.25) {
    return { label: null, confidence: 0, best: null, margin: 0 };
  }

  const xs = frames.map((f) => f[A_POS] / meanScale);
  const ys = frames.map((f) => f[A_POS + 1] / meanScale);
  const scales = frames.map((f) => f[A_POS + 2] / meanScale);
  const xRange = Math.max(...xs) - Math.min(...xs);
  const yRange = Math.max(...ys) - Math.min(...ys);
  const dyNet = ys[n - 1] - ys[0];
  const scaleGain = Math.max(...scales.slice(Math.floor(n * 0.3))) - scales[0];
  const winding = angularWinding(xs, ys);
  const yReversals = countReversals(ys, 0.16);
  const xReversals = countReversals(xs, 0.18);

  const isOpen = openA / n >= 0.65;
  const isFist = fistA / n >= 0.65;

  const isCircular =
    xRange >= 0.45 &&
    yRange >= 0.45 &&
    xRange / (yRange || 1e-6) >= 0.45 &&
    xRange / (yRange || 1e-6) <= 2.2 &&
    winding >= 3.8;

  if (isOpen && isCircular) {
    return { label: 'please', confidence: 0.77, best: 'please', margin: 0.28 };
  }
  if (isFist && isCircular) {
    return { label: 'sorry', confidence: 0.77, best: 'sorry', margin: 0.28 };
  }
  if (isFist && yRange >= 0.45 && yRange > xRange * 1.5 && yReversals >= 2) {
    return { label: 'yes', confidence: 0.78, best: 'yes', margin: 0.3 };
  }
  if (isOpen && xRange >= 0.75 && xRange > yRange * 1.45 && winding < 3.0) {
    return { label: 'hello', confidence: 0.76, best: 'hello', margin: 0.26 };
  }
  // THANK-YOU: flat open hand moving smoothly downward and/or forward toward camera (scale grows)
  const isForwardDownArc =
    (dyNet >= 0.38 && dyNet > xRange * 1.15) ||
    (scaleGain >= 0.22 && dyNet >= 0.1 && xRange < 0.85);
  if (isOpen && !isCircular && isForwardDownArc && yReversals <= 1 && xReversals <= 1) {
    return { label: 'thank-you', confidence: 0.76, best: 'thank-you', margin: 0.26 };
  }

  return { label: null, confidence: 0, best: null, margin: 0 };
}
