'use dom';

import React, { useEffect, useRef, useState } from 'react';

import { findVocabById } from '../content/vocabulary';
import type { BuiltInSignSetting, CustomSign, SignLanguage } from '../lib/types';
import {
  builtInSignSettingsSignature,
  setActiveBuiltInSignSettings,
} from './built-in-signs';
import { customSignsSignature } from './custom-signs';
import { getDynamicClassifier, getRecognizer } from './models';
import { type RecognitionMode } from './modes';
import {
  TemporalRecognitionEngine,
  type EngineState,
  type RecognitionEvent,
} from './temporal-engine';
import { getSharedWebGpuTracker, isWebGpuTrackerWarm } from './web-gpu-tracker';

function isNativeMobileWebView(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView)
  );
}

const EVENT_FLASH_MS = 1350;

type VideoFrameCallbackElement = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

interface ScheduledFrameHandle {
  kind: 'rvfc' | 'raf';
  id: number;
  video: VideoFrameCallbackElement | null;
}

function scheduleVideoTick(video: HTMLVideoElement | null, cb: () => void): ScheduledFrameHandle {
  const v = video as VideoFrameCallbackElement | null;
  if (v && typeof v.requestVideoFrameCallback === 'function') {
    return { kind: 'rvfc', id: v.requestVideoFrameCallback(cb), video: v };
  }
  return { kind: 'raf', id: requestAnimationFrame(cb), video: null };
}

function cancelVideoTick(handle: ScheduledFrameHandle | null): void {
  if (!handle) return;
  if (handle.kind === 'rvfc' && handle.video && typeof handle.video.cancelVideoFrameCallback === 'function') {
    try {
      handle.video.cancelVideoFrameCallback(handle.id);
      return;
    } catch {
      // Ignore if video already detached
    }
  }
  cancelAnimationFrame(handle.id);
}

function computeDesiredHands(
  language: SignLanguage,
  loopMode: RecognitionMode,
  enableDynamic: boolean,
  targetLabel: string | null,
  customSigns: CustomSign[],
): 1 | 2 {
  if (targetLabel) {
    if (targetLabel.length <= 2) return 1;
    const vocab = findVocabById(language, targetLabel);
    if (vocab && vocab.hands === 1) return 1;
  }
  if (loopMode === 'alphabet' && !enableDynamic) return 1;
  if (loopMode === 'static') {
    const hasTwoHandStaticCustom = customSigns.some(
      (s) => s.is_published && s.motion === 'static' && s.hands === 2,
    );
    if (!hasTwoHandStaticCustom) return 1;
  }
  return 2;
}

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
  mode?: RecognitionMode;
  handCount: number;
  isMoving: boolean;
  holdProgress: number;
  liveLabel: string | null;
  confidence?: number;
  fps: number;
  cameraFps?: number;
  inferMs: number;
  avgInferMs?: number;
  droppedFrames?: number;
  bufferFrames?: number;
  motionSpeed?: number;
  recognitionLatencyMs?: number;
  delegate?: string;
}

export interface HandScannerDomProps {
  language: 'fsl';
  mode?: RecognitionMode;
  targetLabel?: string | null;
  allowedLabels?: string[] | null;
  customSigns?: CustomSign[];
  builtInSignSettings?: BuiltInSignSetting[];
  paused?: boolean;
  /** True when the screen loses focus or the app goes to background (releases camera hardware). */
  suspended?: boolean;
  compactHud?: boolean;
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

async function openCameraStream(
  facingMode: 'user' | 'environment',
  mobile: boolean,
): Promise<MediaStream> {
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
        width: { ideal: mobile ? 320 : 640, max: 1280 },
        height: { ideal: mobile ? 240 : 480, max: 720 },
        frameRate: { ideal: 30, max: 30 },
      },
      audio: false,
    },
    {
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: mobile ? 320 : 640 },
        height: { ideal: mobile ? 240 : 480 },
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

function disabledIdsFrom(settings?: BuiltInSignSetting[]): string[] {
  if (!settings || settings.length === 0) return [];
  return settings.filter((s) => !s.is_enabled).map((s) => s.sign_id);
}

function formatHudLabel(language: SignLanguage, label: string): string {
  if (!label || label.length <= 2) return label;
  return findVocabById(language, label)?.filipino ?? label;
}

export default function HandScannerDom({
  language,
  mode = 'practice',
  targetLabel = null,
  allowedLabels = null,
  customSigns = [],
  builtInSignSettings = [],
  paused = false,
  suspended = false,
  compactHud = false,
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
  const loopControlRef = useRef<{ pause: () => void; resume: () => void } | null>(null);

  const [status, setStatus] = useState<Status>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [handCount, setHandCount] = useState(0);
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
    builtInSignSettings,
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
    setActiveBuiltInSignSettings(builtInSignSettings);
    propsRef.current = {
      language,
      mode,
      targetLabel,
      allowedLabels,
      customSigns,
      builtInSignSettings,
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
    builtInSignSettings,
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
  const lastReportedPredRef = useRef<{ label: string | null; confidence: number }>({
    label: null,
    confidence: 0,
  });
  const lastHandStateRef = useRef<{ handCount: number; isMoving: boolean }>({
    handCount: 0,
    isMoving: false,
  });
  const lastTelemetryRef = useRef<{
    state: EngineState;
    mode: RecognitionMode;
    handCount: number;
    isMoving: boolean;
    liveLabel: string | null;
    holdBucket: number;
    perfEmitAt: number;
  }>({
    state: 'IDLE',
    mode,
    handCount: -1,
    isMoving: false,
    liveLabel: null,
    holdBucket: -1,
    perfEmitAt: 0,
  });
  const flashRef = useRef<{ until: number; banner: HudBanner } | null>(null);

  const disabledSignIds = disabledIdsFrom(builtInSignSettings);
  const recognizer = getRecognizer(language, customSigns, disabledSignIds);

  useEffect(() => {
    matchedForTargetRef.current = null;
    if (holdFillRef.current) holdFillRef.current.style.transform = 'scaleX(0)';
  }, [targetLabel, language, mode]);

  useEffect(() => {
    onReady?.(recognizer.source, Array.from(recognizer.labels)).catch(() => { });
  }, [language, onReady, recognizer]);

  // Pause/resume the rAF loop & <video> playback immediately when `paused` toggles
  // (0% MediaPipe CPU/GPU while paused, instant 0ms resume without reopening the camera).
  useEffect(() => {
    if (suspended) return;
    if (paused || (typeof document !== 'undefined' && document.hidden)) {
      loopControlRef.current?.pause();
    } else {
      loopControlRef.current?.resume();
    }
  }, [paused, suspended]);

  useEffect(() => {
    if (suspended) {
      loopControlRef.current = null;
      const v = videoRef.current;
      if (v) {
        v.pause();
        v.srcObject = null;
      }
      const c = canvasRef.current;
      if (c) {
        c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
      }
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let frameHandle: ScheduledFrameHandle | null = null;
    let loopRunning = false;

    const mobile = isNativeMobileWebView();
    const maxOverlayWidth = mobile ? 384 : 640;

    const initProps = propsRef.current;
    const effectiveMode: RecognitionMode =
      !initProps.enableDynamic && initProps.mode !== 'alphabet' && initProps.mode !== 'static'
        ? 'static'
        : initProps.mode;

    const initDisabled = disabledIdsFrom(initProps.builtInSignSettings);
    let cachedStaticSource: 'model' | 'starter' = getRecognizer(
      initProps.language,
      initProps.customSigns,
      initDisabled,
    ).source;

    const initDynCls =
      initProps.enableDynamic && effectiveMode !== 'static' && effectiveMode !== 'alphabet'
        ? getDynamicClassifier(initProps.language, initProps.customSigns, initDisabled)
        : {
          source: 'none' as const,
          labels: [],
          classify: () => ({ label: null, confidence: 0, best: null, margin: 0 }),
        };

    const engine = new TemporalRecognitionEngine({
      language: initProps.language,
      mode: effectiveMode,
      staticRecognizer: getRecognizer(initProps.language, initProps.customSigns, initDisabled),
      dynamicClassifier: initDynCls,
      allowedLabels: initProps.allowedLabels,
      targetLabel: initProps.targetLabel,
    });

    const maxInferWidth = mobile ? 320 : 480;
    let handleVisibilityChange: (() => void) | null = null;

    async function init() {
      // Only show the blocking loading overlay if MediaPipe isn't warmed up yet
      if (!isWebGpuTrackerWarm()) {
        setStatus('loading');
      }
      setErrorMsg(null);
      try {
        stream = await openCameraStream(facingMode, mobile);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        if (!propsRef.current.paused && !(typeof document !== 'undefined' && document.hidden)) {
          await video.play().catch(() => { });
        }

        const tracker = await getSharedWebGpuTracker();
        if (cancelled) return;
        const connections = tracker.connections;

        setStatus('ready');
        const overlayCanvas = canvasRef.current;
        const cachedCtx = overlayCanvas?.getContext('2d') ?? null;

        let lastSeenVideoTime = -1;
        let activeNumHands: 1 | 2 = 2;
        let lastPerfReportAt = performance.now();
        let frameCounter = 0;
        let camFrameCounter = 0;
        let skippedFrames = 0;
        let inferMsSum = 0;
        let lastFps = 0;
        let lastCameraFps = 0;
        let lastAvgInferMs = 0;
        let lastTickLatencyMs = 0;

        // Default to 1-hand tracking for pure alphabet / static handshape modes unless a
        // 2-hand static custom sign is published, avoiding redundant 2nd-hand palm passes.
        const initialDesiredHands = computeDesiredHands(
          initProps.language,
          effectiveMode,
          initProps.enableDynamic,
          initProps.targetLabel,
          initProps.customSigns,
        );
        if (initialDesiredHands !== activeNumHands) {
          activeNumHands = initialDesiredHands;
          await tracker.setNumHands(initialDesiredHands).catch(() => { });
        } else {
          await tracker.setNumHands(2).catch(() => { });
        }
        let prevConfigKey = `${initProps.language}|${effectiveMode}|${initProps.targetLabel ?? ''}|${initProps.enableDynamic}|${initProps.allowedLabels?.join(',') ?? ''}|${customSignsSignature(initProps.customSigns)}|${builtInSignSettingsSignature(initProps.builtInSignSettings)}`;
        let prevHud: HudBanner = {
          text: 'Show your hand…',
          confidence: null,
          tone: 'neutral',
          stateLabel: 'Idle',
        };

        // Batched skeleton renderer: 2 canvas draw calls per hand instead of 42.
        const drawHand = (
          ctx: CanvasRenderingContext2D,
          w: number,
          h: number,
          pts: { x: number; y: number; z: number }[],
          stroke: string,
          dot: string,
        ) => {
          const lineW = w <= 400 ? 2.5 : 3;
          const dotR = w <= 400 ? 3.2 : 4.2;

          ctx.lineWidth = lineW;
          ctx.strokeStyle = stroke;
          ctx.beginPath();
          for (let i = 0; i < connections.length; i++) {
            const conn = connections[i];
            const a = pts[conn.start];
            const b = pts[conn.end];
            if (!a || !b) continue;
            ctx.moveTo(a.x * w, a.y * h);
            ctx.lineTo(b.x * w, b.y * h);
          }
          ctx.stroke();

          ctx.fillStyle = dot;
          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const px = pts[i].x * w;
            const py = pts[i].y * h;
            ctx.moveTo(px + dotR, py);
            ctx.arc(px, py, dotR, 0, Math.PI * 2);
          }
          ctx.fill();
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
            const clamped = Math.max(0, Math.min(1, pct));
            holdFillRef.current.style.transform = `scaleX(${clamped.toFixed(3)})`;
          }
        };

        const reportHandState = (count: number, moving: boolean) => {
          if (
            lastHandStateRef.current.handCount !== count ||
            lastHandStateRef.current.isMoving !== moving
          ) {
            lastHandStateRef.current = { handCount: count, isMoving: moving };
            setHandCount(count);
            propsRef.current.onHandState?.({ handCount: count, isMoving: moving }).catch(() => { });
          }
        };

        const stopLoopForPause = () => {
          cancelVideoTick(frameHandle);
          frameHandle = null;
          loopRunning = false;
          const v = videoRef.current;
          if (v && !v.paused) {
            v.pause();
          }
          const canvas = canvasRef.current;
          const ctx = cachedCtx ?? canvas?.getContext('2d') ?? null;
          if (canvas && ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
          }
          engine.reset();
          setHoldWidthDirect(0);
          reportHandState(0, false);
          setHudIfChanged({
            text: 'Camera paused',
            confidence: null,
            tone: 'neutral',
            stateLabel: 'Paused',
          });
        };

        const startLoopIfActive = () => {
          if (cancelled || loopRunning) return;
          if (propsRef.current.paused || (typeof document !== 'undefined' && document.hidden)) {
            return;
          }
          const v = videoRef.current;
          if (v && v.paused && v.srcObject) {
            v.play().catch(() => { });
          }
          lastSeenVideoTime = -1;
          loopRunning = true;
          frameHandle = { kind: 'raf', id: requestAnimationFrame(loop), video: null };
        };

        loopControlRef.current = {
          pause: stopLoopForPause,
          resume: startLoopIfActive,
        };

        const loop = () => {
          frameHandle = null;
          if (cancelled || !loopRunning) return;
          const curProps = propsRef.current;
          if (curProps.paused || (typeof document !== 'undefined' && document.hidden)) {
            stopLoopForPause();
            return;
          }

          const v = videoRef.current;
          frameHandle = scheduleVideoTick(v, loop);

          const canvas = canvasRef.current;
          if (!v || !canvas || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) {
            return;
          }

          if (v.currentTime === lastSeenVideoTime) return;
          lastSeenVideoTime = v.currentTime;
          camFrameCounter += 1;
          if (tracker.isBusy()) {
            skippedFrames += 1;
            return;
          }

          // Reconfigure engine cleanly without recreating MediaPipe when props change
          const loopMode: RecognitionMode =
            !curProps.enableDynamic && curProps.mode !== 'alphabet' && curProps.mode !== 'static'
              ? 'static'
              : curProps.mode;
          const configKey = `${curProps.language}|${loopMode}|${curProps.targetLabel ?? ''}|${curProps.enableDynamic}|${curProps.allowedLabels?.join(',') ?? ''}|${customSignsSignature(curProps.customSigns)}|${builtInSignSettingsSignature(curProps.builtInSignSettings)}`;
          if (configKey !== prevConfigKey) {
            prevConfigKey = configKey;
            const desiredHands = computeDesiredHands(
              curProps.language,
              loopMode,
              curProps.enableDynamic,
              curProps.targetLabel,
              curProps.customSigns,
            );
            if (desiredHands !== activeNumHands) {
              activeNumHands = desiredHands;
              tracker.setNumHands(desiredHands).catch(() => { });
            }
            const loopDisabled = disabledIdsFrom(curProps.builtInSignSettings);
            const staticRec = getRecognizer(curProps.language, curProps.customSigns, loopDisabled);
            cachedStaticSource = staticRec.source;
            const dynCls =
              curProps.enableDynamic && loopMode !== 'static' && loopMode !== 'alphabet'
                ? getDynamicClassifier(curProps.language, curProps.customSigns, loopDisabled)
                : { source: 'none' as const, labels: [], classify: () => ({ label: null, confidence: 0, best: null, margin: 0 }) };
            engine.configure({
              language: curProps.language,
              mode: loopMode,
              staticRecognizer: staticRec,
              dynamicClassifier: dynCls,
              allowedLabels: curProps.allowedLabels,
              targetLabel: curProps.targetLabel,
            });
            setHoldWidthDirect(0);
          }

          const frameW = Math.min(v.videoWidth, maxOverlayWidth);
          const frameH = Math.max(1, Math.round((frameW * v.videoHeight) / v.videoWidth));
          const dispatchStart = performance.now();

          tracker
            .detectVideoFrame(v, maxInferWidth, dispatchStart)
            .then((detectRes) => {
              if (cancelled || !loopRunning || !detectRes) return;
              const activeProps = propsRef.current;
              if (activeProps.paused || (typeof document !== 'undefined' && document.hidden)) {
                return;
              }
              const activeCanvas = canvasRef.current;
              const ctx = cachedCtx ?? activeCanvas?.getContext('2d') ?? null;
              if (!activeCanvas || !ctx) return;

              if (activeCanvas.width !== frameW || activeCanvas.height !== frameH) {
                activeCanvas.width = frameW;
                activeCanvas.height = frameH;
              }

              const doneAt = performance.now();
              const inferMs = detectRes.inferMs;
              const observations = detectRes.observations;

              frameCounter += 1;
              inferMsSum += inferMs;
              if (doneAt - lastPerfReportAt >= 1000) {
                const elapsedWin = Math.max(1, doneAt - lastPerfReportAt);
                lastFps = Math.round((frameCounter * 1000) / elapsedWin);
                lastCameraFps = Math.round((camFrameCounter * 1000) / elapsedWin);
                lastAvgInferMs = Math.round(inferMsSum / Math.max(1, frameCounter));
                frameCounter = 0;
                camFrameCounter = 0;
                inferMsSum = 0;
                lastPerfReportAt = doneAt;
              }

              // Run 8-state temporal recognition engine with true chronological capture timestamp
              const tick = engine.tick(detectRes.captureTs, observations);
              lastTickLatencyMs = Math.max(inferMs, doneAt - dispatchStart);

              // --- Visualization pass (canvas only, zero React renders) ---
              ctx.clearRect(0, 0, activeCanvas.width, activeCanvas.height);
              const isMatchHighlight =
                tick.state === 'CONFIRMED' ||
                Boolean(
                  activeProps.targetLabel &&
                  (tick.liveStaticLabel === activeProps.targetLabel ||
                    tick.liveStaticMatches.includes(activeProps.targetLabel)),
                );
              const primaryStroke = isMatchHighlight
                ? '#10B981'
                : tick.isMoving
                  ? '#F59E0B'
                  : tick.state === 'COOLDOWN'
                    ? '#94A3B8'
                    : '#14B8A6';
              const primaryDot = isMatchHighlight ? '#A7F3D0' : '#FFFFFF';
              if (observations[0]) {
                drawHand(
                  ctx,
                  activeCanvas.width,
                  activeCanvas.height,
                  observations[0].landmarks,
                  primaryStroke,
                  primaryDot,
                );
              }
              if (observations[1]) {
                drawHand(
                  ctx,
                  activeCanvas.width,
                  activeCanvas.height,
                  observations[1].landmarks,
                  isMatchHighlight ? '#10B981' : '#818CF8',
                  isMatchHighlight ? '#A7F3D0' : '#E0E7FF',
                );
              }

              // Update hold progress bar directly on DOM node (0 React renders, GPU scaleX!)
              setHoldWidthDirect(tick.holdProgress);
              reportHandState(tick.handCount, tick.isMoving);

              // Dispatch committed / uncertain recognition events
              if (tick.event) {
                const ev = tick.event;
                if (ev.kind === 'dynamic' || ev.kind === 'static') {
                  flashRef.current = {
                    until: doneAt + EVENT_FLASH_MS,
                    banner: {
                      text: formatHudLabel(activeProps.language, ev.label ?? ''),
                      confidence: ev.confidence,
                      tone: 'match',
                      stateLabel: 'Confirmed',
                    },
                  };
                  if (
                    activeProps.targetLabel &&
                    ev.label === activeProps.targetLabel &&
                    matchedForTargetRef.current !== activeProps.targetLabel
                  ) {
                    matchedForTargetRef.current = activeProps.targetLabel;
                    activeProps.onMatch?.(activeProps.targetLabel).catch(() => { });
                  }
                } else if (ev.kind === 'uncertain') {
                  flashRef.current = {
                    until: doneAt + 1150,
                    banner: {
                      text: 'Sign not recognized. Please try again.',
                      confidence: null,
                      tone: 'uncertain',
                      stateLabel: 'Uncertain',
                    },
                  };
                }

                activeProps.onRecognitionEvent?.(ev).catch(() => { });

                // Legacy callback compatibility
                if (ev.kind === 'dynamic' || ev.kind === 'uncertain') {
                  activeProps
                    .onDynamicResult?.({
                      label: ev.label,
                      confidence: ev.confidence,
                      source: ev.source,
                      uncertain: ev.kind === 'uncertain',
                      handCount: ev.handCount,
                    })
                    .catch(() => { });
                }
              }

              // Emit live prediction only when label changes or confidence shifts meaningfully
              if (activeProps.onPrediction) {
                const liveForLegacy = tick.liveStaticLabel;
                const prevPred = lastReportedPredRef.current;
                const confShifted =
                  liveForLegacy !== null &&
                  Math.abs(tick.liveStaticConfidence - prevPred.confidence) >= 0.15;
                if (liveForLegacy !== prevPred.label || confShifted) {
                  lastReportedPredRef.current = {
                    label: liveForLegacy,
                    confidence: tick.liveStaticConfidence,
                  };
                  activeProps
                    .onPrediction(liveForLegacy, tick.liveStaticConfidence, cachedStaticSource)
                    .catch(() => { });
                }
              }

              // Emit engine telemetry on visible state transitions OR at ~2 Hz for live perf stats
              if (activeProps.onEngineState) {
                const holdBucket = Math.round(tick.holdProgress * 5);
                const prevTel = lastTelemetryRef.current;
                const stateChanged =
                  prevTel.state !== tick.state ||
                  prevTel.mode !== tick.mode ||
                  prevTel.handCount !== tick.handCount ||
                  prevTel.isMoving !== tick.isMoving ||
                  prevTel.liveLabel !== tick.liveStaticLabel ||
                  prevTel.holdBucket !== holdBucket;
                const perfDue = doneAt - prevTel.perfEmitAt >= 500;
                if (stateChanged || perfDue) {
                  lastTelemetryRef.current = {
                    state: tick.state,
                    mode: tick.mode,
                    handCount: tick.handCount,
                    isMoving: tick.isMoving,
                    liveLabel: tick.liveStaticLabel,
                    holdBucket,
                    perfEmitAt: doneAt,
                  };
                  activeProps
                    .onEngineState({
                      state: tick.state,
                      mode: tick.mode,
                      handCount: tick.handCount,
                      isMoving: tick.isMoving,
                      holdProgress: tick.holdProgress,
                      liveLabel: tick.liveStaticLabel,
                      confidence: tick.confidence,
                      fps: lastFps,
                      cameraFps: lastCameraFps,
                      inferMs: Math.round(inferMs),
                      avgInferMs: lastAvgInferMs,
                      droppedFrames: skippedFrames,
                      bufferFrames: tick.bufferFrames,
                      motionSpeed: tick.motionSpeed,
                      recognitionLatencyMs: Math.round(lastTickLatencyMs),
                      delegate: tracker.delegateLabel,
                    })
                    .catch(() => { });
                }
              }

              // Update bottom HUD only on meaningful changes
              const stateLabel = STATE_LABELS[tick.state];
              const activeLoopMode: RecognitionMode =
                !activeProps.enableDynamic &&
                  activeProps.mode !== 'alphabet' &&
                  activeProps.mode !== 'static'
                  ? 'static'
                  : activeProps.mode;
              if (flashRef.current && doneAt < flashRef.current.until) {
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
                  text: formatHudLabel(activeProps.language, tick.liveStaticLabel),
                  confidence: tick.liveStaticConfidence,
                  tone: isMatchHighlight ? 'match' : 'neutral',
                  stateLabel,
                });
              } else if (tick.handCount > 0) {
                const prompt =
                  activeLoopMode === 'alphabet'
                    ? 'Hold letter handshape steady…'
                    : activeLoopMode === 'static'
                      ? 'Hold a handshape steady…'
                      : activeLoopMode === 'dynamic'
                        ? 'Perform a movement sign…'
                        : activeLoopMode === 'word' || activeLoopMode === 'phrase'
                          ? 'Perform sign clearly…'
                          : 'Hold steady or perform a sign…';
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
            })
            .catch(() => { });
        };

        handleVisibilityChange = () => {
          if (typeof document !== 'undefined' && document.hidden) {
            stopLoopForPause();
          } else if (!propsRef.current.paused) {
            startLoopIfActive();
          }
        };
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', handleVisibilityChange);
        }

        if (propsRef.current.paused || (typeof document !== 'undefined' && document.hidden)) {
          stopLoopForPause();
        } else {
          startLoopIfActive();
        }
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
      loopRunning = false;
      loopControlRef.current = null;
      cancelVideoTick(frameHandle);
      frameHandle = null;
      if (handleVisibilityChange && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (stream) stream.getTracks().forEach((t) => t.stop());
      // Keep shared MediaPipe landmarker warm for instant restarts/flips
    };
  }, [facingMode, retryKey, suspended]);

  const mirrored = facingMode === 'user';

  const pillBorder =
    hud.tone === 'match'
      ? '1px solid rgba(16, 185, 129, 0.85)'
      : hud.tone === 'motion'
        ? '1px solid rgba(245, 158, 11, 0.85)'
        : hud.tone === 'uncertain'
          ? '1px solid rgba(220, 38, 38, 0.85)'
          : hud.tone === 'cooldown'
            ? '1px solid rgba(148, 163, 184, 0.45)'
            : '1px solid rgba(255, 255, 255, 0.14)';

  const showHoldTrack = Boolean(
    targetLabel || mode === 'mixed' || mode === 'static' || mode === 'alphabet' || mode === 'word' || mode === 'phrase',
  );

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
          {status === 'ready' && !suspended && (paused || handCount > 0) && (
            <span style={styles.handBadge}>
              {paused ? 'Paused' : handCount === 1 ? '1 hand' : '2 hands'}
            </span>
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
          {!compactHud && (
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
          )}
          {showHoldTrack && (
            <div style={styles.holdTrack}>
              <div ref={holdFillRef} style={styles.holdFill} />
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
  handBadge: {
    backgroundColor: 'rgba(13, 21, 27, 0.72)',
    color: '#F2F7FA',
    fontSize: 12,
    fontWeight: 700,
    padding: '6px 11px',
    borderRadius: 999,
  },
  flipBtn: {
    backgroundColor: 'rgba(13, 21, 27, 0.78)',
    color: '#FFFFFF',
    border: '1px solid rgba(255,255,255,0.2)',
    borderRadius: 999,
    minHeight: 38,
    padding: '7px 14px',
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
    backgroundColor: 'rgba(19, 31, 36, 0.90)',
    color: '#FFFFFF',
    padding: '8px 16px',
    borderRadius: 999,
  },
  pillLabel: {
    fontSize: 14,
    fontWeight: 800,
    letterSpacing: 0.3,
  },
  pillConf: {
    fontSize: 12,
    fontWeight: 700,
    color: '#2DD4BF',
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
    width: '100%',
    height: '100%',
    backgroundColor: '#14B8A6',
    transform: 'scaleX(0)',
    transformOrigin: 'left center',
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
    backgroundColor: '#0F766E',
    color: '#FFFFFF',
    border: 'none',
    borderRadius: 12,
    padding: '10px 18px',
    fontSize: 14,
    fontWeight: 800,
    cursor: 'pointer',
  },
};
