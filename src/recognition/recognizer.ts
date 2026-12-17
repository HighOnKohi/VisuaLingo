/**
 * Hand-sign recognition (runs fully on-device / in-browser).
 *
 * MediaPipe HandLandmarker -> 21 landmarks -> `landmarks_v1` features -> classifier.
 * Classifier = trained MLP exported by ml/train.py (assets/models/<lang>.json) or,
 * if no model is installed yet, a rule-based "starter" classifier for common static handshapes.
 *
 * IMPORTANT: `landmarksV1` must stay identical to ml/visualingo_ml/features.py.
 */

export interface Landmark {
  x: number;
  y: number;
  z: number;
}

export interface MlpLayer {
  weights: number[][]; // [in][out]
  bias: number[];
  activation: 'relu' | 'softmax';
}

export interface MlpModel {
  format: 'visualingo-mlp-v1';
  language?: string;
  features?: 'landmarks_v1';
  labels: string[];
  layers: MlpLayer[];
  metrics?: Record<string, unknown>;
}

export interface Prediction {
  /** Best label among the allowed set, or null if nothing matches confidently. */
  label: string | null;
  confidence: number;
  /** Labels considered a match (heuristic may return several equivalent shapes, e.g. "V" and "2"). */
  matches: string[];
  /** Probability gap between top-1 and top-2 allowed classes (in [0..1]). */
  margin?: number;
}

export function landmarksV1(points: Landmark[], handedness: string): number[] {
  const flip = handedness === 'Left' ? -1 : 1;
  const pts = points.map((p) => [p.x * flip, p.y, p.z]);
  const [wx, wy, wz] = pts[0];
  const rel = pts.map(([x, y, z]) => [x - wx, y - wy, z - wz]);
  let s = 0;
  for (const [x, y, z] of rel) s = Math.max(s, Math.sqrt(x * x + y * y + z * z));
  const out: number[] = [];
  for (const [x, y, z] of rel) {
    out.push(s > 0 ? x / s : x, s > 0 ? y / s : y, s > 0 ? z / s : z);
  }
  return out;
}

export function isUsableModel(m: unknown): m is MlpModel {
  const model = m as MlpModel | null;
  return !!model && model.format === 'visualingo-mlp-v1' && model.labels?.length > 0 && model.layers?.length > 0;
}

export function mlpForward(model: MlpModel, x: number[]): number[] {
  let a = x;
  for (const layer of model.layers) {
    const out = layer.bias.slice();
    for (let i = 0; i < a.length; i++) {
      const ai = a[i];
      if (ai === 0) continue;
      const row = layer.weights[i];
      for (let j = 0; j < out.length; j++) out[j] += ai * row[j];
    }
    if (layer.activation === 'relu') {
      for (let j = 0; j < out.length; j++) if (out[j] < 0) out[j] = 0;
    } else {
      const max = Math.max(...out);
      let sum = 0;
      for (let j = 0; j < out.length; j++) {
        out[j] = Math.exp(out[j] - max);
        sum += out[j];
      }
      for (let j = 0; j < out.length; j++) out[j] /= sum;
    }
    a = out;
  }
  return a;
}

// ---------------------------------------------------------------------------
// Starter rule-based classifier (works without any trained model)
// ---------------------------------------------------------------------------
type V3 = [number, number, number];
const pt = (f: number[], i: number): V3 => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]];
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const angle = (a: V3, b: V3) => {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return (Math.acos(Math.max(-1, Math.min(1, dot / (Math.hypot(...a) * Math.hypot(...b) || 1)))) * 180) / Math.PI;
};

/** [shape, labels] — pattern over [thumbOut, index, middle, ring, pinky]; '*' = any. */
const PATTERNS: { thumb: boolean | '*'; fingers: [number, number, number, number]; spread?: boolean; labels: string[] }[] = [
  { thumb: true, fingers: [1, 1, 1, 1], labels: ['5'] },
  { thumb: false, fingers: [1, 1, 1, 1], labels: ['B', '4'] },
  { thumb: true, fingers: [1, 0, 0, 0], labels: ['L'] },
  { thumb: false, fingers: [1, 0, 0, 0], labels: ['D', '1'] },
  { thumb: true, fingers: [1, 1, 0, 0], labels: ['3'] },
  { thumb: false, fingers: [1, 1, 0, 0], spread: false, labels: ['U'] },
  { thumb: false, fingers: [1, 1, 0, 0], spread: true, labels: ['V', '2'] },
  { thumb: '*', fingers: [1, 1, 1, 0], labels: ['W', '6'] },
  { thumb: false, fingers: [0, 0, 0, 1], labels: ['I'] },
  { thumb: true, fingers: [0, 0, 0, 1], labels: ['Y'] },
  { thumb: true, fingers: [1, 0, 0, 1], labels: ['i-love-you'] },
  { thumb: '*', fingers: [0, 1, 1, 1], labels: ['F', '9'] },
  { thumb: '*', fingers: [1, 1, 0, 1], labels: ['7'] },
  { thumb: '*', fingers: [1, 0, 1, 1], labels: ['8'] },
];

export const HEURISTIC_LABELS = new Set([...PATTERNS.flatMap((p) => p.labels), 'A', 'S']);

export function heuristicClassify(f: number[]): string[] {
  const wrist = pt(f, 0);
  const extended = [
    [8, 6],
    [12, 10],
    [16, 14],
    [20, 18],
  ].map(([tip, pip]) => (dist(pt(f, tip), wrist) > dist(pt(f, pip), wrist) * 1.12 ? 1 : 0)) as [number, number, number, number];

  const palmWidth = dist(pt(f, 5), pt(f, 17)) || 1;
  const thumbReach = dist(pt(f, 4), pt(f, 17)) / palmWidth;
  const thumbOut = thumbReach > 1.35;

  if (extended.every((e) => e === 0)) {
    return [thumbReach > 1.0 ? 'A' : 'S'];
  }

  const spread = angle(sub(pt(f, 8), pt(f, 5)), sub(pt(f, 12), pt(f, 9))) > 12;
  for (const p of PATTERNS) {
    if (p.fingers.some((v, i) => v !== extended[i])) continue;
    if (p.thumb !== '*' && p.thumb !== thumbOut) continue;
    if (p.spread !== undefined && p.spread !== spread) continue;
    return p.labels;
  }
  return [];
}

// ---------------------------------------------------------------------------
// Unified recognizer
// ---------------------------------------------------------------------------
export interface Recognizer {
  source: 'model' | 'starter';
  labels: Set<string>;
  predict(features: number[], allowed?: string[] | null): Prediction;
}

export function createRecognizer(model: unknown): Recognizer {
  if (isUsableModel(model)) {
    const labels = model.labels;
    const modelLabelSet = new Set(labels);
    // Preserve non-letter starter shapes (numbers 1-9 and 'i-love-you') when a trained
    // static alphabet model does not include those classes, without ever falling back to
    // heuristic rules for letters A-Z.
    const extraStarter = new Set(
      Array.from(HEURISTIC_LABELS).filter((l) => !modelLabelSet.has(l) && !/^[A-Z]$/.test(l)),
    );
    const combinedLabels = new Set([...labels, ...extraStarter]);
    return {
      source: 'model',
      labels: combinedLabels,
      predict(features, allowed) {
        const allowSet = allowed && allowed.length ? new Set(allowed) : null;
        let hasModelCandidate = !allowSet;
        if (allowSet) {
          for (const l of allowSet) {
            if (modelLabelSet.has(l)) {
              hasModelCandidate = true;
              break;
            }
          }
        }
        if (hasModelCandidate) {
          const probs = mlpForward(model, features);
          let total = 0;
          let best = -1;
          let secondBest = -1;
          for (let k = 0; k < probs.length; k++) {
            if (allowSet && !allowSet.has(labels[k])) continue;
            total += probs[k];
            if (best < 0 || probs[k] > probs[best]) {
              secondBest = best;
              best = k;
            } else if (secondBest < 0 || probs[k] > probs[secondBest]) {
              secondBest = k;
            }
          }
          if (best >= 0) {
            // Confidence is relative within the allowed set, damped by absolute probability and
            // narrow top-1/top-2 margins so confusable handshapes (e.g. M/N/S/T) do not flicker.
            const rawConfidence = Math.sqrt((probs[best] / (total || 1)) * probs[best]);
            const margin =
              secondBest >= 0 ? Math.max(0, probs[best] - probs[secondBest]) / (total || 1) : 1;
            const confidence = margin < 0.08 ? rawConfidence * 0.85 : rawConfidence;
            const label = confidence >= 0.5 ? labels[best] : null;
            if (label) {
              return { label, confidence, matches: [label], margin };
            }
          }
        }
        // Only fall back to non-letter starter shapes when explicitly requested in `allowed`
        if (allowSet && extraStarter.size > 0) {
          const fallbackMatches = heuristicClassify(features).filter(
            (m) => extraStarter.has(m) && allowSet.has(m),
          );
          if (fallbackMatches.length > 0) {
            return { label: fallbackMatches[0], confidence: 0.8, matches: fallbackMatches };
          }
        }
        return { label: null, confidence: 0, matches: [] };
      },
    };
  }
  return {
    source: 'starter',
    labels: HEURISTIC_LABELS,
    predict(features, allowed) {
      let matches = heuristicClassify(features);
      if (allowed && allowed.length) matches = matches.filter((m) => allowed.includes(m));
      return { label: matches[0] ?? null, confidence: matches.length ? 0.8 : 0, matches };
    },
  };
}

/** Majority vote over recent frames to avoid flicker. */
export class PredictionSmoother {
  private history: (string | null)[] = [];
  private size: number;
  constructor(size = 6) {
    this.size = size;
  }
  push(label: string | null): string | null {
    this.history.push(label);
    if (this.history.length > this.size) this.history.shift();
    const counts = new Map<string, number>();
    for (const l of this.history) if (l) counts.set(l, (counts.get(l) ?? 0) + 1);
    let best: string | null = null;
    let bestN = 0;
    counts.forEach((n, l) => {
      if (n > bestN) {
        best = l;
        bestN = n;
      }
    });
    return bestN >= Math.ceil(this.size / 2) ? best : null;
  }
  reset() {
    this.history = [];
  }
}
