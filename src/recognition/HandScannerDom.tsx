'use dom';

import type { HandLandmarker as HandLandmarkerInstance } from '@mediapipe/tasks-vision';
import React, { useEffect, useRef, useState } from 'react';

import type { CustomSign } from '../lib/types';
import { customSignsSignature } from './custom-signs';
import { getDynamicClassifier, getDynamicSource, getRecognizer } from './models';
import { MODE_CONFIGS, type RecognitionMode } from './modes';
import type { HandObservation } from './sequence';
import {
  TemporalRecognitionEngine,
  type EngineState,
  type RecognitionEvent,
} from './temporal-engine';

type VisionModule = typeof import('@mediapipe/tasks-vision');

const DEFAULT_BUNDLE_URL =
  process.env.EXPO_PUBLIC_MEDIAPIPE_BUNDLE_URL ||
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs';
const DEFAULT_WASM_URL =
  process.env.EXPO_PUBLIC_MEDIAPIPE_WASM_URL ||
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const DEFAULT_MODEL_URL =
  process.env.EXPO_PUBLIC_HAND_LANDMARKER_MODEL_URL ||
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

// ---------------------------------------------------------------------------
// Module-level cached MediaPipe initialization (reused across flips & remounts)
// ---------------------------------------------------------------------------
let visionModulePromise: Promise<VisionModule> | null = null;
let sharedLandmarkerPromise: Promise<{
  landmarker: HandLandmarkerInstance;
  connections: typeof import('@mediapipe/tasks-vision').HandLandmarker.HAND_CONNECTIONS;
}> | null = null;

function loadVisionModule(): Promise<VisionModule> {
  if (!visionModulePromise) {
    // Native browser dynamic import avoids Metro trying to parse MediaPipe's internal import(t.toString()).
    const nativeImport = new Function('u', 'return import(u)') as (u: string) => Promise<VisionModule>;
    visionModulePromise = nativeImport(DEFAULT_BUNDLE_URL);
  }
  return visionModulePromise;
}

function getSharedLandmarker() {
  if (!sharedLandmarkerPromise) {
    sharedLandmarkerPromise = (async () => {
      const { FilesetResolver, HandLandmarker } = await loadVisionModule();
      const vision = await FilesetResolver.forVisionTasks(DEFAULT_WASM_URL);
      const createWith = (delegate: 'GPU' | 'CPU') =>
        HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: DEFAULT_MODEL_URL, delegate },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
      let landmarker: HandLandmarkerInstance;
      try {
        landmarker = await createWith('GPU');
      } catch {
        landmarker = await createWith('CPU');
      }
      return { landmarker, connections: HandLandmarker.HAND_CONNECTIONS };
    })().catch((err) => {
      sharedLandmarkerPromise = null;
      throw err;
    });
  }
  return sharedLandmarkerPromise;
}

// Monotonic timestamp guard so reusing one VIDEO-mode HandLandmarker across flips/remounts
// never violates MediaPipe's strictly-increasing timestamp requirement.
let lastGlobalDetectTs = 0;
function nextMonotonicTs(now: number): number {
  const ts = Math.max(Math.floor(now), lastGlobalDetectTs + 1);
  lastGlobalDetectTs = ts;
  return ts;
}

const MIN_INFER_INTERVAL_MS = 33; // ~30 fps cap keeps CPU/GPU cool and avoids frame queuing
const EVENT_FLASH_MS = 1350;

export interface DynamicResultPayload {
  label: string | null;
  confidence: number;
  source: 'model' | 'starter' | 'none';
  uncertain: boolean;
  handCount: number;
}

export interface HandStatePayload {
  handCount: number;
  isMoving: boolean;
}

export interface EngineTelemetryPayload {
  state: EngineState;
  handCount: number;
  isMoving: boolean;
  holdProgress: number;
  liveLabel: string | null;
  fps: number;
  inferMs: number;
}

export interface HandScannerDomProps {
  language: 'asl' | 'fsl';
  mode?: RecognitionMode;
  targetLabel?: string | null;
  allowedLabels?: string[] | null;
  customSigns?: CustomSign[];
  paused?: boolean;
  enableDynamic?: boolean;
  onPrediction?: (label: string | null, confidence: number, source: 'model' | 'starter') => Promise<void>;
  onMatch?: (label: string) => Promise<void>;
  onReady?: (source: 'model' | 'starter', labels: string[]) => Promise<void>;
  onDynamicResult?: (result: DynamicResultPayload) => Promise<void>;
  onHandState?: (state: HandStatePayload) => Promise<void>;
  onRecognitionEvent?: (event: RecognitionEvent) => Promise<void>;
  onEngineState?: (telemetry: EngineTelemetryPayload) => Promise<void>;
  dom?: import('expo/dom').DOMProps;
}

type Status = 'loading' | 'ready' | 'error';

interface HudBanner {
  text: string;
  confidence: number | null;
  tone: 'neutral' | 'match' | 'motion' | 'uncertain' | 'cooldown';
  stateLabel: string;
}

const STATE_LABELS: Record<EngineState, string> = {
  IDLE: 'Idle',
  HAND_DETECTED: 'Ready',
  MOVEMENT_STARTED: 'Motion',
  COLLECTING_SEQUENCE: 'Signing…',
  MOVEMENT_ENDED: 'Finishing',
  CLASSIFYING: 'Checking',
  CONFIRMED: 'Confirmed',
  COOLDOWN: 'Cooldown',
};

async function openCameraStream(facingMode: 'user' | 'environment'): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    const originInfo =
      typeof window !== 'undefined'
        ? ` (origin: ${window.location?.origin || 'unknown'}, secure: ${String(window.isSecureContext)})`
        : '';
    throw new Error(
      `Camera access is not available in this browser or context (HTTPS required)${originInfo}.`,
    );
  }
  const attempts: MediaStreamConstraints[] = [
    {
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: 640 },
        height: { ideal: 480 },
      },
      audio: false,
    },
    { video: { facingMode }, audio: false },
    { video: true, audio: false },
  ];
  let lastErr: unknown;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastErr = err;
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'NotFoundError') {
        throw err;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Unable to open camera stream.');
}

export default function HandScannerDom({
  language,
  mode = 'practice',
  targetLabel = null,
  allowedLabels = null,
  customSigns = [],
  paused = false,
  enableDynamic = true,
  onPrediction,
  onMatch,
  onReady,
  onDynamicResult,
  onHandState,
  onRecognitionEvent,
  onEngineState,
}: HandScannerDomProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const holdFillRef = useRef<HTMLDivElement | null>(null);

  const [status, setStatus] = useState<Status>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [handCount, setHandCount] = useState(0);
  const [perfBadge, setPerfBadge] = useState<string | null>(null);
  const [hud, setHud] = useState<HudBanner>({
    text: 'Show your hand…',
    confidence: null,
    tone: 'neutral',
    stateLabel: 'Idle',
  });
  const [retryKey, setRetryKey] = useState(0);

  // Ensure the native Expo DOM WebView root fills 100% height instead of collapsing to 0px
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !(window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView
    ) {
      return;
    }
    document.documentElement.style.height = '100%';
    document.documentElement.style.width = '100%';
    document.body.style.height = '100%';
    document.body.style.width = '100%';
    document.body.style.margin = '0';
    document.body.style.padding = '0';
    document.body.style.overflow = 'hidden';
    const rootEl = document.getElementById('root');
    if (rootEl) {
      rootEl.style.height = '100%';
      rootEl.style.width = '100%';
    }
  }, []);

  // Keep latest props in a ref via useEffect so the rAF loop sees fresh values without restarting.
  const propsRef = useRef({
    language,
    mode,
    targetLabel,
    allowedLabels,
    customSigns,
    paused,
    enableDynamic,
    onPrediction,
    onMatch,
    onDynamicResult,
    onHandState,
    onRecognitionEvent,
    onEngineState,
  });
  useEffect(() => {
    propsRef.current = {
      language,
      mode,
      targetLabel,
      allowedLabels,
      customSigns,
      paused,
      enableDynamic,
      onPrediction,
      onMatch,
      onDynamicResult,
      onHandState,
      onRecognitionEvent,
      onEngineState,
    };
  }, [
    language,
    mode,
    targetLabel,
    allowedLabels,
    customSigns,
    paused,
    enableDynamic,
    onPrediction,
    onMatch,
    onDynamicResult,
    onHandState,
    onRecognitionEvent,
    onEngineState,
  ]);

  const matchedForTargetRef = useRef<string | null>(null);
  const lastReportedPredRef = useRef<{ label: string | null; at: number }>({ label: null, at: 0 });
  const lastHandStateRef = useRef<{ handCount: number; isMoving: boolean }>({
    handCount: 0,
    isMoving: false,
  });
  const lastTelemetryRef = useRef<{ state: EngineState; holdBucket: number; at: number }>({
    state: 'IDLE',
    holdBucket: -1,
    at: 0,
  });
  const flashRef = useRef<{ until: number; banner: HudBanner } | null>(null);

  const recognizer = getRecognizer(language, customSigns);
  const dynSource = getDynamicSource(language, customSigns);

  useEffect(() => {
    matchedForTargetRef.current = null;
    if (holdFillRef.current) holdFillRef.current.style.width = '0%';
  }, [targetLabel, language, mode]);

  useEffect(() => {
    onReady?.(recognizer.source, Array.from(recognizer.labels)).catch(() => {});
  }, [language, onReady, recognizer]);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let rafId = 0;

    const initProps = propsRef.current;
    const effectiveMode: RecognitionMode =
      !initProps.enableDynamic && initProps.mode !== 'alphabet' ? 'alphabet' : initProps.mode;

    const engine = new TemporalRecognitionEngine({
      language: initProps.language,
      mode: effectiveMode,
      staticRecognizer: getRecognizer(initProps.language, initProps.customSigns),
      dynamicClassifier: getDynamicClassifier(initProps.language, initProps.customSigns),
      allowedLabels: initProps.allowedLabels,
      targetLabel: initProps.targetLabel,
    });

    async function init() {
      setStatus('loading');
      setErrorMsg(null);
      try {
        stream = await openCameraStream(facingMode);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => {});

        const { landmarker, connections } = await getSharedLandmarker();
        if (cancelled) return;

        setStatus('ready');
        let lastVideoTime = -1;
        let lastInferAt = 0;
        let lastPerfReportAt = performance.now();
        let frameCounter = 0;
        let inferMsSum = 0;
        let lastFps = 0;
        let lastAvgInferMs = 0;
        let prevConfigKey = `${initProps.language}|${initProps.mode}|${initProps.targetLabel ?? ''}|${initProps.enableDynamic}|${customSignsSignature(initProps.customSigns)}`;
        let prevHud: HudBanner = {
          text: 'Show your hand…',
          confidence: null,
          tone: 'neutral',
          stateLabel: 'Idle',
        };

        const drawHand = (
          ctx: CanvasRenderingContext2D,
          canvas: HTMLCanvasElement,
          pts: { x: number; y: number; z: number }[],
          stroke: string,
          dot: string,
        ) => {
          ctx.lineWidth = 3;
          ctx.strokeStyle = stroke;
          for (const conn of connections) {
            const a = pts[conn.start];
            const b = pts[conn.end];
            if (!a || !b) continue;
            ctx.beginPath();
            ctx.moveTo(a.x * canvas.width, a.y * canvas.height);
            ctx.lineTo(b.x * canvas.width, b.y * canvas.height);
            ctx.stroke();
          }
          ctx.fillStyle = dot;
          for (const pt of pts) {
            ctx.beginPath();
            ctx.arc(pt.x * canvas.width, pt.y * canvas.height, 4.2, 0, Math.PI * 2);
            ctx.fill();
          }
        };

        const setHudIfChanged = (next: HudBanner) => {
          if (
            prevHud.text === next.text &&
            prevHud.tone === next.tone &&
            prevHud.stateLabel === next.stateLabel &&
            Math.abs((prevHud.confidence ?? -1) - (next.confidence ?? -1)) < 0.05
          ) {
            return;
          }
          prevHud = next;
          setHud(next);
        };

        const setHoldWidthDirect = (pct: number) => {
          if (holdFillRef.current) {
            holdFillRef.current.style.width = `${Math.round(Math.max(0, Math.min(1, pct)) * 100)}%`;
          }
        };

        const reportHandState = (count: number, moving: boolean) => {
          if (
            lastHandStateRef.current.handCount !== count ||
            lastHandStateRef.current.isMoving !== moving
          ) {
            lastHandStateRef.current = { handCount: count, isMoving: moving };
            setHandCount(count);
            propsRef.current.onHandState?.({ handCount: count, isMoving: moving }).catch(() => {});
          }
        };

        const loop = () => {
          if (cancelled) return;
          rafId = requestAnimationFrame(loop);

          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (!v || !canvas || v.readyState < 2) return;

          if (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight) {
            canvas.width = v.videoWidth || 640;
            canvas.height = v.videoHeight || 480;
          }

          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          const curProps = propsRef.current;
          if (curProps.paused) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            engine.reset();
            setHoldWidthDirect(0);
            reportHandState(0, false);
            setHudIfChanged({
              text: 'Camera paused',
              confidence: null,
              tone: 'neutral',
              stateLabel: 'Paused',
            });
            return;
          }

          // Reconfigure engine cleanly without recreating MediaPipe when props change
          const configKey = `${curProps.language}|${curProps.mode}|${curProps.targetLabel ?? ''}|${curProps.enableDynamic}|${customSignsSignature(curProps.customSigns)}`;
          if (configKey !== prevConfigKey) {
            prevConfigKey = configKey;
            const dynCls = curProps.enableDynamic
              ? getDynamicClassifier(curProps.language, curProps.customSigns)
              : { source: 'none' as const, labels: [], classify: () => ({ label: null, confidence: 0, best: null, margin: 0 }) };
            engine.configure({
              language: curProps.language,
              mode: curProps.mode,
              staticRecognizer: getRecognizer(curProps.language, curProps.customSigns),
              dynamicClassifier: dynCls,
              allowedLabels: curProps.allowedLabels,
              targetLabel: curProps.targetLabel,
            });
            setHoldWidthDirect(0);
          }

          const now = performance.now();
          if (v.currentTime === lastVideoTime) return;
          if (now - lastInferAt < MIN_INFER_INTERVAL_MS) return;
          lastVideoTime = v.currentTime;
          lastInferAt = now;

          // --- Inference (strictly monotonic timestamp) ---
          const inferStart = performance.now();
          const result = landmarker.detectForVideo(v, nextMonotonicTs(inferStart));
          const inferMs = performance.now() - inferStart;

          frameCounter += 1;
          inferMsSum += inferMs;
          if (now - lastPerfReportAt >= 1000) {
            lastFps = Math.round((frameCounter * 1000) / (now - lastPerfReportAt));
            lastAvgInferMs = Math.round(inferMsSum / Math.max(1, frameCounter));
            setPerfBadge(`${lastFps} fps · ${lastAvgInferMs}ms`);
            frameCounter = 0;
            inferMsSum = 0;
            lastPerfReportAt = now;
          }

          // Build unmirrored observations
          const rawHands = result.landmarks ?? [];
          const handednessAll = result.handedness ?? result.handednesses ?? [];
          const observations: HandObservation[] = [];
          for (let i = 0; i < rawHands.length; i++) {
            const pts = rawHands[i];
            if (!pts || pts.length !== 21) continue;
            const handed = handednessAll[i]?.[0]?.categoryName ?? 'Right';
            observations.push({ landmarks: pts, handedness: handed });
          }

          // Run 8-state temporal recognition engine
          const tick = engine.tick(now, observations);

          // --- Visualization pass (canvas only, zero React renders) ---
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          const isMatchHighlight =
            tick.state === 'CONFIRMED' ||
            Boolean(
              curProps.targetLabel &&
                (tick.liveStaticLabel === curProps.targetLabel ||
                  tick.liveStaticMatches.includes(curProps.targetLabel)),
            );
          const primaryStroke = isMatchHighlight
            ? '#58CC02'
            : tick.isMoving
              ? '#FF9600'
              : tick.state === 'COOLDOWN'
                ? '#8A9BA8'
                : '#1CB0F6';
          const primaryDot = isMatchHighlight ? '#A5ED6E' : '#FFFFFF';
          if (observations[0]) {
            drawHand(ctx, canvas, observations[0].landmarks, primaryStroke, primaryDot);
          }
          if (observations[1]) {
            drawHand(
              ctx,
              canvas,
              observations[1].landmarks,
              isMatchHighlight ? '#58CC02' : '#CE82FF',
              isMatchHighlight ? '#A5ED6E' : '#F1E2FF',
            );
          }

          // Update hold progress bar directly on DOM node (0 React renders per frame!)
          setHoldWidthDirect(tick.holdProgress);
          reportHandState(tick.handCount, tick.isMoving);

          // Dispatch committed / uncertain recognition events
          if (tick.event) {
            const ev = tick.event;
            if (ev.kind === 'dynamic' || ev.kind === 'static') {
              flashRef.current = {
                until: now + EVENT_FLASH_MS,
                banner: {
                  text: ev.label ?? '',
                  confidence: ev.confidence,
                  tone: 'match',
                  stateLabel: 'Confirmed',
                },
              };
              if (
                curProps.targetLabel &&
                ev.label === curProps.targetLabel &&
                matchedForTargetRef.current !== curProps.targetLabel
              ) {
                matchedForTargetRef.current = curProps.targetLabel;
                curProps.onMatch?.(curProps.targetLabel).catch(() => {});
              }
            } else if (ev.kind === 'uncertain') {
              flashRef.current = {
                until: now + 1150,
                banner: {
                  text: 'Sign not recognized. Please try again.',
                  confidence: null,
                  tone: 'uncertain',
                  stateLabel: 'Uncertain',
                },
              };
            }

            curProps.onRecognitionEvent?.(ev).catch(() => {});

            // Legacy callback compatibility
            if (ev.kind === 'dynamic' || ev.kind === 'uncertain') {
              curProps
                .onDynamicResult?.({
                  label: ev.label,
                  confidence: ev.confidence,
                  source: ev.source,
                  uncertain: ev.kind === 'uncertain',
                  handCount: ev.handCount,
                })
                .catch(() => {});
            }
          }

          // Legacy live prediction callback (throttled; never emits letters during movement/cooldown)
          const liveForLegacy = tick.liveStaticLabel;
          if (
            liveForLegacy !== lastReportedPredRef.current.label ||
            now - lastReportedPredRef.current.at > 300
          ) {
            lastReportedPredRef.current = { label: liveForLegacy, at: now };
            curProps
              .onPrediction?.(
                liveForLegacy,
                tick.liveStaticConfidence,
                getRecognizer(curProps.language, curProps.customSigns).source,
              )
              .catch(() => {});
          }

          // Throttled engine telemetry callback (state change or 10% hold step)
          const holdBucket = Math.round(tick.holdProgress * 10);
          if (
            lastTelemetryRef.current.state !== tick.state ||
            lastTelemetryRef.current.holdBucket !== holdBucket ||
            now - lastTelemetryRef.current.at > 400
          ) {
            lastTelemetryRef.current = { state: tick.state, holdBucket, at: now };
            curProps
              .onEngineState?.({
                state: tick.state,
                handCount: tick.handCount,
                isMoving: tick.isMoving,
                holdProgress: tick.holdProgress,
                liveLabel: tick.liveStaticLabel,
                fps: lastFps,
                inferMs: lastAvgInferMs,
              })
              .catch(() => {});
          }

          // Update bottom HUD only on meaningful changes
          const stateLabel = STATE_LABELS[tick.state];
          if (flashRef.current && now < flashRef.current.until) {
            setHudIfChanged(flashRef.current.banner);
          } else if (tick.state === 'MOVEMENT_STARTED' || tick.state === 'COLLECTING_SEQUENCE') {
            setHudIfChanged({
              text: 'Collecting sign movement…',
              confidence: null,
              tone: 'motion',
              stateLabel,
            });
          } else if (tick.state === 'COOLDOWN') {
            setHudIfChanged({
              text: 'Reset hand for next sign…',
              confidence: null,
              tone: 'cooldown',
              stateLabel,
            });
          } else if (tick.liveStaticLabel) {
            setHudIfChanged({
              text: tick.liveStaticLabel,
              confidence: tick.liveStaticConfidence,
              tone: isMatchHighlight ? 'match' : 'neutral',
              stateLabel,
            });
          } else if (tick.handCount > 0) {
            const prompt =
              curProps.mode === 'alphabet'
                ? 'Hold letter handshape steady…'
                : curProps.mode === 'word' || curProps.mode === 'phrase'
                  ? 'Perform sign clearly…'
                  : 'Hold steady or sign…';
            setHudIfChanged({
              text: prompt,
              confidence: null,
              tone: 'neutral',
              stateLabel,
            });
          } else {
            setHudIfChanged({
              text: 'Show your hand…',
              confidence: null,
              tone: 'neutral',
              stateLabel: 'Idle',
            });
          }
        };

        rafId = requestAnimationFrame(loop);
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          const detail =
            err instanceof Error
              ? err.name && err.name !== 'Error' && !err.message.includes(err.name)
                ? `${err.name}: ${err.message || 'Camera initialization failed.'}`
                : err.message || err.name
              : String(err || 'Unable to start camera.');
          setErrorMsg(detail);
        }
      }
    }

    init();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      // Keep shared MediaPipe landmarker warm for instant restarts/flips
    };
  }, [facingMode, retryKey]);

  const mirrored = facingMode === 'user';
  const modeLabel = MODE_CONFIGS[mode].shortLabel;
  const modelBadge =
    recognizer.source === 'model' || dynSource === 'model'
      ? `${language.toUpperCase()} Model · ${modeLabel}`
      : `${language.toUpperCase()} · ${modeLabel}`;

  const pillBorder =
    hud.tone === 'match'
      ? '1px solid rgba(88, 204, 2, 0.78)'
      : hud.tone === 'motion'
        ? '1px solid rgba(255, 150, 0, 0.78)'
        : hud.tone === 'uncertain'
          ? '1px solid rgba(255, 75, 75, 0.78)'
          : hud.tone === 'cooldown'
            ? '1px solid rgba(166, 180, 191, 0.45)'
            : '1px solid rgba(255, 255, 255, 0.14)';

  const showHoldTrack = Boolean(targetLabel || mode === 'alphabet' || mode === 'word' || mode === 'phrase');

  return (
    <div style={styles.root}>
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        style={{
          ...styles.media,
          transform: mirrored ? 'scaleX(-1)' : 'none',
        }}
      />
      <canvas
        ref={canvasRef}
        style={{
          ...styles.media,
          pointerEvents: 'none',
          transform: mirrored ? 'scaleX(-1)' : 'none',
        }}
      />

      {/* Top HUD */}
      <div style={styles.topHud}>
        <div style={styles.badgeGroup}>
          <span style={styles.badge}>{modelBadge}</span>
          {status === 'ready' && (
            <span style={styles.handBadge}>
              {handCount === 0 ? 'No hand' : handCount === 1 ? '1 hand' : '2 hands'} · {hud.stateLabel}
            </span>
          )}
          {status === 'ready' && perfBadge && (
            <span style={styles.perfBadge}>{perfBadge}</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
          style={styles.flipBtn}
          aria-label="Flip camera">
          Flip
        </button>
      </div>

      {/* Bottom detection pill + direct-DOM hold progress */}
      {status === 'ready' && (
        <div style={styles.bottomHud}>
          <div style={{ ...styles.pill, border: pillBorder }}>
            <span
              style={{
                ...styles.pillLabel,
                color:
                  hud.tone === 'uncertain'
                    ? '#FFC800'
                    : hud.tone === 'motion'
                      ? '#FFB84D'
                      : hud.tone === 'cooldown'
                        ? '#A6B4BF'
                        : '#FFFFFF',
              }}>
              {hud.text}
            </span>
            {hud.confidence !== null && (
              <span style={styles.pillConf}>{Math.round(hud.confidence * 100)}%</span>
            )}
          </div>
          {showHoldTrack && (
            <div style={styles.holdTrack}>
              <div ref={holdFillRef} style={{ ...styles.holdFill, width: '0%' }} />
            </div>
          )}
        </div>
      )}

      {/* Loading / Error overlays */}
      {status === 'loading' && (
        <div style={styles.overlay}>
          <div style={styles.overlayText}>Starting camera &amp; 2-hand tracker…</div>
        </div>
      )}

      {status === 'error' && (
        <div style={styles.overlay}>
          <div style={styles.overlayTitle}>Camera unavailable</div>
          <div style={styles.overlayText}>{errorMsg}</div>
          <button
            type="button"
            onClick={() => setRetryKey((k) => k + 1)}
            style={styles.retryBtn}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    position: 'relative',
    width: '100%',
    height: '100%',
    backgroundColor: '#131F24',
    borderRadius: 16,
    overflow: 'hidden',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    userSelect: 'none',
  },
  media: {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
  },
  topHud: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    zIndex: 2,
  },
  badgeGroup: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  badge: {
    backgroundColor: 'rgba(19, 31, 36, 0.78)',
    color: '#F1F7FB',
    fontSize: 12,
    fontWeight: 700,
    padding: '5px 10px',
    borderRadius: 999,
    backdropFilter: 'blur(6px)',
  },
  handBadge: {
    backgroundColor: 'rgba(28, 176, 246, 0.25)',
    color: '#DDF4FF',
    border: '1px solid rgba(28, 176, 246, 0.45)',
    fontSize: 11,
    fontWeight: 700,
    padding: '4px 9px',
    borderRadius: 999,
    backdropFilter: 'blur(6px)',
  },
  perfBadge: {
    backgroundColor: 'rgba(19, 31, 36, 0.65)',
    color: '#A6B4BF',
    fontSize: 10,
    fontWeight: 700,
    padding: '3px 7px',
    borderRadius: 999,
  },
  flipBtn: {
    backgroundColor: 'rgba(19, 31, 36, 0.78)',
    color: '#FFFFFF',
    border: '1px solid rgba(255,255,255,0.2)',
    borderRadius: 999,
    padding: '5px 12px',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
    flexShrink: 0,
  },
  bottomHud: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    right: 12,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 8,
    zIndex: 2,
  },
  pill: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(19, 31, 36, 0.86)',
    color: '#FFFFFF',
    padding: '8px 16px',
    borderRadius: 999,
    backdropFilter: 'blur(6px)',
  },
  pillLabel: {
    fontSize: 14,
    fontWeight: 800,
    letterSpacing: 0.3,
  },
  pillConf: {
    fontSize: 12,
    fontWeight: 700,
    color: '#58CC02',
  },
  holdTrack: {
    width: '80%',
    maxWidth: 260,
    height: 7,
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderRadius: 999,
    overflow: 'hidden',
  },
  holdFill: {
    height: '100%',
    backgroundColor: '#58CC02',
    transition: 'width 50ms linear',
  },
  overlay: {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 24,
    backgroundColor: 'rgba(19, 31, 36, 0.9)',
    color: '#F1F7FB',
    textAlign: 'center',
    zIndex: 3,
  },
  overlayTitle: {
    fontSize: 16,
    fontWeight: 800,
  },
  overlayText: {
    fontSize: 13,
    color: '#A6B4BF',
    maxWidth: 320,
    lineHeight: 1.4,
  },
  retryBtn: {
    marginTop: 6,
    backgroundColor: '#58CC02',
    color: '#FFFFFF',
    border: 'none',
    borderRadius: 12,
    padding: '10px 18px',
    fontSize: 14,
    fontWeight: 800,
    cursor: 'pointer',
  },
};
