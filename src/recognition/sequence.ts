/**
 * Dynamic (movement) sign recognition — `seq_v1` features + `visualingo-seq-v1` model.
 *
 * Pipeline per completed motion segment:
 *   frames (1–2 hands, unmirrored MediaPipe landmarks)
 *     -> frameVectorV1()  (67 floats / frame)
 *     -> sequenceV1()     (normalize trajectory, resample to SEQ_FRAMES, + duration) = 805 floats
 *     -> mlpForward()     (same JSON layer format as visualingo-mlp-v1)
 *
 * IMPORTANT: must stay logically identical to ml/visualingo_ml/sequence.py.
 * Verified by `npm run test:core` (Python <-> TS parity when ml/.venv exists).
 */
import { landmarksV1, mlpForward, type Landmark, type MlpLayer } from './recognizer';

export const SEQ_FEATURE_SET = 'seq_v1';
export const SEQ_FORMAT = 'visualingo-seq-v1';
export const SEQ_FRAMES = 12;
/** Landmarks kept per hand for the shape part (wrist is always 0 after centering, so dropped). */
export const SEQ_POINTS = [2, 4, 5, 8, 9, 12, 13, 16, 17, 20] as const;
export const SHAPE_DIM = SEQ_POINTS.length * 3; // 30
export const FRAME_DIM = SHAPE_DIM + 3 + 1 + SHAPE_DIM + 3; // 67
export const SEQ_DIM = SEQ_FRAMES * FRAME_DIM + 1; // 805
export const MAX_DURATION_MS = 4000;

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
 * linearly resample to SEQ_FRAMES, append clipped duration. Returns null for < 2 usable frames.
 */
export function sequenceV1(rawFrames: number[][], durationMs: number): number[] | null {
  const frames = rawFrames.filter((f) => f && f.length === FRAME_DIM);
  const n = frames.length;
  if (n < 2) return null;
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
  for (let k = 0; k < SEQ_FRAMES; k++) {
    const pos = (k * (n - 1)) / (SEQ_FRAMES - 1);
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

// ---------------------------------------------------------------------------
// Motion segmentation: idle -> moving -> idle produces one candidate sign segment.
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
  minMs: number;
  maxMs: number;
  /** Frames kept from just before motion started. */
  preRoll: number;
}

export const DEFAULT_SEGMENTER: SegmenterOptions = {
  startSpeed: 1.2,
  stopSpeed: 0.5,
  startFrames: 2,
  stopMs: 260,
  minMs: 300,
  maxMs: 2600,
  preRoll: 4,
};

export interface Segment {
  frames: number[][];
  durationMs: number;
}

interface Timed {
  t: number;
  v: number[];
}

/** Speed of the primary wrist between two raw frame vectors, in hand-scales per second. */
export function frameSpeed(prev: Timed, cur: Timed): number {
  const dt = (cur.t - prev.t) / 1000;
  if (dt <= 0) return 0;
  const s = (prev.v[A_POS + 2] + cur.v[A_POS + 2]) / 2 || 1;
  const dx = cur.v[A_POS] - prev.v[A_POS];
  const dy = cur.v[A_POS + 1] - prev.v[A_POS + 1];
  return Math.hypot(dx, dy) / s / dt;
}

export class MotionSegmenter {
  private opts: SegmenterOptions;
  private history: Timed[] = [];
  private active: Timed[] | null = null;
  private fastCount = 0;
  private restSince: number | null = null;
  private last: Timed | null = null;

  constructor(opts: Partial<SegmenterOptions> = {}) {
    this.opts = { ...DEFAULT_SEGMENTER, ...opts };
  }

  get isMoving(): boolean {
    return this.active !== null;
  }

  /** Feed a frame (null = no hand). Returns a finished segment when one closes. */
  push(t: number, vec: number[] | null): Segment | null {
    if (!vec) {
      const seg = this.finish();
      this.reset();
      return seg;
    }
    const cur = { t, v: vec };
    const speed = this.last ? frameSpeed(this.last, cur) : 0;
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
      const seg = this.finish();
      this.active = null;
      this.fastCount = 0;
      this.restSince = null;
      return seg;
    }
    return null;
  }

  private finish(): Segment | null {
    if (!this.active || this.active.length < 3) return null;
    const durationMs = this.active[this.active.length - 1].t - this.active[0].t;
    if (durationMs < this.opts.minMs) return null;
    return { frames: this.active.map((f) => f.v), durationMs };
  }

  reset(): void {
    this.history = [];
    this.active = null;
    this.fastCount = 0;
    this.restSince = null;
    this.last = null;
  }
}

// ---------------------------------------------------------------------------
// Sequence model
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

export interface SeqPrediction {
  label: string | null;
  confidence: number;
  /** Best label even if below threshold (for debugging / "did you mean"). */
  best: string | null;
  margin: number;
}

export interface SequenceRecognizer {
  available: boolean;
  labels: Set<string>;
  predict(seq: number[]): SeqPrediction;
}

export function isUsableSeqModel(m: unknown): m is SeqModel {
  const model = m as SeqModel | null;
  return (
    !!model &&
    model.format === SEQ_FORMAT &&
    (model.frames ?? SEQ_FRAMES) === SEQ_FRAMES &&
    model.labels?.length > 0 &&
    model.layers?.length > 0 &&
    model.layers[0].weights.length === SEQ_DIM
  );
}

export function createSequenceRecognizer(
  model: unknown,
  opts: { minConfidence?: number; minMargin?: number } = {},
): SequenceRecognizer {
  const minConfidence = opts.minConfidence ?? 0.6;
  const minMargin = opts.minMargin ?? 0.2;
  if (!isUsableSeqModel(model)) {
    return {
      available: false,
      labels: new Set(),
      predict: () => ({ label: null, confidence: 0, best: null, margin: 0 }),
    };
  }
  const labels = model.labels;
  return {
    available: true,
    labels: new Set(labels),
    predict(seq) {
      const probs = mlpForward({ format: 'visualingo-mlp-v1', labels, layers: model.layers }, seq);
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
    },
  };
}
