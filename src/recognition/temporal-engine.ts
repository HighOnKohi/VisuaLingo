/**
 * Unified 8-state temporal recognition engine isolating static handshapes, dynamic
 * movement signs, and multi-sign phrase sequences.
 *
 * States:
 *   IDLE -> HAND_DETECTED -> MOVEMENT_STARTED -> COLLECTING_SEQUENCE
 *        -> MOVEMENT_ENDED -> CLASSIFYING -> CONFIRMED -> COOLDOWN -> HAND_DETECTED/IDLE
 *
 * Guarantees:
 *  - Mode isolation: Alphabet mode NEVER emits words/phrases; Word and Phrase modes NEVER
 *    emit stray single letters/digits (e.g. 'A', 'S', 'B', '5') before/during/after signs.
 *  - Stillness gating: Static classification ONLY runs in HAND_DETECTED when the hand is
 *    steady (low speed) and outside post-sign cooldown.
 *  - Tracking-dropout resilience: Brief landmark drops (<= 220 ms) bridge cleanly without
 *    breaking a dynamic gesture or resetting a static hold.
 *  - Incomplete gestures & tiny jitter abort silently instead of forcing false predictions.
 *  - Pure TypeScript with dependency-injected classifiers so it is 100% testable in Node.
 */
import type { SignLanguage } from '../lib/types';
import {
  filterStaticLabelsForMode,
  isDynamicLabelAllowedInMode,
  MODE_CONFIGS,
  type RecognitionMode,
} from './modes';
import { landmarksV1, type Landmark, type Recognizer } from './recognizer';
import {
  DEFAULT_SEGMENTER,
  frameSpeed,
  frameVectorV1,
  hasDeliberateMotion,
  orderHands,
  segmentMotionStats,
  type HandObservation,
  type Segment,
  type SegmenterOptions,
  type SeqPrediction,
} from './sequence';

export type EngineState =
  | 'IDLE'
  | 'HAND_DETECTED'
  | 'MOVEMENT_STARTED'
  | 'COLLECTING_SEQUENCE'
  | 'MOVEMENT_ENDED'
  | 'CLASSIFYING'
  | 'CONFIRMED'
  | 'COOLDOWN';

export interface DynamicClassifierFn {
  source: 'model' | 'starter' | 'none';
  labels: string[];
  classify(segment: Segment): SeqPrediction;
}

export interface RecognitionEvent {
  kind: 'static' | 'dynamic' | 'uncertain';
  label: string | null;
  confidence: number;
  source: 'model' | 'starter' | 'none';
  handCount: number;
  at: number;
}

export interface EngineTickOutput {
  state: EngineState;
  mode: RecognitionMode;
  handCount: number;
  isMoving: boolean;
  /** Current normalized hand speed (hand-scales/sec). */
  motionSpeed: number;
  /** Active temporal buffer length while collecting a dynamic gesture (or pre-roll size). */
  bufferFrames: number;
  /** Currently arbitrated recognition branch for this frame. */
  activePath: 'idle' | 'static' | 'dynamic';
  /** Best current confidence score in [0..1] (live static or last confirmed/smooth confidence). */
  confidence: number;
  /** Currently previewed static label while steady (null during movement/cooldown/modes that block it). */
  liveStaticLabel: string | null;
  liveStaticConfidence: number;
  liveStaticMatches: string[];
  /** Static hold progress (0..1) when steadily holding a valid sign. */
  holdProgress: number;
  /** Emitted once when a sign is confirmed or when a deliberate motion is unrecognized. */
  event: RecognitionEvent | null;
}

export interface TemporalEngineOptions {
  language: SignLanguage;
  mode: RecognitionMode;
  staticRecognizer: Recognizer;
  dynamicClassifier: DynamicClassifierFn;
  allowedLabels?: string[] | null;
  /** Target sign in practice/quiz mode (enables target-specific hold tracking). */
  targetLabel?: string | null;
  /** Frames a hand must be present before transitioning IDLE -> HAND_DETECTED. */
  presenceFrames?: number;
  /** Max normalized wrist speed allowed for static classification (scales/sec). */
  staticMaxSpeed?: number;
  /** Override static hold duration (ms). */
  staticHoldMs?: number;
  /** Override post-sign cooldown (ms). */
  cooldownMs?: number;
  /** EMA smoothing factor for landmarks (0..1; higher = less lag, lower = smoother). */
  landmarkEmaAlpha?: number;
  /** Segmenter overrides. */
  segmenter?: Partial<SegmenterOptions>;
}

/**
 * Confidence-weighted rolling smoother with mild hysteresis to prevent flickering
 * between neighboring static handshapes.
 */
export class WeightedPredictionSmoother {
  private window: { label: string | null; weight: number; rawConf: number }[] = [];
  private size: number;
  private current: string | null = null;

  constructor(size = 6) {
    this.size = size;
  }

  push(
    label: string | null,
    confidence: number,
    margin = 1,
  ): { label: string | null; confidence: number } {
    const marginScale = 0.72 + 0.28 * Math.min(1, Math.max(0, margin) * 3);
    const weight = label ? Math.max(0.1, confidence) * marginScale : 0.32;
    this.window.push({ label, weight, rawConf: label ? confidence : 0 });
    if (this.window.length > this.size) this.window.shift();

    const scores = new Map<string, { total: number; confSum: number; count: number }>();
    let totalWeight = 0;
    for (const entry of this.window) {
      totalWeight += entry.weight;
      if (!entry.label) continue;
      const prev = scores.get(entry.label) ?? { total: 0, confSum: 0, count: 0 };
      prev.total += entry.weight;
      prev.confSum += entry.rawConf;
      prev.count += 1;
      scores.set(entry.label, prev);
    }

    let bestLabel: string | null = null;
    let bestScore = 0;
    let bestCount = 0;
    scores.forEach((v, k) => {
      // Hysteresis bonus (+15%) for the active label stabilizes boundary frames.
      const adj = k === this.current ? v.total * 1.15 : v.total;
      if (adj > bestScore) {
        bestScore = adj;
        bestLabel = k;
        bestCount = v.count;
      }
    });

    const minFrames = Math.max(2, Math.ceil(this.size * 0.45));
    if (bestLabel && bestCount >= minFrames && bestScore / (totalWeight || 1) >= 0.48) {
      this.current = bestLabel;
      const raw = scores.get(bestLabel)!;
      return { label: bestLabel, confidence: Math.min(1, raw.confSum / raw.count) };
    }
    this.current = null;
    return { label: null, confidence: 0 };
  }

  reset(): void {
    this.window = [];
    this.current = null;
  }
}

interface TimedFrame {
  t: number;
  v: number[];
}

function smoothLandmarks(prev: Landmark[] | null, cur: Landmark[], alpha: number): Landmark[] {
  if (!prev || prev.length !== cur.length) return cur;
  const inv = 1 - alpha;
  return cur.map((p, i) => ({
    x: prev[i].x * inv + p.x * alpha,
    y: prev[i].y * inv + p.y * alpha,
    z: prev[i].z * inv + p.z * alpha,
  }));
}

export class TemporalRecognitionEngine {
  private language: SignLanguage;
  private mode: RecognitionMode;
  private staticRec: Recognizer;
  private dynamicCls: DynamicClassifierFn;
  private allowedLabels: string[] | null;
  private targetLabel: string | null;

  private presenceFrames: number;
  private staticMaxSpeed: number;
  private staticHoldMs: number;
  private cooldownMs: number;
  private emaAlpha: number;
  private segOpts: SegmenterOptions;

  private state: EngineState = 'IDLE';
  private presenceCount = 0;
  private dropoutSince: number | null = null;
  private smoothedPrimary: Landmark[] | null = null;
  private smoothedSecondary: Landmark[] | null = null;

  // Dynamic collection state
  private preRoll: TimedFrame[] = [];
  private activeSeq: TimedFrame[] = [];
  private fastFrames = 0;
  private restSince: number | null = null;
  private lastTimed: TimedFrame | null = null;

  // Static hold state
  private smoother = new WeightedPredictionSmoother(6);
  private staticCandidate: string | null = null;
  private staticCandidateSince = 0;
  private staticLockedLabel: string | null = null;
  private staticLastConf = 0;
  private handEnteredAt = 0;
  private lastMotionAt = 0;
  private staticSettleMs = 150;

  // Cooldown state
  private cooldownUntil = 0;
  private lastConfirmedLabel: string | null = null;
  private lastConfirmedAt = 0;

  constructor(opts: TemporalEngineOptions) {
    this.language = opts.language;
    this.mode = opts.mode;
    this.staticRec = opts.staticRecognizer;
    this.dynamicCls = opts.dynamicClassifier;
    this.allowedLabels = opts.allowedLabels ?? null;
    this.targetLabel = opts.targetLabel ?? null;

    const cfg = MODE_CONFIGS[opts.mode];
    this.presenceFrames = opts.presenceFrames ?? 3;
    this.staticMaxSpeed = opts.staticMaxSpeed ?? (opts.mode === 'static' ? 2.4 : 0.65);
    this.staticHoldMs = opts.staticHoldMs ?? cfg.staticHoldMs;
    this.cooldownMs = opts.cooldownMs ?? cfg.cooldownMs;
    this.emaAlpha = opts.landmarkEmaAlpha ?? 0.65;
    this.segOpts = { ...DEFAULT_SEGMENTER, ...(opts.segmenter ?? {}) };
  }

  private tickResult(
    partial: Omit<EngineTickOutput, 'mode' | 'motionSpeed' | 'bufferFrames' | 'activePath' | 'confidence'>,
    extra?: { motionSpeed?: number; bufferFrames?: number; activePath?: EngineTickOutput['activePath']; confidence?: number },
  ): EngineTickOutput {
    const activePath: EngineTickOutput['activePath'] =
      extra?.activePath ??
      (partial.isMoving
        ? 'dynamic'
        : partial.liveStaticLabel || partial.event?.kind === 'static'
          ? 'static'
          : 'idle');
    const confidence =
      extra?.confidence ??
      partial.event?.confidence ??
      partial.liveStaticConfidence ??
      0;
    return {
      ...partial,
      mode: this.mode,
      motionSpeed: extra?.motionSpeed ?? 0,
      bufferFrames: extra?.bufferFrames ?? (this.activeSeq.length || this.preRoll.length),
      activePath,
      confidence,
    };
  }

  getState(): EngineState {
    return this.state;
  }

  getMode(): RecognitionMode {
    return this.mode;
  }

  configure(patch: Partial<TemporalEngineOptions>): void {
    const modeChanged = patch.mode !== undefined && patch.mode !== this.mode;
    const langChanged = patch.language !== undefined && patch.language !== this.language;
    const targetChanged = patch.targetLabel !== undefined && patch.targetLabel !== this.targetLabel;

    if (patch.language !== undefined) this.language = patch.language;
    if (patch.mode !== undefined) {
      this.mode = patch.mode;
      const cfg = MODE_CONFIGS[patch.mode];
      this.staticHoldMs = patch.staticHoldMs ?? cfg.staticHoldMs;
      this.cooldownMs = patch.cooldownMs ?? cfg.cooldownMs;
      if (patch.staticMaxSpeed === undefined) {
        this.staticMaxSpeed = patch.mode === 'static' ? 2.4 : 0.65;
      }
    }
    if (patch.staticMaxSpeed !== undefined) this.staticMaxSpeed = patch.staticMaxSpeed;
    if (patch.staticRecognizer) this.staticRec = patch.staticRecognizer;
    if (patch.dynamicClassifier) this.dynamicCls = patch.dynamicClassifier;
    if (patch.allowedLabels !== undefined) this.allowedLabels = patch.allowedLabels ?? null;
    if (patch.targetLabel !== undefined) this.targetLabel = patch.targetLabel ?? null;
    if (patch.staticHoldMs !== undefined) this.staticHoldMs = patch.staticHoldMs;
    if (patch.cooldownMs !== undefined) this.cooldownMs = patch.cooldownMs;

    if (modeChanged || langChanged || targetChanged) {
      this.reset();
    }
  }

  reset(): void {
    this.state = 'IDLE';
    this.presenceCount = 0;
    this.dropoutSince = null;
    this.smoothedPrimary = null;
    this.smoothedSecondary = null;
    this.preRoll = [];
    this.activeSeq = [];
    this.fastFrames = 0;
    this.restSince = null;
    this.lastTimed = null;
    this.smoother.reset();
    this.staticCandidate = null;
    this.staticCandidateSince = 0;
    this.staticLockedLabel = null;
    this.staticLastConf = 0;
    this.handEnteredAt = 0;
    this.lastMotionAt = 0;
    this.cooldownUntil = 0;
    this.lastConfirmedLabel = null;
    this.lastConfirmedAt = 0;
  }

  private clearStaticHold(clearLock = true): void {
    this.smoother.reset();
    this.staticCandidate = null;
    this.staticCandidateSince = 0;
    this.staticLastConf = 0;
    if (clearLock) this.staticLockedLabel = null;
  }

  private dynamicEnabled(): boolean {
    const cfg = MODE_CONFIGS[this.mode];
    if (!cfg.allowDynamic) return false;
    if (this.dynamicCls.source === 'none') return false;
    // In practice mode targeting a strictly static label (like 'A' or '5'), disable dynamic
    // so moving the hand into frame never produces distracting dynamic events.
    if (this.mode === 'practice' && this.targetLabel && !this.dynamicCls.labels.includes(this.targetLabel)) {
      return false;
    }
    return true;
  }

  private staticAllowedLabels(): string[] {
    const cfg = MODE_CONFIGS[this.mode];
    if (!cfg.allowStatic) return [];
    // In practice mode targeting a dynamic-only sign (like 'help' or 'hello'), suppress static letters.
    if (
      this.mode === 'practice' &&
      this.targetLabel &&
      this.dynamicCls.labels.includes(this.targetLabel) &&
      !this.staticRec.labels.has(this.targetLabel)
    ) {
      return [];
    }
    return filterStaticLabelsForMode(this.mode, this.staticRec.labels, this.allowedLabels);
  }

  private classifyActiveSequence(
    t: number,
    dueToDropout: boolean,
    handCount: number,
  ): RecognitionEvent | null {
    const frames = this.activeSeq.map((f) => f.v);
    const timestamps = this.activeSeq.map((f) => f.t);
    const durationMs =
      this.activeSeq.length >= 2
        ? this.activeSeq[this.activeSeq.length - 1].t - this.activeSeq[0].t
        : 0;
    this.activeSeq = [];
    this.fastFrames = 0;
    this.restSince = null;
    this.lastMotionAt = t;

    const minReqMs = dueToDropout ? Math.max(this.segOpts.minMs, 480) : this.segOpts.minMs;
    if (frames.length < this.segOpts.minFrames || durationMs < minReqMs) {
      // Incomplete gesture or brief glitch -> abort cleanly without false uncertain/label event
      return null;
    }

    const stats = segmentMotionStats(frames);
    if (!hasDeliberateMotion(stats, this.segOpts.minPath)) {
      // Micro-jitter / non-sign repositioning -> ignore silently
      return null;
    }

    this.state = 'CLASSIFYING';
    const pred = this.dynamicCls.classify({ frames, timestamps, durationMs });

    if (
      pred.label &&
      isDynamicLabelAllowedInMode(this.mode, pred.label, this.allowedLabels)
    ) {
      // Duplicate suppression across tight repeats
      if (this.lastConfirmedLabel === pred.label && t - this.lastConfirmedAt < this.cooldownMs) {
        this.state = 'COOLDOWN';
        this.cooldownUntil = Math.max(this.cooldownUntil, t + this.cooldownMs * 0.5);
        return null;
      }
      this.state = 'CONFIRMED';
      this.lastConfirmedLabel = pred.label;
      this.lastConfirmedAt = t;
      this.cooldownUntil = t + this.cooldownMs;
      this.clearStaticHold(true);
      return {
        kind: 'dynamic',
        label: pred.label,
        confidence: pred.confidence,
        source: this.dynamicCls.source,
        handCount,
        at: t,
      };
    }

    // Deliberate substantial movement that matched no supported sign -> emit explicit uncertain
    // (skip uncertain noise on unexpected dropout of an incomplete gesture).
    if (dueToDropout) return null;

    this.cooldownUntil = t + Math.min(320, this.cooldownMs);
    this.clearStaticHold(true);
    return {
      kind: 'uncertain',
      label: null,
      confidence: pred.confidence,
      source: this.dynamicCls.source,
      handCount,
      at: t,
    };
  }

  /**
   * Process one camera frame (0, 1, or 2 unmirrored MediaPipe hands).
   * Pure and deterministic given `(t, observations)`.
   */
  tick(t: number, observations: HandObservation[]): EngineTickOutput {
    const validObs = observations.filter((h) => h.landmarks?.length === 21);
    const handCount = validObs.length;

    // -----------------------------------------------------------------------
    // 1. Handle missing hands / temporary tracking dropout
    // -----------------------------------------------------------------------
    if (handCount === 0) {
      if (this.dropoutSince === null) this.dropoutSince = t;
      const dropDuration = t - this.dropoutSince;

      if (this.state === 'MOVEMENT_STARTED' || this.state === 'COLLECTING_SEQUENCE') {
        if (dropDuration <= this.segOpts.maxDropoutMs) {
          // Bridge brief motion-blur tracking loss without terminating the sign!
          return this.tickResult({
            state: this.state,
            handCount: 0,
            isMoving: true,
            liveStaticLabel: null,
            liveStaticConfidence: 0,
            liveStaticMatches: [],
            holdProgress: 0,
            event: null,
          });
        }
        const ev = this.classifyActiveSequence(t, true, 0);
        this.smoothedPrimary = null;
        this.smoothedSecondary = null;
        this.presenceCount = 0;
        this.lastTimed = null;
        this.state = ev ? 'COOLDOWN' : 'IDLE';
        return this.tickResult({
          state: ev ? 'CONFIRMED' : 'IDLE',
          handCount: 0,
          isMoving: false,
          liveStaticLabel: null,
          liveStaticConfidence: 0,
          liveStaticMatches: [],
          holdProgress: 0,
          event: ev,
        });
      }

      // Tolerate <= 180 ms dropout during a static hold without resetting hold progress
      if (this.state === 'HAND_DETECTED' && dropDuration <= 180) {
        const pct =
          this.staticCandidate && this.staticCandidateSince > 0
            ? Math.min(1, (t - this.staticCandidateSince) / Math.max(1, this.staticHoldMs))
            : 0;
        return this.tickResult({
          state: 'HAND_DETECTED',
          handCount: 0,
          isMoving: false,
          liveStaticLabel: this.staticCandidate,
          liveStaticConfidence: this.staticLastConf,
          liveStaticMatches: this.staticCandidate ? [this.staticCandidate] : [],
          holdProgress: pct,
          event: null,
        });
      }

      // Full hand departure -> return cleanly to IDLE (and unlock static hold for next sign)
      this.presenceCount = 0;
      this.smoothedPrimary = null;
      this.smoothedSecondary = null;
      this.preRoll = [];
      this.fastFrames = 0;
      this.lastTimed = null;
      this.handEnteredAt = 0;
      this.lastMotionAt = 0;
      this.clearStaticHold(true);
      if (this.state !== 'COOLDOWN' || t >= this.cooldownUntil) {
        this.state = 'IDLE';
      }
      return this.tickResult({
        state: this.state,
        handCount: 0,
        isMoving: false,
        liveStaticLabel: null,
        liveStaticConfidence: 0,
        liveStaticMatches: [],
        holdProgress: 0,
        event: null,
      });
    }

    // -----------------------------------------------------------------------
    // 2. Hand(s) present: order, apply gentle EMA smoothing, compute wrist speed
    // -----------------------------------------------------------------------
    this.dropoutSince = null;
    const ordered = orderHands(validObs);
    if (!ordered.a) {
      return this.tickResult({
        state: this.state,
        handCount: 0,
        isMoving: false,
        liveStaticLabel: null,
        liveStaticConfidence: 0,
        liveStaticMatches: [],
        holdProgress: 0,
        event: null,
      });
    }

    this.smoothedPrimary = smoothLandmarks(this.smoothedPrimary, ordered.a.landmarks, this.emaAlpha);
    const primaryObs: HandObservation = {
      landmarks: this.smoothedPrimary,
      handedness: ordered.a.handedness,
    };
    const smoothedObs: HandObservation[] = [primaryObs];
    if (ordered.b) {
      this.smoothedSecondary = smoothLandmarks(this.smoothedSecondary, ordered.b.landmarks, this.emaAlpha);
      smoothedObs.push({ landmarks: this.smoothedSecondary, handedness: ordered.b.handedness });
    } else {
      this.smoothedSecondary = null;
    }

    const frameVec = frameVectorV1(smoothedObs);
    const curTimed: TimedFrame | null = frameVec ? { t, v: frameVec } : null;
    const speed = curTimed && this.lastTimed ? frameSpeed(this.lastTimed, curTimed) : 0;
    if (curTimed) this.lastTimed = curTimed;
    if (speed >= 0.52) {
      this.lastMotionAt = t;
    }

    // -----------------------------------------------------------------------
    // 3. Cooldown gate (prevents lowering hand from triggering duplicates/letters)
    // -----------------------------------------------------------------------
    if (this.state === 'CONFIRMED') {
      this.state = 'COOLDOWN';
    }
    if (this.state === 'COOLDOWN') {
      if (t < this.cooldownUntil) {
        if (curTimed && this.dynamicEnabled()) {
          this.preRoll.push(curTimed);
          if (this.preRoll.length > this.segOpts.preRoll) this.preRoll.shift();
        }
        return this.tickResult(
          {
            state: 'COOLDOWN',
            handCount,
            isMoving: false,
            liveStaticLabel: null,
            liveStaticConfidence: 0,
            liveStaticMatches: [],
            holdProgress: 0,
            event: null,
          },
          { motionSpeed: speed, activePath: 'idle' },
        );
      }
      // Cooldown finished -> transition to HAND_DETECTED without carrying stale fast frames
      this.state = 'HAND_DETECTED';
      this.fastFrames = 0;
      this.clearStaticHold(false);
    }

    // -----------------------------------------------------------------------
    // 4. IDLE -> HAND_DETECTED presence check (filters 1-frame glitches)
    // -----------------------------------------------------------------------
    let justEnteredHand = false;
    if (this.state === 'IDLE') {
      this.presenceCount += 1;
      if (curTimed && this.dynamicEnabled()) {
        this.preRoll.push(curTimed);
        if (this.preRoll.length > this.segOpts.preRoll) this.preRoll.shift();
      }
      if (this.presenceCount < this.presenceFrames) {
        return this.tickResult(
          {
            state: 'IDLE',
            handCount,
            isMoving: false,
            liveStaticLabel: null,
            liveStaticConfidence: 0,
            liveStaticMatches: [],
            holdProgress: 0,
            event: null,
          },
          { motionSpeed: speed, activePath: 'idle' },
        );
      }
      this.state = 'HAND_DETECTED';
      this.handEnteredAt = t;
      this.fastFrames = 0;
      justEnteredHand = true;
    }

    // -----------------------------------------------------------------------
    // 5. Active dynamic sequence states: MOVEMENT_STARTED / COLLECTING_SEQUENCE
    // -----------------------------------------------------------------------
    const dynOn = this.dynamicEnabled();
    if (dynOn && curTimed) {
      if (this.state === 'MOVEMENT_STARTED' || this.state === 'COLLECTING_SEQUENCE') {
        this.state = 'COLLECTING_SEQUENCE';
        this.activeSeq.push(curTimed);

        if (speed < this.segOpts.stopSpeed) {
          if (this.restSince === null) this.restSince = t;
        } else {
          this.restSince = null;
        }

        const span = t - this.activeSeq[0].t;
        const endedByRest = this.restSince !== null && t - this.restSince >= this.segOpts.stopMs;
        const endedByMax = span >= this.segOpts.maxMs;

        if (endedByRest || endedByMax) {
          this.state = 'MOVEMENT_ENDED';
          const ev = this.classifyActiveSequence(t, false, handCount);
          const reportedState: EngineState =
            ev && ev.kind === 'dynamic'
              ? 'CONFIRMED'
              : ev && ev.kind === 'uncertain'
                ? 'COOLDOWN'
                : 'HAND_DETECTED';
          this.state = ev ? 'COOLDOWN' : 'HAND_DETECTED';
          return this.tickResult(
            {
              state: reportedState,
              handCount,
              isMoving: false,
              liveStaticLabel: null,
              liveStaticConfidence: 0,
              liveStaticMatches: [],
              holdProgress: 0,
              event: ev,
            },
            { motionSpeed: speed, activePath: 'dynamic' },
          );
        }

        return this.tickResult(
          {
            state: 'COLLECTING_SEQUENCE',
            handCount,
            isMoving: true,
            liveStaticLabel: null,
            liveStaticConfidence: 0,
            liveStaticMatches: [],
            holdProgress: 0,
            event: null,
          },
          { motionSpeed: speed, activePath: 'dynamic' },
        );
      }

      // Check for motion onset while in HAND_DETECTED.
      // During the first 280ms after a hand enters frame, EMA landmark smoothing has a
      // brief velocity decay tail; require 2 extra fast frames so lifting a hand into
      // frame to hold a static pose never triggers a spurious `uncertain` dynamic segment.
      this.preRoll.push(curTimed);
      if (this.preRoll.length > this.segOpts.preRoll + this.segOpts.startFrames) {
        this.preRoll.shift();
      }
      const inEntryGrace = this.handEnteredAt > 0 && t - this.handEnteredAt < 280;
      const effStartSpeed = inEntryGrace ? this.segOpts.startSpeed * 1.15 : this.segOpts.startSpeed;
      const effStartFrames = inEntryGrace ? this.segOpts.startFrames + 2 : this.segOpts.startFrames;

      if (!justEnteredHand && speed >= effStartSpeed) {
        this.fastFrames += 1;
        // Clear any budding static candidate as soon as deliberate motion begins.
        if (this.mode === 'mixed') this.clearStaticHold(true);
        if (this.fastFrames >= effStartFrames) {
          this.state = 'MOVEMENT_STARTED';
          this.activeSeq = this.preRoll.slice();
          this.preRoll = [];
          this.restSince = null;
          // Immediately cancel any in-progress static hold so moving hands never emit letters!
          this.clearStaticHold(true);
          return this.tickResult(
            {
              state: 'MOVEMENT_STARTED',
              handCount,
              isMoving: true,
              liveStaticLabel: null,
              liveStaticConfidence: 0,
              liveStaticMatches: [],
              holdProgress: 0,
              event: null,
            },
            { motionSpeed: speed, activePath: 'dynamic' },
          );
        }
      } else {
        this.fastFrames = 0;
      }
    }

    // -----------------------------------------------------------------------
    // 6. Static classification (ONLY in HAND_DETECTED + still hand + mode-filtered labels)
    // -----------------------------------------------------------------------
    const allowedStatic = this.staticAllowedLabels();
    if (allowedStatic.length === 0) {
      return this.tickResult(
        {
          state: 'HAND_DETECTED',
          handCount,
          isMoving: false,
          liveStaticLabel: null,
          liveStaticConfidence: 0,
          liveStaticMatches: [],
          holdProgress: 0,
          event: null,
        },
        { motionSpeed: speed, activePath: dynOn ? 'dynamic' : 'idle' },
      );
    }

    // Mixed-mode motion arbitration: prevent a decelerating or just-starting movement sign
    // from leaking a stray static letter during the transition window.
    if (
      this.mode === 'mixed' &&
      (this.fastFrames > 0 || (this.lastMotionAt > 0 && t - this.lastMotionAt < this.staticSettleMs))
    ) {
      this.clearStaticHold(true);
      return this.tickResult(
        {
          state: 'HAND_DETECTED',
          handCount,
          isMoving: false,
          liveStaticLabel: null,
          liveStaticConfidence: 0,
          liveStaticMatches: [],
          holdProgress: 0,
          event: null,
        },
        { motionSpeed: speed, activePath: 'dynamic' },
      );
    }

    // Stillness gate: moving hands cannot trigger static signs in Mixed/Word/Alphabet modes.
    // In Static mode, `staticMaxSpeed` is relaxed (2.4) so holding a sign steady while gently
    // shifting hand placement in the frame still classifies cleanly without interruption.
    if (speed > this.staticMaxSpeed) {
      this.clearStaticHold((this.mode === 'alphabet' || this.mode === 'static') && speed > 1.25);
      return this.tickResult(
        {
          state: 'HAND_DETECTED',
          handCount,
          isMoving: false,
          liveStaticLabel: null,
          liveStaticConfidence: 0,
          liveStaticMatches: [],
          holdProgress: 0,
          event: null,
        },
        { motionSpeed: speed, activePath: 'idle' },
      );
    }

    const features = landmarksV1(primaryObs.landmarks, primaryObs.handedness);
    const rawPred = this.staticRec.predict(features, allowedStatic);
    const minConf = this.staticRec.source === 'model' ? 0.58 : 0.7;

    // Target hit shortcut in practice/quiz mode (matches any equivalent heuristic label like '2' vs 'V')
    const targetHit = Boolean(
      this.targetLabel &&
        allowedStatic.includes(this.targetLabel) &&
        rawPred.matches.includes(this.targetLabel) &&
        rawPred.confidence >= minConf,
    );

    const smooth = this.smoother.push(
      targetHit && this.targetLabel
        ? this.targetLabel
        : rawPred.confidence >= minConf
          ? rawPred.label
          : null,
      rawPred.confidence,
      rawPred.margin ?? 1,
    );

    const activeLabel = targetHit && this.targetLabel ? this.targetLabel : smooth.label;
    const activeConf = targetHit ? rawPred.confidence : smooth.confidence;

    if (!activeLabel) {
      this.staticCandidate = null;
      this.staticCandidateSince = 0;
      const stillHoldingLocked = Boolean(
        this.staticLockedLabel &&
          (rawPred.label === this.staticLockedLabel || rawPred.matches.includes(this.staticLockedLabel)),
      );
      if (!stillHoldingLocked) {
        this.staticLockedLabel = null;
      }
      this.staticLastConf = 0;
      return this.tickResult(
        {
          state: 'HAND_DETECTED',
          handCount,
          isMoving: false,
          liveStaticLabel: null,
          liveStaticConfidence: 0,
          liveStaticMatches: [],
          holdProgress: 0,
          event: null,
        },
        { motionSpeed: speed, activePath: 'static', confidence: rawPred.confidence },
      );
    }

    // Already committed this static handshape -> hold steady without duplicate spam
    if (this.staticLockedLabel === activeLabel) {
      return this.tickResult(
        {
          state: 'HAND_DETECTED',
          handCount,
          isMoving: false,
          liveStaticLabel: activeLabel,
          liveStaticConfidence: activeConf,
          liveStaticMatches: rawPred.matches,
          holdProgress: 1,
          event: null,
        },
        { motionSpeed: speed, activePath: 'static', confidence: activeConf },
      );
    }

    if (this.staticCandidate !== activeLabel) {
      this.staticCandidate = activeLabel;
      this.staticCandidateSince = t;
      this.staticLastConf = activeConf;
      return this.tickResult(
        {
          state: 'HAND_DETECTED',
          handCount,
          isMoving: false,
          liveStaticLabel: activeLabel,
          liveStaticConfidence: activeConf,
          liveStaticMatches: rawPred.matches,
          holdProgress: 0,
          event: null,
        },
        { motionSpeed: speed, activePath: 'static', confidence: activeConf },
      );
    }

    this.staticLastConf = activeConf;
    const elapsed = Math.max(0, t - this.staticCandidateSince);
    const holdProgress = Math.min(1, elapsed / Math.max(1, this.staticHoldMs));

    if (elapsed >= this.staticHoldMs) {
      this.staticLockedLabel = activeLabel;
      this.lastConfirmedLabel = activeLabel;
      this.lastConfirmedAt = t;
      this.cooldownUntil = t + Math.min(500, this.cooldownMs);
      this.state = 'COOLDOWN';
      return this.tickResult(
        {
          state: 'CONFIRMED',
          handCount,
          isMoving: false,
          liveStaticLabel: activeLabel,
          liveStaticConfidence: activeConf,
          liveStaticMatches: rawPred.matches,
          holdProgress: 1,
          event: {
            kind: 'static',
            label: activeLabel,
            confidence: activeConf,
            source: this.staticRec.source,
            handCount,
            at: t,
          },
        },
        { motionSpeed: speed, activePath: 'static', confidence: activeConf },
      );
    }

    return this.tickResult(
      {
        state: 'HAND_DETECTED',
        handCount,
        isMoving: false,
        liveStaticLabel: activeLabel,
        liveStaticConfidence: activeConf,
        liveStaticMatches: rawPred.matches,
        holdProgress,
        event: null,
      },
      { motionSpeed: speed, activePath: 'static', confidence: activeConf },
    );
  }
}
