/**
 * Admin-trained custom sign matcher, multi-take consistency evaluator, and runtime registry.
 *
 * Privacy & Architecture:
 *  - ZERO video data is stored or transmitted. Every custom sign stores only compact
 *    anonymized MediaPipe feature vectors (`landmarks_v1` 63-float static or `seq_v1`
 *    12x67+1 = 805-float dynamic) plus a single 21-point medoid skeleton demo (~4 KB).
 *  - Few-shot prototype matching runs in pure TypeScript (< 0.5 ms per gesture) across
 *    Web, iOS, and Android, enabling instant zero-redeploy sign rollouts via Supabase.
 *  - Keep free of React/Expo imports so Node (`npm run test:core`) can import directly.
 */
import type {
  CustomSign,
  CustomSignCategory,
  SignDemoData,
  SignDemoFrame,
  SignLanguage,
} from '../lib/types';
import type { Prediction } from './recognizer';
import {
  FRAME_DIM,
  SEQ_POINTS,
  SHAPE_DIM,
  sequenceV1,
  type Segment,
  type SeqPrediction,
} from './sequence';

export const CUSTOM_STATIC_DIM = 63;
export const CUSTOM_SEQ_FRAMES = 12;
export const CUSTOM_SEQ_DIM = CUSTOM_SEQ_FRAMES * FRAME_DIM + 1; // 805
export const RECOMMENDED_TAKES = 5;
export const MIN_RECOMMENDED_TAKES = 3;

const A_POS = SHAPE_DIM; // 30
const B_PRESENT = SHAPE_DIM + 3; // 33
const B_SHAPE = B_PRESENT + 1; // 34
const B_POS = B_SHAPE + SHAPE_DIM; // 64
const DTW_BAND = 2;

// ---------------------------------------------------------------------------
// Active custom sign registry (synced from AppContext; also passable via props
// across Expo `'use dom'` WebView boundaries on native iOS/Android).
// ---------------------------------------------------------------------------
let activeCustomSigns: CustomSign[] = [];

export function setActiveCustomSigns(signs: CustomSign[]): void {
  activeCustomSigns = signs.filter(
    (s) =>
      Boolean(s && s.slug && (s.language === 'asl' || s.language === 'fsl')) &&
      Array.isArray(s.prototypes),
  );
}

export function getActiveCustomSigns(
  language?: SignLanguage,
  opts: { includeUnpublished?: boolean } = {},
): CustomSign[] {
  return activeCustomSigns.filter((s) => {
    if (language && s.language !== language) return false;
    if (!opts.includeUnpublished && !s.is_published) return false;
    return true;
  });
}

export function getCustomSignById(
  language: SignLanguage,
  id: string,
  opts: { includeUnpublished?: boolean } = {},
): CustomSign | null {
  const list = getActiveCustomSigns(language, opts);
  const exact = list.find((s) => s.slug === id);
  if (exact) return exact;
  const lower = id.toLowerCase();
  return list.find((s) => s.slug.toLowerCase() === lower) ?? null;
}

function normalizeLookupText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findCustomSignByQuery(
  language: SignLanguage,
  normalizedQuery: string,
): CustomSign | null {
  const q = normalizeLookupText(normalizedQuery);
  if (!q) return null;
  const list = getActiveCustomSigns(language);
  return (
    list.find(
      (s) =>
        normalizeLookupText(s.english) === q ||
        normalizeLookupText(s.gloss) === q ||
        normalizeLookupText(s.slug) === q,
    ) ?? null
  );
}

/** Deterministic lightweight signature for change detection (e.g. HandScannerDom configKey). */
export function customSignsSignature(signs?: CustomSign[] | null): string {
  if (!signs || signs.length === 0) return 'none';
  return signs
    .map(
      (s) =>
        `${s.language}:${s.slug}:${s.motion}:${s.prototypes?.length ?? 0}:${s.is_published ? 1 : 0}:${s.updated_at ?? ''}`,
    )
    .sort()
    .join('|');
}

// ---------------------------------------------------------------------------
// Slug, vector rounding, and 21-point anonymized demo helpers
// ---------------------------------------------------------------------------
export function slugifySign(raw: string, category?: CustomSignCategory): string {
  const trimmed = raw.trim();
  if (category === 'alphabet' && /^[a-zA-Z]$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (category === 'numbers' && /^(?:[0-9]|10)$/.test(trimmed)) {
    return trimmed;
  }
  return trimmed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function roundVector(vec: number[], decimals = 4): number[] {
  const factor = 10 ** decimals;
  return vec.map((v) => (Number.isFinite(v) ? Math.round(v * factor) / factor : 0));
}

export function medianVector(vectors: number[][]): number[] {
  if (vectors.length === 0) return [];
  const dim = vectors[0].length;
  const out = new Array<number>(dim);
  const col = new Array<number>(vectors.length);
  const mid = Math.floor(vectors.length / 2);
  for (let d = 0; d < dim; d++) {
    for (let i = 0; i < vectors.length; i++) col[i] = vectors[i][d] ?? 0;
    col.sort((a, b) => a - b);
    out[d] = vectors.length % 2 === 1 ? col[mid] : (col[mid - 1] + col[mid]) / 2;
  }
  return out;
}

export interface RawDemoFrame {
  /** Unmirrored primary hand 21 normalized [x, y] points. */
  a: [number, number][];
  /** Optional unmirrored secondary hand 21 normalized [x, y] points. */
  b?: [number, number][];
}

/**
 * Normalize captured 21-point skeleton frames into a compact aspect-preserving [0..1]
 * SignDemoData object for `SignDemoPlayer`. Never stores any pixel/image data.
 */
export function buildCustomSignDemo(opts: {
  motion: 'static' | 'dynamic';
  hands: 1 | 2;
  durationMs: number;
  rawFrames: RawDemoFrame[];
  source: string;
}): SignDemoData | null {
  const valid = opts.rawFrames.filter((f) => Array.isArray(f.a) && f.a.length === 21);
  if (valid.length === 0) return null;

  let sampled: RawDemoFrame[];
  if (opts.motion === 'static' || valid.length === 1) {
    sampled = [valid[Math.floor(valid.length / 2)]];
  } else {
    const target = Math.min(CUSTOM_SEQ_FRAMES, valid.length);
    sampled = [];
    for (let k = 0; k < target; k++) {
      const idx = Math.round((k * (valid.length - 1)) / Math.max(1, target - 1));
      sampled.push(valid[idx]);
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let sawSecondHand = false;

  for (const frame of sampled) {
    for (const [x, y] of frame.a) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (frame.b && frame.b.length === 21) {
      sawSecondHand = true;
      for (const [x, y] of frame.b) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const spanX = Math.max(maxX - minX, 1e-4);
  const spanY = Math.max(maxY - minY, 1e-4);
  const span = Math.max(spanX, spanY);
  const pad = 0.12;
  const usable = 1 - pad * 2;
  const offsetX = pad + ((span - spanX) / (2 * span)) * usable;
  const offsetY = pad + ((span - spanY) / (2 * span)) * usable;

  const normPts = (pts: [number, number][]): [number, number][] =>
    pts.map(([x, y]) => [
      Math.round((offsetX + ((x - minX) / span) * usable) * 1000) / 1000,
      Math.round((offsetY + ((y - minY) / span) * usable) * 1000) / 1000,
    ]);

  const frames: SignDemoFrame[] = sampled.map((f) => {
    const out: SignDemoFrame = { a: normPts(f.a) };
    if (f.b && f.b.length === 21) out.b = normPts(f.b);
    return out;
  });

  return {
    kind: opts.motion,
    hands: sawSecondHand ? 2 : opts.hands,
    durationMs: opts.motion === 'dynamic' ? Math.max(600, Math.round(opts.durationMs)) : 1000,
    frames,
    source: opts.source,
  };
}

// ---------------------------------------------------------------------------
// Similarity kernels (Static 63-d landmarks_v1 & Dynamic 12-frame seq_v1 DTW)
// ---------------------------------------------------------------------------
function cosineSlice(a: number[], offA: number, b: number[], offB: number, len: number): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    const va = a[offA + i];
    const vb = b[offB + i];
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  const denom = Math.sqrt(na * nb);
  if (!(denom > 1e-9)) return 0;
  return Math.max(-1, Math.min(1, dot / denom));
}

/** Similarity in [0..1] between two 63-float `landmarks_v1` vectors. */
export function staticSimilarity(a: number[], b: number[]): number {
  if (a.length !== CUSTOM_STATIC_DIM || b.length !== CUSTOM_STATIC_DIM) return 0;
  const cos = Math.max(0, cosineSlice(a, 0, b, 0, CUSTOM_STATIC_DIM));
  let sq = 0;
  for (let i = 0; i < CUSTOM_STATIC_DIM; i++) {
    const d = a[i] - b[i];
    sq += d * d;
  }
  const rms = Math.sqrt(sq / CUSTOM_STATIC_DIM);
  const distSim = Math.exp(-rms * 3.0);
  return Math.max(0, Math.min(1, 0.65 * cos + 0.35 * distSim));
}

function framePairSimilarity(seqA: number[], offA: number, seqB: number[], offB: number): number {
  const cosA = Math.max(0, cosineSlice(seqA, offA, seqB, offB, SHAPE_DIM));
  const trajDistA = Math.hypot(
    seqA[offA + A_POS] - seqB[offB + A_POS],
    seqA[offA + A_POS + 1] - seqB[offB + A_POS + 1],
    seqA[offA + A_POS + 2] - seqB[offB + A_POS + 2],
  );
  const trajSimA = Math.exp(-trajDistA * 1.15);

  const hasBA = seqA[offA + B_PRESENT] > 0.5;
  const hasBB = seqB[offB + B_PRESENT] > 0.5;

  if (hasBA && hasBB) {
    const cosB = Math.max(0, cosineSlice(seqA, offA + B_SHAPE, seqB, offB + B_SHAPE, SHAPE_DIM));
    const trajDistB = Math.hypot(
      seqA[offA + B_POS] - seqB[offB + B_POS],
      seqA[offA + B_POS + 1] - seqB[offB + B_POS + 1],
      seqA[offA + B_POS + 2] - seqB[offB + B_POS + 2],
    );
    const trajSimB = Math.exp(-trajDistB * 1.15);
    return 0.3 * cosA + 0.25 * trajSimA + 0.25 * cosB + 0.2 * trajSimB;
  }

  const single = 0.55 * cosA + 0.45 * trajSimA;
  return hasBA !== hasBB ? single * 0.5 : single;
}

function twoHandFraction(seq: number[], steps: number): number {
  let count = 0;
  for (let t = 0; t < steps; t++) {
    if (seq[t * FRAME_DIM + B_PRESENT] > 0.5) count += 1;
  }
  return steps > 0 ? count / steps : 0;
}

/**
 * Sakoe-Chiba banded DTW + directional & hand-count gated similarity in [0..1]
 * between two `seq_v1` vectors (typically 12 frames = 805 floats).
 */
export function dynamicSimilarity(seqA: number[], seqB: number[]): number {
  const stepsA = Math.floor((seqA.length - 1) / FRAME_DIM);
  const stepsB = Math.floor((seqB.length - 1) / FRAME_DIM);
  if (
    stepsA < 2 ||
    stepsB < 2 ||
    stepsA * FRAME_DIM + 1 !== seqA.length ||
    stepsB * FRAME_DIM + 1 !== seqB.length
  ) {
    return 0;
  }

  // Hand-count compatibility gate: prevent 1-hand and 2-hand signs from colliding
  const fracA = twoHandFraction(seqA, stepsA);
  const fracB = twoHandFraction(seqB, stepsB);
  const handDiff = Math.abs(fracA - fracB);
  if (handDiff > 0.65) return 0;
  const handFactor = handDiff > 0.35 ? 0.78 : 1;

  // Sakoe-Chiba banded DTW (cost = 1 - framePairSimilarity)
  const band = Math.max(DTW_BAND, Math.abs(stepsA - stepsB));
  const INF = 1e9;
  const dpCost: number[][] = Array.from({ length: stepsA }, () => new Array<number>(stepsB).fill(INF));
  const dpLen: number[][] = Array.from({ length: stepsA }, () => new Array<number>(stepsB).fill(1));

  for (let i = 0; i < stepsA; i++) {
    const jStart = Math.max(0, i - band);
    const jEnd = Math.min(stepsB - 1, i + band);
    for (let j = jStart; j <= jEnd; j++) {
      const localCost = 1 - framePairSimilarity(seqA, i * FRAME_DIM, seqB, j * FRAME_DIM);
      if (i === 0 && j === 0) {
        dpCost[0][0] = localCost;
        dpLen[0][0] = 1;
        continue;
      }
      let bestPrev = INF;
      let bestPrevLen = 1;
      if (i > 0 && dpCost[i - 1][j] < bestPrev) {
        bestPrev = dpCost[i - 1][j];
        bestPrevLen = dpLen[i - 1][j];
      }
      if (j > 0 && dpCost[i][j - 1] < bestPrev) {
        bestPrev = dpCost[i][j - 1];
        bestPrevLen = dpLen[i][j - 1];
      }
      if (i > 0 && j > 0 && dpCost[i - 1][j - 1] < bestPrev) {
        bestPrev = dpCost[i - 1][j - 1];
        bestPrevLen = dpLen[i - 1][j - 1];
      }
      dpCost[i][j] = localCost + bestPrev;
      dpLen[i][j] = bestPrevLen + 1;
    }
  }

  const avgCost = dpCost[stepsA - 1][stepsB - 1] / Math.max(1, dpLen[stepsA - 1][stepsB - 1]);
  const dtwSim = Math.max(0, Math.min(1, 1 - avgCost));

  // Directional consistency guard so opposite-direction gestures (e.g. left vs right) don't match
  const endA = (stepsA - 1) * FRAME_DIM;
  const endB = (stepsB - 1) * FRAME_DIM;
  const dax = seqA[endA + A_POS] - seqA[A_POS];
  const day = seqA[endA + A_POS + 1] - seqA[A_POS + 1];
  const daz = seqA[endA + A_POS + 2] - seqA[A_POS + 2];
  const dbx = seqB[endB + A_POS] - seqB[A_POS];
  const dby = seqB[endB + A_POS + 1] - seqB[A_POS + 1];
  const dbz = seqB[endB + A_POS + 2] - seqB[A_POS + 2];
  const normA = Math.hypot(dax, day, daz);
  const normB = Math.hypot(dbx, dby, dbz);
  let dirFactor = 1;
  if (normA > 0.3 && normB > 0.3) {
    const dirCos = (dax * dbx + day * dby + daz * dbz) / (normA * normB);
    if (dirCos < -0.25) dirFactor = 0.72;
    else if (dirCos < 0.1) dirFactor = 0.88;
  }

  // Mild duration factor so speed variation is tolerated while wildly mismatched durations get damped
  const durDiff = Math.abs(seqA[seqA.length - 1] - seqB[seqB.length - 1]);
  const durFactor = Math.max(0.86, 1 - durDiff * 0.35);

  return Math.max(0, Math.min(1, dtwSim * dirFactor * durFactor * handFactor));
}

// ---------------------------------------------------------------------------
// Multi-take consistency & outlier analyzer (for Admin Studio trainer)
// ---------------------------------------------------------------------------
export type ConsistencyTier = 'insufficient' | 'low' | 'fair' | 'good' | 'excellent';

export interface ConsistencyReport {
  /** Overall pairwise consistency score in [0..1]. */
  score: number;
  tier: ConsistencyTier;
  /** Average similarity of each take to all other takes (same length as samples). */
  perSampleScores: number[];
  /** Indices of takes that deviate sharply from the group (candidate re-records). */
  outlierIndices: number[];
  /** Index of the most representative take (best candidate for animated skeleton demo). */
  medoidIndex: number;
  /** How many more takes are recommended to reach target accuracy (5 takes). */
  recommendedMore: number;
  message: string;
}

export function evaluateSampleConsistency(
  motion: 'static' | 'dynamic',
  samples: number[][],
): ConsistencyReport {
  const n = samples.length;
  if (n === 0) {
    return {
      score: 0,
      tier: 'insufficient',
      perSampleScores: [],
      outlierIndices: [],
      medoidIndex: -1,
      recommendedMore: RECOMMENDED_TAKES,
      message: `Record ${MIN_RECOMMENDED_TAKES}–${RECOMMENDED_TAKES} takes so the system can verify accuracy and consistency.`,
    };
  }
  if (n === 1) {
    return {
      score: 0,
      tier: 'insufficient',
      perSampleScores: [1],
      outlierIndices: [],
      medoidIndex: 0,
      recommendedMore: RECOMMENDED_TAKES - 1,
      message: `1 take captured. Add at least ${MIN_RECOMMENDED_TAKES - 1} more takes to run multi-take accuracy checks.`,
    };
  }

  const simFn = motion === 'static' ? staticSimilarity : dynamicSimilarity;
  const sums = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const s = simFn(samples[i], samples[j]);
      sums[i] += s;
      sums[j] += s;
    }
  }

  const perSampleScores = sums.map((sum) => Math.round((sum / (n - 1)) * 1000) / 1000);
  const overall =
    Math.round((perSampleScores.reduce((acc, v) => acc + v, 0) / n) * 1000) / 1000;

  let medoidIndex = 0;
  for (let i = 1; i < n; i++) {
    if (perSampleScores[i] > perSampleScores[medoidIndex]) medoidIndex = i;
  }

  const outlierIndices: number[] = [];
  if (n >= 3) {
    const sorted = perSampleScores.slice().sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const absFloor = motion === 'static' ? 0.78 : 0.7;
    const dropGap = motion === 'static' ? 0.1 : 0.12;
    for (let i = 0; i < n; i++) {
      if (perSampleScores[i] < Math.min(absFloor, median - dropGap) || perSampleScores[i] < 0.62) {
        outlierIndices.push(i);
      }
    }
  }

  let tier: ConsistencyTier;
  let message: string;
  if (n < MIN_RECOMMENDED_TAKES) {
    tier = 'insufficient';
    message = `2 takes captured (${Math.round(overall * 100)}% match). Capture ${MIN_RECOMMENDED_TAKES - n} more take to unlock verified accuracy.`;
  } else if (outlierIndices.length > 0) {
    const labels = outlierIndices.map((i) => `#${i + 1}`).join(', ');
    tier = overall >= 0.76 ? 'fair' : 'low';
    message = `Take ${labels} looks inconsistent with your other takes. Delete and re-record ${outlierIndices.length === 1 ? 'it' : 'them'} for higher accuracy.`;
  } else if (overall >= 0.86) {
    tier = 'excellent';
    message =
      n >= RECOMMENDED_TAKES
        ? `Excellent consistency (${Math.round(overall * 100)}%) across ${n} takes — ready to publish!`
        : `Great consistency (${Math.round(overall * 100)}%)! Adding ${RECOMMENDED_TAKES - n} more take(s) with slight angle changes makes recognition even stronger.`;
  } else if (overall >= 0.78) {
    tier = 'good';
    message = `Good consistency (${Math.round(overall * 100)}%) across ${n} takes. Test it live below before publishing.`;
  } else if (overall >= 0.68) {
    tier = 'fair';
    message = `Moderate consistency (${Math.round(overall * 100)}%). Perform the sign at a steady pace and check for weak takes.`;
  } else {
    tier = 'low';
    message = `Low consistency (${Math.round(overall * 100)}%). Re-record takes cleanly with consistent handshape and start/end positions.`;
  }

  return {
    score: overall,
    tier,
    perSampleScores,
    outlierIndices,
    medoidIndex,
    recommendedMore: Math.max(0, RECOMMENDED_TAKES - n),
    message,
  };
}

// ---------------------------------------------------------------------------
// Runtime Few-Shot Matchers (Static & Dynamic)
// ---------------------------------------------------------------------------
function meanVector(vectors: number[][]): number[] {
  const dim = vectors[0].length;
  const out = new Array<number>(dim).fill(0);
  for (const v of vectors) {
    for (let d = 0; d < dim; d++) out[d] += v[d];
  }
  const inv = 1 / vectors.length;
  for (let d = 0; d < dim; d++) out[d] *= inv;
  return out;
}

export function matchCustomStatic(
  features: number[],
  signs: CustomSign[],
  allowed?: string[] | null,
  opts: { minScore?: number; minMargin?: number } = {},
): Prediction {
  if (features.length !== CUSTOM_STATIC_DIM || signs.length === 0) {
    return { label: null, confidence: 0, matches: [] };
  }
  const allowSet = allowed && allowed.length > 0 ? new Set(allowed) : null;
  const minScore = opts.minScore ?? 0.84;
  const minMargin = opts.minMargin ?? 0.04;

  let bestLabel: string | null = null;
  let bestScore = 0;
  let secondScore = 0;
  let candidateCount = 0;

  for (const sign of signs) {
    if (sign.motion !== 'static') continue;
    if (allowSet && !allowSet.has(sign.slug)) continue;
    const validProtos = sign.prototypes.filter((p) => Array.isArray(p) && p.length === CUSTOM_STATIC_DIM);
    if (validProtos.length === 0) continue;
    candidateCount += 1;

    let maxSim = 0;
    for (const proto of validProtos) {
      const s = staticSimilarity(features, proto);
      if (s > maxSim) maxSim = s;
    }
    const centroidSim =
      validProtos.length >= 2
        ? staticSimilarity(features, meanVector(validProtos))
        : maxSim;
    const score = 0.55 * maxSim + 0.45 * centroidSim;

    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      bestLabel = sign.slug;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  const margin = candidateCount >= 2 ? bestScore - secondScore : 1;
  if (bestLabel && bestScore >= minScore && margin >= minMargin) {
    return { label: bestLabel, confidence: bestScore, matches: [bestLabel] };
  }
  return { label: null, confidence: bestScore, matches: [] };
}

export function matchCustomDynamic(
  segment: Segment,
  signs: CustomSign[],
  allowed?: string[] | null,
  opts: { minScore?: number; minMargin?: number } = {},
): SeqPrediction {
  if (signs.length === 0 || segment.frames.length < 2) {
    return { label: null, confidence: 0, best: null, margin: 0 };
  }
  const vec = sequenceV1(segment.frames, segment.durationMs, CUSTOM_SEQ_FRAMES);
  if (!vec) return { label: null, confidence: 0, best: null, margin: 0 };
  return matchCustomDynamicVector(vec, signs, allowed, opts);
}

export function matchCustomDynamicVector(
  seqVec: number[],
  signs: CustomSign[],
  allowed?: string[] | null,
  opts: { minScore?: number; minMargin?: number } = {},
): SeqPrediction {
  if (seqVec.length !== CUSTOM_SEQ_DIM || signs.length === 0) {
    return { label: null, confidence: 0, best: null, margin: 0 };
  }
  const allowSet = allowed && allowed.length > 0 ? new Set(allowed) : null;
  const minScore = opts.minScore ?? 0.76;
  const minMargin = opts.minMargin ?? 0.04;

  let bestLabel: string | null = null;
  let bestScore = 0;
  let secondScore = 0;
  let candidateCount = 0;

  for (const sign of signs) {
    if (sign.motion !== 'dynamic') continue;
    if (allowSet && !allowSet.has(sign.slug)) continue;
    const validProtos = sign.prototypes.filter((p) => Array.isArray(p) && p.length === CUSTOM_SEQ_DIM);
    if (validProtos.length === 0) continue;
    candidateCount += 1;

    // Average of top-2 matching takes (or single max if 1 take) gives strong recall without
    // letting a single lucky outlier trigger false positives.
    let top1 = 0;
    let top2 = 0;
    for (const proto of validProtos) {
      const s = dynamicSimilarity(seqVec, proto);
      if (s > top1) {
        top2 = top1;
        top1 = s;
      } else if (s > top2) {
        top2 = s;
      }
    }
    const score = validProtos.length >= 2 ? 0.6 * top1 + 0.4 * top2 : top1;

    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      bestLabel = sign.slug;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  const margin = candidateCount >= 2 ? bestScore - secondScore : bestScore;
  const ok = Boolean(bestLabel && bestScore >= minScore && (candidateCount < 2 || margin >= minMargin));
  return {
    label: ok ? bestLabel : null,
    confidence: bestScore,
    best: bestLabel,
    margin,
  };
}

/** Used internally for compile-time guard that SEQ_POINTS matches SHAPE_DIM. */
export const _CUSTOM_SIGN_SHAPE_POINTS = SEQ_POINTS.length;
