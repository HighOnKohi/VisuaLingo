/**
 * Dynamic (movement) sign recognition — `seq_v1` features + `visualingo-seq-v1` model.
 *
 * Pipeline per completed motion segment:
 *   frames (1–2 hands, unmirrored MediaPipe landmarks)
 *     -> frameVectorV1()  (67 floats / frame)
 *     -> sequenceV1()     (normalize trajectory, resample to targetFrames, + duration)
 *     -> mlpForward()     (same JSON layer format as visualingo-mlp-v1)
 *
 * Default SEQ_FRAMES = 16 (validated by multi-signer ablation: 0.9786 vs 0.8857 at 12 frames
 * at 0.026 ms/seq inference). Models exported with 12 or 16 frames are both supported via
 * `model.frames` so existing JSON formats remain compatible.
 *
 * IMPORTANT: must stay logically identical to ml/visualingo_ml/sequence.py.
 * Verified by `npm run test:core` (Python <-> TS parity when ml/.venv exists).
 */
import { landmarksV1, mlpForward, type Landmark, type MlpLayer } from './recognizer';

export const SEQ_FEATURE_SET = 'seq_v1';
export const SEQ_FORMAT = 'visualingo-seq-v1';
export const GRU_FORMAT = 'visualingo-gru-v1';
export const SEQ_FRAMES = 16;
/** Landmarks kept per hand for the shape part (wrist is always 0 after centering, so dropped). */
export const SEQ_POINTS = [2, 4, 5, 8, 9, 12, 13, 16, 17, 20] as const;
export const SHAPE_DIM = SEQ_POINTS.length * 3; // 30
export const FRAME_DIM = SHAPE_DIM + 3 + 1 + SHAPE_DIM + 3; // 67
export const SEQ_DIM = SEQ_FRAMES * FRAME_DIM + 1; // 1073 (at 16 frames)
export const MAX_DURATION_MS = 4000;

export function seqDimForFrames(frames: number): number {
  return frames * FRAME_DIM + 1;
}

export interface HandObservation {
  landmarks: Landmark[];
  /** Raw MediaPipe handedness label for the UNMIRRORED frame. */
  handedness: string;
}

export interface SequenceFrame {
  t: number; // ms
  hands: HandObservation[];
}

interface HandParts {
  shape: number[];
  wx: number;
  wy: number;
  s: number;
}

function handScale(points: Landmark[]): number {
  const w = points[0];
  let s = 0;
  for (const p of points) s = Math.max(s, Math.hypot(p.x - w.x, p.y - w.y, p.z - w.z));
  return s;
}

function handParts(h: HandObservation, mirror: boolean): HandParts {
  const full = landmarksV1(h.landmarks, h.handedness);
  const shape: number[] = [];
  for (const i of SEQ_POINTS) shape.push(full[i * 3], full[i * 3 + 1], full[i * 3 + 2]);
  const w = h.landmarks[0];
  return { shape, wx: mirror ? 1 - w.x : w.x, wy: w.y, s: handScale(h.landmarks) };
}

/**
 * Pick primary (A) / secondary (B) hands.
 * - 2+ hands: A = 'Right'-labelled hand (ties -> larger scale), B = the other one.
 * - 1 hand labelled 'Left': mirror positions so one-handed left/right signers look the same.
 */
export function orderHands(hands: HandObservation[]): { a: HandObservation | null; b: HandObservation | null; mirror: boolean } {
  const valid = hands.filter((h) => h.landmarks?.length === 21);
  if (valid.length === 0) return { a: null, b: null, mirror: false };
  if (valid.length === 1) return { a: valid[0], b: null, mirror: valid[0].handedness === 'Left' };
  const [h0, h1] = valid;
  let a = h0;
  let b = h1;
  const r0 = h0.handedness === 'Right';
  const r1 = h1.handedness === 'Right';
  if (r0 === r1) {
    if (handScale(h1.landmarks) > handScale(h0.landmarks)) {
      a = h1;
      b = h0;
    }
  } else if (r1) {
    a = h1;
    b = h0;
  }
  return { a, b, mirror: false };
}

/** Raw per-frame vector (positions still in image coordinates). Null when no hand. */
export function frameVectorV1(hands: HandObservation[]): number[] | null {
  const { a, b, mirror } = orderHands(hands);
  if (!a) return null;
  const A = handParts(a, mirror);
  const out = [...A.shape, A.wx, A.wy, A.s];
  if (b) {
    const B = handParts(b, mirror);
    out.push(1, ...B.shape, B.wx, B.wy, B.s);
  } else {
    for (let i = 0; i < 1 + SHAPE_DIM + 3; i++) out.push(0);
  }
  return out;
}

const A_POS = SHAPE_DIM; // index of A.wx
const B_PRESENT = SHAPE_DIM + 3;
const B_POS = SHAPE_DIM + 3 + 1 + SHAPE_DIM;

/**
 * Normalize trajectory (center on mean primary-wrist position, divide by mean hand scale),
 * linearly resample to `targetFrames`, append clipped duration. Returns null for < 2 usable frames.
 */
export function sequenceV1(
  rawFrames: number[][],
  durationMs: number,
  targetFrames = SEQ_FRAMES,
): number[] | null {
  const frames = rawFrames.filter((f) => f && f.length === FRAME_DIM);
  const n = frames.length;
  if (n < 2 || targetFrames < 2) return null;
  let cx = 0;
  let cy = 0;
  let m = 0;
  for (const f of frames) {
    cx += f[A_POS];
    cy += f[A_POS + 1];
    m += f[A_POS + 2];
  }
  cx /= n;
  cy /= n;
  m /= n;
  if (!(m > 0)) m = 1;

  const norm = frames.map((f) => {
    const g = f.slice();
    g[A_POS] = (f[A_POS] - cx) / m;
    g[A_POS + 1] = (f[A_POS + 1] - cy) / m;
    g[A_POS + 2] = f[A_POS + 2] / m;
    if (f[B_PRESENT] > 0) {
      g[B_POS] = (f[B_POS] - cx) / m;
      g[B_POS + 1] = (f[B_POS + 1] - cy) / m;
      g[B_POS + 2] = f[B_POS + 2] / m;
    }
    return g;
  });

  const out: number[] = [];
  for (let k = 0; k < targetFrames; k++) {
    const pos = (k * (n - 1)) / (targetFrames - 1);
    const i0 = Math.floor(pos);
    const i1 = Math.min(n - 1, i0 + 1);
    const w = pos - i0;
    const f0 = norm[i0];
    const f1 = norm[i1];
    for (let d = 0; d < FRAME_DIM; d++) out.push(f0[d] * (1 - w) + f1[d] * w);
  }
  out.push(Math.min(Math.max(durationMs, 0), MAX_DURATION_MS) / MAX_DURATION_MS);
  return out;
}

/**
 * Timestamp-aware trajectory normalization & linear time resampling.
 * When real timestamps are available and non-uniform (due to dropped camera frames on mobile),
 * samples are interpolated by actual elapsed milliseconds rather than raw frame index so fast/slow
 * bursts do not warp gesture timing. Falls back to `sequenceV1` when timestamps are absent.
 */
export function sequenceV1Timed(
  rawFrames: number[][],
  timestamps: number[] | null | undefined,
  durationMs: number,
  targetFrames = SEQ_FRAMES,
): number[] | null {
  if (!timestamps || timestamps.length !== rawFrames.length) {
    return sequenceV1(rawFrames, durationMs, targetFrames);
  }

  const frames: number[][] = [];
  const ts: number[] = [];
  for (let idx = 0; idx < rawFrames.length; idx++) {
    const f = rawFrames[idx];
    const tVal = timestamps[idx];
    if (f && f.length === FRAME_DIM && Number.isFinite(tVal)) {
      frames.push(f);
      ts.push(tVal);
    }
  }

  const n = frames.length;
  if (n < 2 || targetFrames < 2) return null;

  const t0 = ts[0];
  const tLast = ts[n - 1];
  let nonDecreasing = tLast > t0;
  for (let i = 1; i < n && nonDecreasing; i++) {
    if (ts[i] < ts[i - 1]) nonDecreasing = false;
  }
  if (!nonDecreasing) {
    return sequenceV1(frames, durationMs, targetFrames);
  }

  let cx = 0;
  let cy = 0;
  let m = 0;
  for (const f of frames) {
    cx += f[A_POS];
    cy += f[A_POS + 1];
    m += f[A_POS + 2];
  }
  cx /= n;
  cy /= n;
  m /= n;
  if (!(m > 0)) m = 1;

  const norm = frames.map((f) => {
    const g = f.slice();
    g[A_POS] = (f[A_POS] - cx) / m;
    g[A_POS + 1] = (f[A_POS + 1] - cy) / m;
    g[A_POS + 2] = f[A_POS + 2] / m;
    if (f[B_PRESENT] > 0) {
      g[B_POS] = (f[B_POS] - cx) / m;
      g[B_POS + 1] = (f[B_POS + 1] - cy) / m;
      g[B_POS + 2] = f[B_POS + 2] / m;
    }
    return g;
  });

  const totalSpan = tLast - t0;
  const out: number[] = [];
  let cursor = 0;
  for (let k = 0; k < targetFrames; k++) {
    const targetT = t0 + (k * totalSpan) / (targetFrames - 1);
    while (cursor < n - 2 && ts[cursor + 1] < targetT) {
      cursor += 1;
    }
    const i0 = cursor;
    const i1 = Math.min(n - 1, cursor + 1);
    const segDt = ts[i1] - ts[i0];
    const w = segDt > 1e-6 ? Math.max(0, Math.min(1, (targetT - ts[i0]) / segDt)) : 0;
    const f0 = norm[i0];
    const f1 = norm[i1];
    for (let d = 0; d < FRAME_DIM; d++) out.push(f0[d] * (1 - w) + f1[d] * w);
  }
  out.push(Math.min(Math.max(durationMs, 0), MAX_DURATION_MS) / MAX_DURATION_MS);
  return out;
}

// ---------------------------------------------------------------------------
// Motion segmentation: idle -> moving -> idle produces one candidate sign segment.
// Bridges brief MediaPipe tracking dropouts (<= maxDropoutMs) and discards tiny jitter.
// ---------------------------------------------------------------------------
export interface SegmenterOptions {
  /** Normalized wrist speed (hand-scales per second) that starts a segment. */
  startSpeed: number;
  /** Speed below which the hand is considered at rest. */
  stopSpeed: number;
  /** Consecutive fast frames required to start. */
  startFrames: number;
  /** Rest time (ms) that ends a segment. */
  stopMs: number;
  /** Minimum segment duration (ms) to be considered complete. */
  minMs: number;
  /** Maximum segment duration (ms). */
  maxMs: number;
  /** Minimum valid hand frames in a completed segment. */
  minFrames: number;
  /** Maximum temporary landmark dropout (ms) tolerated inside an active segment. */
  maxDropoutMs: number;
  /** Minimum total normalized wrist path length (hand-scales) required to count as motion. */
  minPath: number;
  /** Frames kept from just before motion started. */
  preRoll: number;
}

export const DEFAULT_SEGMENTER: SegmenterOptions = {
  startSpeed: 0.85,
  stopSpeed: 0.36,
  startFrames: 2,
  stopMs: 320,
  minMs: 260,
  maxMs: 2800,
  minFrames: 6,
  maxDropoutMs: 220,
  minPath: 0.55,
  preRoll: 4,
};

export interface Segment {
  frames: number[][];
  durationMs: number;
  timestamps?: number[];
}

interface Timed {
  t: number;
  v: number[];
}

// Fingertip indices inside the 10-point SEQ_POINTS shape block:
// [1]=lm4(thumbTip), [3]=lm8(indexTip), [5]=lm12(middleTip), [7]=lm16(ringTip), [9]=lm20(pinkyTip)
const TIP_SHAPE_OFFSETS = [3, 9, 15, 21, 27] as const;

function meanTipShift(prev: number[], cur: number[], shapeBase: number): number {
  let sum = 0;
  for (const o of TIP_SHAPE_OFFSETS) {
    const i = shapeBase + o;
    sum += Math.hypot(cur[i] - prev[i], cur[i + 1] - prev[i + 1], cur[i + 2] - prev[i + 2]);
  }
  return sum / TIP_SHAPE_OFFSETS.length;
}

/**
 * Peak normalized hand speed (hand-scales/sec), combining:
 *  - 2D wrist translation (primary or secondary hand)
 *  - Depth / scale change (e.g. hand moving forward toward camera in "thank-you")
 *  - Fingertip articulation in normalized hand space (e.g. "no", "wait", "yes")
 */
export function frameSpeed(prev: Timed, cur: Timed): number {
  const dt = (cur.t - prev.t) / 1000;
  if (dt <= 0) return 0;
  const s = (prev.v[A_POS + 2] + cur.v[A_POS + 2]) / 2 || 1;
  const wristA = Math.hypot(cur.v[A_POS] - prev.v[A_POS], cur.v[A_POS + 1] - prev.v[A_POS + 1]) / s / dt;
  const scaleA = (Math.abs(cur.v[A_POS + 2] - prev.v[A_POS + 2]) / s / dt) * 1.4;
  const shapeA = (meanTipShift(prev.v, cur.v, 0) / dt) * 0.75;
  let best = Math.max(wristA, scaleA, wristA * 0.7 + shapeA);

  if (prev.v[B_PRESENT] > 0.5 && cur.v[B_PRESENT] > 0.5) {
    const wristB = Math.hypot(cur.v[B_POS] - prev.v[B_POS], cur.v[B_POS + 1] - prev.v[B_POS + 1]) / s / dt;
    const scaleB = (Math.abs(cur.v[B_POS + 2] - prev.v[B_POS + 2]) / s / dt) * 1.4;
    const shapeB = (meanTipShift(prev.v, cur.v, B_PRESENT + 1) / dt) * 0.75;
    best = Math.max(best, wristB, scaleB, wristB * 0.7 + shapeB);
  }
  return best;
}

export interface MotionStats {
  path: number;
  span: number;
  scaleRange: number;
  shapePath: number;
}

/** Compute normalized wrist path, 2D span, depth scale excursion, and fingertip articulation path. */
export function segmentMotionStats(frames: number[][]): MotionStats {
  if (frames.length < 2) return { path: 0, span: 0, scaleRange: 0, shapePath: 0 };
  let meanScale = 0;
  let minScale = Infinity;
  let maxScale = -Infinity;
  for (const f of frames) {
    const sc = f[A_POS + 2];
    meanScale += sc;
    if (sc < minScale) minScale = sc;
    if (sc > maxScale) maxScale = sc;
  }
  meanScale = meanScale / frames.length || 1;

  let pathA = 0;
  let pathB = 0;
  let shapeA = 0;
  let shapeB = 0;
  let minAx = Infinity;
  let maxAx = -Infinity;
  let minAy = Infinity;
  let maxAy = -Infinity;
  let minBx = Infinity;
  let maxBx = -Infinity;
  let minBy = Infinity;
  let maxBy = -Infinity;
  let bCount = 0;

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (f[A_POS] < minAx) minAx = f[A_POS];
    if (f[A_POS] > maxAx) maxAx = f[A_POS];
    if (f[A_POS + 1] < minAy) minAy = f[A_POS + 1];
    if (f[A_POS + 1] > maxAy) maxAy = f[A_POS + 1];
    if (f[B_PRESENT] > 0.5) {
      bCount++;
      if (f[B_POS] < minBx) minBx = f[B_POS];
      if (f[B_POS] > maxBx) maxBx = f[B_POS];
      if (f[B_POS + 1] < minBy) minBy = f[B_POS + 1];
      if (f[B_POS + 1] > maxBy) maxBy = f[B_POS + 1];
    }
    if (i > 0) {
      const p = frames[i - 1];
      pathA += Math.hypot(f[A_POS] - p[A_POS], f[A_POS + 1] - p[A_POS + 1]) / meanScale;
      shapeA += meanTipShift(p, f, 0);
      if (f[B_PRESENT] > 0.5 && p[B_PRESENT] > 0.5) {
        pathB += Math.hypot(f[B_POS] - p[B_POS], f[B_POS + 1] - p[B_POS + 1]) / meanScale;
        shapeB += meanTipShift(p, f, B_PRESENT + 1);
      }
    }
  }
  const spanA = Math.hypot(maxAx - minAx, maxAy - minAy) / meanScale;
  const spanB = bCount >= 2 ? Math.hypot(maxBx - minBx, maxBy - minBy) / meanScale : 0;
  return {
    path: Math.max(pathA, pathB),
    span: Math.max(spanA, spanB),
    scaleRange: (maxScale - minScale) / meanScale,
    shapePath: Math.max(shapeA, shapeB),
  };
}

/** True when a segment contains genuine sign movement (2D sweep, Z-depth push, or finger articulation). */
export function hasDeliberateMotion(stats: MotionStats, minPath: number): boolean {
  return (
    (stats.path >= minPath && stats.span >= 0.25) ||
    (stats.scaleRange >= 0.24 && stats.path >= 0.25) ||
    stats.shapePath >= 0.9
  );
}

export class MotionSegmenter {
  private opts: SegmenterOptions;
  private history: Timed[] = [];
  private active: Timed[] | null = null;
  private fastCount = 0;
  private restSince: number | null = null;
  private dropoutSince: number | null = null;
  private last: Timed | null = null;
  private lastSpeed = 0;

  constructor(opts: Partial<SegmenterOptions> = {}) {
    this.opts = { ...DEFAULT_SEGMENTER, ...opts };
  }

  get isMoving(): boolean {
    return this.active !== null;
  }

  get currentSpeed(): number {
    return this.lastSpeed;
  }

  get activeFrameCount(): number {
    return this.active?.length ?? 0;
  }

  /**
   * Feed a frame (null = tracking dropout / no hand).
   * Tolerates brief dropouts (<= maxDropoutMs) without breaking an active gesture.
   * Returns a finished segment when motion cleanly completes and passes amplitude/duration checks.
   */
  push(t: number, vec: number[] | null): Segment | null {
    if (!vec) {
      this.lastSpeed = 0;
      if (!this.active) {
        if (this.dropoutSince === null) this.dropoutSince = t;
        if (t - this.dropoutSince > this.opts.maxDropoutMs) {
          this.reset();
        }
        return null;
      }
      if (this.dropoutSince === null) this.dropoutSince = t;
      if (t - this.dropoutSince > this.opts.maxDropoutMs) {
        // Tracking lost for too long: only emit if we already captured a complete substantial motion
        const seg = this.finish(true);
        this.reset();
        return seg;
      }
      return null;
    }

    this.dropoutSince = null;
    const cur = { t, v: vec };
    const speed = this.last ? frameSpeed(this.last, cur) : 0;
    this.lastSpeed = speed;
    this.last = cur;

    if (!this.active) {
      this.history.push(cur);
      if (this.history.length > this.opts.preRoll + this.opts.startFrames) this.history.shift();
      this.fastCount = speed >= this.opts.startSpeed ? this.fastCount + 1 : 0;
      if (this.fastCount >= this.opts.startFrames) {
        this.active = this.history.slice();
        this.history = [];
        this.restSince = null;
      }
      return null;
    }

    this.active.push(cur);
    if (speed < this.opts.stopSpeed) {
      if (this.restSince === null) this.restSince = t;
    } else {
      this.restSince = null;
    }
    const span = t - this.active[0].t;
    if ((this.restSince !== null && t - this.restSince >= this.opts.stopMs) || span >= this.opts.maxMs) {
      const seg = this.finish(false);
      this.active = null;
      this.fastCount = 0;
      this.restSince = null;
      return seg;
    }
    return null;
  }

  /** Force-finalize if caller reaches end-of-clip (e.g. offline video extraction). */
  flush(): Segment | null {
    const seg = this.finish(false);
    this.reset();
    return seg;
  }

  private finish(dueToDropout: boolean): Segment | null {
    if (!this.active || this.active.length < this.opts.minFrames) return null;
    const durationMs = this.active[this.active.length - 1].t - this.active[0].t;
    // Require longer duration on unexpected tracking loss so incomplete gestures abort cleanly.
    const minReqMs = dueToDropout ? Math.max(this.opts.minMs, 480) : this.opts.minMs;
    if (durationMs < minReqMs) return null;
    const rawFrames = this.active.map((f) => f.v);
    const stats = segmentMotionStats(rawFrames);
    if (!hasDeliberateMotion(stats, this.opts.minPath)) return null;
    return {
      frames: rawFrames,
      durationMs,
      timestamps: this.active.map((f) => f.t),
    };
  }

  reset(): void {
    this.history = [];
    this.active = null;
    this.fastCount = 0;
    this.restSince = null;
    this.dropoutSince = null;
    this.last = null;
    this.lastSpeed = 0;
  }
}

// ---------------------------------------------------------------------------
// Sequence models: `visualingo-seq-v1` (MLP) and `visualingo-gru-v1` (1-layer GRU)
// ---------------------------------------------------------------------------
export interface SeqModel {
  format: typeof SEQ_FORMAT;
  language?: string;
  features?: typeof SEQ_FEATURE_SET;
  frames?: number;
  labels: string[];
  layers: MlpLayer[];
  metrics?: Record<string, unknown>;
}

export interface GruWeights {
  /** Input-to-hidden weights [inputSize][3 * hiddenSize] in PyTorch [r, z, n] gate order. */
  w_ih: number[][];
  /** Hidden-to-hidden weights [hiddenSize][3 * hiddenSize] in PyTorch [r, z, n] gate order. */
  w_hh: number[][];
  /** Input-to-hidden bias [3 * hiddenSize]. */
  b_ih: number[];
  /** Hidden-to-hidden bias [3 * hiddenSize]. */
  b_hh: number[];
}

export interface GruModel {
  format: typeof GRU_FORMAT;
  language?: string;
  features?: typeof SEQ_FEATURE_SET;
  pooling?: 'last_mean_max_dur';
  frames?: number;
  input_size: number;
  hidden_size: number;
  labels: string[];
  gru: GruWeights;
  layers: MlpLayer[];
  metrics?: Record<string, unknown>;
}

export interface SeqPrediction {
  label: string | null;
  confidence: number;
  /** Best label even if below threshold (for debugging / "did you mean"). */
  best: string | null;
  margin: number;
}

export interface SequenceRecognizer {
  available: boolean;
  frames: number;
  labels: Set<string>;
  kind?: 'gru' | 'mlp' | 'none';
  predict(seq: number[]): SeqPrediction;
}

export function isUsableSeqModel(m: unknown): m is SeqModel {
  const model = m as SeqModel | null;
  if (!model || model.format !== SEQ_FORMAT) return false;
  if (!model.labels?.length || !model.layers?.length) return false;
  const expectedFrames = model.frames ?? SEQ_FRAMES;
  return expectedFrames >= 2 && model.layers[0].weights.length === seqDimForFrames(expectedFrames);
}

export function isUsableGruModel(m: unknown): m is GruModel {
  const model = m as GruModel | null;
  if (!model || model.format !== GRU_FORMAT) return false;
  if (!model.labels?.length || !model.layers?.length || !model.gru) return false;
  const D = model.input_size;
  const H = model.hidden_size;
  if (!(D > 0 && H > 0)) return false;
  const g = model.gru;
  if (
    g.w_ih?.length !== D ||
    g.w_hh?.length !== H ||
    g.b_ih?.length !== 3 * H ||
    g.b_hh?.length !== 3 * H
  ) {
    return false;
  }
  return model.layers[0].weights.length === 3 * H + 1;
}

function sigmoid(x: number): number {
  const c = x < -60 ? -60 : x > 60 ? 60 : x;
  return 1 / (1 + Math.exp(-c));
}

/**
 * Pure-TypeScript forward pass for `visualingo-gru-v1`.
 * Matches `ml/visualingo_ml/gru_model.py` (`gru_forward`) and PyTorch `nn.GRU` exactly.
 */
export function gruForward(model: GruModel, seq: number[]): number[] {
  const D = model.input_size;
  const H = model.hidden_size;
  const H2 = H * 2;
  const H3 = H * 3;
  const steps = Math.floor((seq.length - 1) / D);
  if (steps < 2 || steps * D + 1 !== seq.length) {
    throw new Error(`Invalid seq_v1 length ${seq.length} for GRU input_size=${D}`);
  }
  const dur = seq[seq.length - 1];
  const { w_ih, w_hh, b_ih, b_hh } = model.gru;

  const h = new Float64Array(H);
  const hSum = new Float64Array(H);
  const hMax = new Float64Array(H);
  hMax.fill(-Infinity);
  const gIh = new Float64Array(H3);
  const gHh = new Float64Array(H3);

  for (let t = 0; t < steps; t++) {
    const offset = t * D;
    for (let j = 0; j < H3; j++) {
      gIh[j] = b_ih[j];
      gHh[j] = b_hh[j];
    }
    for (let i = 0; i < D; i++) {
      const xi = seq[offset + i];
      if (xi === 0) continue;
      const row = w_ih[i];
      for (let j = 0; j < H3; j++) gIh[j] += xi * row[j];
    }
    for (let i = 0; i < H; i++) {
      const hi = h[i];
      if (hi === 0) continue;
      const row = w_hh[i];
      for (let j = 0; j < H3; j++) gHh[j] += hi * row[j];
    }
    for (let j = 0; j < H; j++) {
      const r = sigmoid(gIh[j] + gHh[j]);
      const z = sigmoid(gIh[H + j] + gHh[H + j]);
      const n = Math.tanh(gIh[H2 + j] + r * gHh[H2 + j]);
      const hj = (1 - z) * n + z * h[j];
      h[j] = hj;
      hSum[j] += hj;
      if (hj > hMax[j]) hMax[j] = hj;
    }
  }

  const pooled = new Array<number>(3 * H + 1);
  for (let j = 0; j < H; j++) {
    pooled[j] = h[j];
    pooled[H + j] = hSum[j] / steps;
    pooled[H2 + j] = hMax[j];
  }
  pooled[H3] = dur;

  return mlpForward({ format: 'visualingo-mlp-v1', labels: model.labels, layers: model.layers }, pooled);
}

function topPredictionFromProbs(
  labels: string[],
  probs: number[],
  minConfidence: number,
  minMargin: number,
): SeqPrediction {
  let b1 = 0;
  let b2 = -1;
  for (let k = 1; k < probs.length; k++) {
    if (probs[k] > probs[b1]) {
      b2 = b1;
      b1 = k;
    } else if (b2 < 0 || probs[k] > probs[b2]) {
      b2 = k;
    }
  }
  const confidence = probs[b1];
  const margin = confidence - (b2 >= 0 ? probs[b2] : 0);
  // Labels starting with '_' (e.g. '_none') are background / "not a sign" classes.
  const isBackground = labels[b1].startsWith('_');
  const ok = !isBackground && confidence >= minConfidence && margin >= minMargin;
  return { label: ok ? labels[b1] : null, confidence, best: labels[b1], margin };
}

export function createSequenceRecognizer(
  model: unknown,
  opts: { minConfidence?: number; minMargin?: number } = {},
): SequenceRecognizer {
  const minConfidence = opts.minConfidence ?? 0.6;
  const minMargin = opts.minMargin ?? 0.2;

  if (isUsableGruModel(model)) {
    const labels = model.labels;
    const frames = model.frames ?? SEQ_FRAMES;
    return {
      available: true,
      frames,
      labels: new Set(labels),
      kind: 'gru',
      predict(seq) {
        const probs = gruForward(model, seq);
        return topPredictionFromProbs(labels, probs, minConfidence, minMargin);
      },
    };
  }

  if (isUsableSeqModel(model)) {
    const labels = model.labels;
    const frames = model.frames ?? SEQ_FRAMES;
    return {
      available: true,
      frames,
      labels: new Set(labels),
      kind: 'mlp',
      predict(seq) {
        const probs = mlpForward({ format: 'visualingo-mlp-v1', labels, layers: model.layers }, seq);
        return topPredictionFromProbs(labels, probs, minConfidence, minMargin);
      },
    };
  }

  return {
    available: false,
    frames: SEQ_FRAMES,
    labels: new Set(),
    kind: 'none',
    predict: () => ({ label: null, confidence: 0, best: null, margin: 0 }),
  };
}
