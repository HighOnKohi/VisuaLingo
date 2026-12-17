'use dom';

import React, { useCallback, useEffect, useRef, useState } from 'react';

import type { CustomSign, SignDemoData } from '../lib/types';
import {
  buildCustomSignDemo,
  CUSTOM_SEQ_FRAMES,
  matchCustomDynamic,
  matchCustomStatic,
  medianVector,
  roundVector,
  type RawDemoFrame,
} from '../recognition/custom-signs';
import { landmarksV1 } from '../recognition/recognizer';
import {
  frameVectorV1,
  MotionSegmenter,
  orderHands,
  sequenceV1,
  type HandObservation,
} from '../recognition/sequence';
import {
  createGpuImageLandmarker,
  getSharedWebGpuTracker,
  isWebGpuTrackerWarm,
} from '../recognition/web-gpu-tracker';

export interface CapturedSignTake {
  /** Compact rounded feature vector: 63 floats (static) or 805 floats (dynamic). */
  vector: number[];
  hands: 1 | 2;
  durationMs: number;
  /** Anonymized 21-point normalized skeleton preview (zero video/image data). */
  demo: SignDemoData | null;
  source: 'webcam' | 'video';
}

function isNativeMobileWebView(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { ReactNativeWebView?: unknown }).ReactNativeWebView)
  );
}

export interface AdminSignTrainerDomProps {
  captureMode: 'webcam' | 'video';
  motion: 'static' | 'dynamic';
  signLabel: string;
  takeCount: number;
  targetTakes: number;
  /** Existing takes so the admin can live-test recognition before publishing. */
  testPrototypes: number[][];
  initialVideoUrl?: string;
  suspended?: boolean;
  onCaptureTake: (take: CapturedSignTake) => Promise<void>;
  dom?: import('expo/dom').DOMProps;
}

const TAKE_COACHING_TIPS = [
  'Take 1: Perform cleanly centered in front of the camera.',
  'Take 2: Repeat naturally at your normal signing speed.',
  'Take 3: Shift angle or distance slightly for real-world variety.',
  'Take 4: Perform slightly slower or faster to widen tempo tolerance.',
  'Take 5: Final verification take — keep handshape crisp.',
];

function extractObservations(result: {
  landmarks?: { x: number; y: number; z: number }[][];
  handedness?: { categoryName: string }[][];
  handednesses?: { categoryName: string }[][];
}): HandObservation[] {
  const rawHands = result.landmarks ?? [];
  const handedAll = result.handedness ?? result.handednesses ?? [];
  const obs: HandObservation[] = [];
  for (let i = 0; i < rawHands.length; i++) {
    const pts = rawHands[i];
    if (!pts || pts.length !== 21) continue;
    const handed = handedAll[i]?.[0]?.categoryName ?? 'Right';
    obs.push({ landmarks: pts, handedness: handed });
  }
  return obs;
}

function toRawDemoFrame(obs: HandObservation[]): RawDemoFrame | null {
  const ordered = orderHands(obs);
  if (!ordered.a) return null;
  const frame: RawDemoFrame = {
    a: ordered.a.landmarks.map((p) => [p.x, p.y] as [number, number]),
  };
  if (ordered.b) {
    frame.b = ordered.b.landmarks.map((p) => [p.x, p.y] as [number, number]);
  }
  return frame;
}

function isUnsupportedVideoHost(url: string): boolean {
  return /youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|drive\.google\.com/i.test(url);
}

function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        video.removeEventListener('seeked', onSeeked);
        resolve();
      }
    }, 1500);
    const onSeeked = () => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        video.removeEventListener('seeked', onSeeked);
        resolve();
      }
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    try {
      video.currentTime = Math.max(0, Math.min(timeSec, video.duration || timeSec));
    } catch (err) {
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      reject(err);
    }
  });
}

type CapturePhase = 'idle' | 'countdown' | 'recording' | 'testing';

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

async function openTrainerCameraStream(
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

export default function AdminSignTrainerDom({
  captureMode,
  motion,
  signLabel,
  takeCount,
  targetTakes,
  testPrototypes,
  initialVideoUrl = '',
  suspended = false,
  onCaptureTake,
}: AdminSignTrainerDomProps) {
  // ---------------- Webcam state ----------------
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [camStatus, setCamStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [camError, setCamError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [handCount, setHandCount] = useState(0);
  const [phase, setPhase] = useState<CapturePhase>('idle');
  const [countdownNum, setCountdownNum] = useState<number>(0);
  const [recBanner, setRecBanner] = useState<string | null>(null);
  const [recTone, setRecTone] = useState<'neutral' | 'ok' | 'warn' | 'rec'>('neutral');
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
    const rootEl = document.getElementById('root');
    if (rootEl) {
      rootEl.style.height = '100%';
      rootEl.style.width = '100%';
    }
  }, []);

  // ---------------- Video-clip extractor state ----------------
  const clipVideoRef = useRef<HTMLVideoElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const [clipSrc, setClipSrc] = useState<string>(
    initialVideoUrl && !isUnsupportedVideoHost(initialVideoUrl) ? initialVideoUrl : '',
  );
  const [clipUrlInput, setClipUrlInput] = useState<string>(initialVideoUrl);
  const [clipFileName, setClipFileName] = useState<string | null>(null);
  const [clipDuration, setClipDuration] = useState<number>(0);
  const [clipCurrent, setClipCurrent] = useState<number>(0);
  const [startSec, setStartSec] = useState<number>(0);
  const [endSec, setEndSec] = useState<number>(2);
  const [extractBusy, setExtractBusy] = useState<boolean>(false);
  const [extractProgress, setExtractProgress] = useState<string | null>(null);
  const [clipMsg, setClipMsg] = useState<{ text: string; tone: 'neutral' | 'ok' | 'warn' } | null>(
    null,
  );

  // Keep latest props & recording buffer in refs for the rAF webcam loop
  const stateRef = useRef({
    motion,
    signLabel,
    takeCount,
    testPrototypes,
    onCaptureTake,
    phase: 'idle' as CapturePhase,
    countdownUntil: 0,
    recStartAt: 0,
    staticVecs: [] as number[][],
    dynVecs: [] as number[][],
    rawDemoFrames: [] as RawDemoFrame[],
    sawTwoHands: false,
    hadMotion: false,
    restSince: null as number | null,
    lastFrameVec: null as { t: number; v: number[] } | null,
    testSegmenter: new MotionSegmenter(),
    lastTestReportAt: 0,
  });

  useEffect(() => {
    stateRef.current.motion = motion;
    stateRef.current.signLabel = signLabel;
    stateRef.current.takeCount = takeCount;
    stateRef.current.testPrototypes = testPrototypes;
    stateRef.current.onCaptureTake = onCaptureTake;
  }, [motion, signLabel, takeCount, testPrototypes, onCaptureTake]);

  // Clean up object URL on unmount
  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  const resetRecBuffers = useCallback(() => {
    const s = stateRef.current;
    s.staticVecs = [];
    s.dynVecs = [];
    s.rawDemoFrames = [];
    s.sawTwoHands = false;
    s.hadMotion = false;
    s.restSince = null;
    s.lastFrameVec = null;
  }, []);

  const finalizeDynamicRecording = useCallback((now: number) => {
    const s = stateRef.current;
    const vecs = s.dynVecs.slice();
    const demoFrames = s.rawDemoFrames.slice();
    const durationMs = Math.max(250, Math.round(now - s.recStartAt));
    const hands: 1 | 2 = s.sawTwoHands ? 2 : 1;
    s.phase = 'idle';
    setPhase('idle');
    resetRecBuffers();

    if (vecs.length < 6) {
      setRecBanner('Too few hand frames captured. Keep your hand in frame and try again.');
      setRecTone('warn');
      return;
    }

    const seqVec = sequenceV1(vecs, durationMs, CUSTOM_SEQ_FRAMES);
    if (!seqVec) {
      setRecBanner('Could not extract motion sequence. Perform the sign clearly and try again.');
      setRecTone('warn');
      return;
    }

    const demo = buildCustomSignDemo({
      motion: 'dynamic',
      hands,
      durationMs,
      rawFrames: demoFrames,
      source: 'Admin Webcam Trainer',
    });

    setRecBanner(`Captured Take #${s.takeCount + 1} (${vecs.length} frames · ${(durationMs / 1000).toFixed(1)}s)`);
    setRecTone('ok');
    s.onCaptureTake({
      vector: roundVector(seqVec, 4),
      hands,
      durationMs,
      demo,
      source: 'webcam',
    }).catch(() => { });
  }, [resetRecBuffers]);

  const finalizeStaticRecording = useCallback(() => {
    const s = stateRef.current;
    const vecs = s.staticVecs.slice();
    const demoFrames = s.rawDemoFrames.slice();
    const hands: 1 | 2 = s.sawTwoHands ? 2 : 1;
    s.phase = 'idle';
    setPhase('idle');
    resetRecBuffers();

    if (vecs.length < 3) {
      setRecBanner('Hand not steady in frame. Hold the handshape clearly and try again.');
      setRecTone('warn');
      return;
    }

    const med = roundVector(medianVector(vecs), 4);
    const demo = buildCustomSignDemo({
      motion: 'static',
      hands,
      durationMs: 1000,
      rawFrames: demoFrames,
      source: 'Admin Webcam Trainer',
    });

    setRecBanner(`Captured Shape Take #${s.takeCount + 1}`);
    setRecTone('ok');
    s.onCaptureTake({
      vector: med,
      hands,
      durationMs: 1000,
      demo,
      source: 'webcam',
    }).catch(() => { });
  }, [resetRecBuffers]);

  const startCaptureWithCountdown = () => {
    const s = stateRef.current;
    resetRecBuffers();
    s.phase = 'countdown';
    s.countdownUntil = performance.now() + 2000;
    setPhase('countdown');
    setCountdownNum(2);
    setRecBanner('Get your hand in starting position…');
    setRecTone('neutral');
  };

  const stopManualRecording = () => {
    const s = stateRef.current;
    if (s.phase === 'recording') {
      if (s.motion === 'dynamic') finalizeDynamicRecording(performance.now());
      else finalizeStaticRecording();
    } else {
      s.phase = 'idle';
      setPhase('idle');
      resetRecBuffers();
      setRecBanner(null);
    }
  };

  const toggleLiveTest = () => {
    const s = stateRef.current;
    if (s.phase === 'testing') {
      s.phase = 'idle';
      s.testSegmenter.reset();
      setPhase('idle');
      setRecBanner(null);
      setRecTone('neutral');
      return;
    }
    if (s.testPrototypes.length === 0) {
      setRecBanner('Capture at least 1 take first to test live accuracy.');
      setRecTone('warn');
      return;
    }
    resetRecBuffers();
    s.testSegmenter.reset();
    s.phase = 'testing';
    setPhase('testing');
    setRecBanner(
      s.motion === 'dynamic'
        ? `Live Test ON — perform "${s.signLabel || 'your sign'}" and pause briefly`
        : `Live Test ON — hold "${s.signLabel || 'your sign'}" steady in frame`,
    );
    setRecTone('neutral');
  };

  // ---------------- Webcam MediaPipe loop (active only in 'webcam' mode & when focused) ----------------
  useEffect(() => {
    if (captureMode !== 'webcam' || suspended) {
      const v = videoRef.current;
      if (v) {
        v.pause();
        v.srcObject = null;
      }
      return;
    }
    let cancelled = false;
    let stream: MediaStream | null = null;
    let frameHandle: ScheduledFrameHandle | null = null;

    const mobile = isNativeMobileWebView();
    const maxOverlayWidth = mobile ? 384 : 640;
    const maxInferWidth = mobile ? 320 : 480;

    async function initCamera() {
      if (!isWebGpuTrackerWarm()) {
        setCamStatus('loading');
      }
      setCamError(null);
      try {
        stream = await openTrainerCameraStream(facingMode, mobile);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => { });

        const tracker = await getSharedWebGpuTracker();
        if (cancelled) return;
        await tracker.setNumHands(2).catch(() => { });
        const connections = tracker.connections;

        setCamStatus('ready');
        const cachedCtx = canvasRef.current?.getContext('2d') ?? null;
        let lastSeenVideoTime = -1;
        let lastHandsReported = -1;
        let lastCountdownReported = -1;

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
          const dotR = w <= 400 ? 3.2 : 4;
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

        const loop = () => {
          frameHandle = null;
          if (cancelled) return;
          const v = videoRef.current;
          frameHandle = scheduleVideoTick(v, loop);
          if (typeof document !== 'undefined' && document.hidden) return;

          const canvas = canvasRef.current;
          if (!v || !canvas || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) {
            return;
          }

          if (v.currentTime === lastSeenVideoTime) return;
          lastSeenVideoTime = v.currentTime;
          if (tracker.isBusy()) return;

          const now = performance.now();
          const targetW = Math.min(v.videoWidth, maxOverlayWidth);
          const targetH = Math.max(1, Math.round((targetW * v.videoHeight) / v.videoWidth));

          tracker
            .detectVideoFrame(v, maxInferWidth, now)
            .then((detectRes) => {
              if (cancelled || !detectRes) return;
              const activeCanvas = canvasRef.current;
              const ctx = cachedCtx ?? activeCanvas?.getContext('2d') ?? null;
              if (!activeCanvas || !ctx) return;
              if (activeCanvas.width !== targetW || activeCanvas.height !== targetH) {
                activeCanvas.width = targetW;
                activeCanvas.height = targetH;
              }

              const frameNow = performance.now();
              const obs = detectRes.observations;

              if (obs.length !== lastHandsReported) {
                lastHandsReported = obs.length;
                setHandCount(obs.length);
              }

              const s = stateRef.current;
              ctx.clearRect(0, 0, activeCanvas.width, activeCanvas.height);
              const primaryStroke =
                s.phase === 'recording'
                  ? '#E11D48'
                  : s.phase === 'testing'
                    ? '#10B981'
                    : s.phase === 'countdown'
                      ? '#F59E0B'
                      : '#14B8A6';
              if (obs[0]) {
                drawHand(
                  ctx,
                  activeCanvas.width,
                  activeCanvas.height,
                  obs[0].landmarks,
                  primaryStroke,
                  '#FFFFFF',
                );
              }
              if (obs[1]) {
                drawHand(
                  ctx,
                  activeCanvas.width,
                  activeCanvas.height,
                  obs[1].landmarks,
                  '#818CF8',
                  '#E0E7FF',
                );
              }

              // --- Countdown phase ---
              if (s.phase === 'countdown') {
                const remMs = s.countdownUntil - frameNow;
                if (remMs <= 0) {
                  s.phase = 'recording';
                  s.recStartAt = frameNow;
                  lastCountdownReported = -1;
                  setPhase('recording');
                  setCountdownNum(0);
                  setRecBanner(
                    s.motion === 'dynamic'
                      ? 'GO! Perform the sign now, then pause briefly (or press Stop).'
                      : 'GO! Hold the handshape steady…',
                  );
                  setRecTone('rec');
                } else {
                  const sec = Math.ceil(remMs / 1000);
                  if (sec !== lastCountdownReported) {
                    lastCountdownReported = sec;
                    setCountdownNum(sec);
                  }
                }
                return;
              }

              // --- Recording phase ---
              if (s.phase === 'recording') {
                const elapsed = frameNow - s.recStartAt;
                if (s.motion === 'static') {
                  if (obs.length > 0) {
                    const ordered = orderHands(obs);
                    if (ordered.a) {
                      s.staticVecs.push(landmarksV1(ordered.a.landmarks, ordered.a.handedness));
                      const df = toRawDemoFrame(obs);
                      if (df) s.rawDemoFrames.push(df);
                      if (ordered.b) s.sawTwoHands = true;
                    }
                  }
                  if (s.staticVecs.length >= 8 || elapsed >= 2200) {
                    finalizeStaticRecording();
                  }
                  return;
                }

                // Dynamic recording
                if (obs.length > 0) {
                  const fvec = frameVectorV1(obs);
                  if (fvec) {
                    if (obs.length >= 2) s.sawTwoHands = true;
                    s.dynVecs.push(fvec);
                    const df = toRawDemoFrame(obs);
                    if (df) s.rawDemoFrames.push(df);

                    // Auto-stop helper: detect motion followed by brief stillness using chronological captureTs
                    if (s.lastFrameVec) {
                      const dt = Math.max(0.01, (detectRes.captureTs - s.lastFrameVec.t) / 1000);
                      const sc = (s.lastFrameVec.v[32] + fvec[32]) / 2 || 1;
                      const spd =
                        Math.hypot(
                          fvec[30] - s.lastFrameVec.v[30],
                          fvec[31] - s.lastFrameVec.v[31],
                        ) /
                        sc /
                        dt;
                      const scaleSpd = (Math.abs(fvec[32] - s.lastFrameVec.v[32]) / sc / dt) * 1.4;
                      const effSpd = Math.max(spd, scaleSpd);
                      if (effSpd > 0.75) {
                        s.hadMotion = true;
                        s.restSince = null;
                      } else if (s.hadMotion && effSpd < 0.35) {
                        if (s.restSince === null) s.restSince = frameNow;
                      } else {
                        s.restSince = null;
                      }
                    }
                    s.lastFrameVec = { t: detectRes.captureTs, v: fvec };
                  }
                }

                const restedAfterMotion =
                  s.hadMotion &&
                  s.restSince !== null &&
                  frameNow - s.restSince >= 450 &&
                  elapsed >= 450 &&
                  s.dynVecs.length >= 8;
                if (restedAfterMotion || elapsed >= 3400) {
                  finalizeDynamicRecording(frameNow);
                }
                return;
              }

              // --- Live Accuracy Test phase ---
              if (s.phase === 'testing' && s.testPrototypes.length > 0) {
                const syntheticSign: CustomSign = {
                  id: 'draft-test',
                  language: 'fsl',
                  slug: s.signLabel || 'draft',
                  gloss: (s.signLabel || 'DRAFT').toUpperCase(),
                  english: s.signLabel || 'Draft sign',
                  category: 'general',
                  motion: s.motion,
                  hands: 1,
                  instructions: null,
                  preview_url: null,
                  demo: null,
                  prototypes: s.testPrototypes,
                  sample_count: s.testPrototypes.length,
                  consistency_score: null,
                  is_published: true,
                };

                if (s.motion === 'static') {
                  if (frameNow - s.lastTestReportAt < 180) return;
                  s.lastTestReportAt = frameNow;
                  if (obs.length === 0) {
                    setRecBanner('Live Test — show your hand to check match %');
                    setRecTone('neutral');
                    return;
                  }
                  const ordered = orderHands(obs);
                  if (!ordered.a) return;
                  const feat = landmarksV1(ordered.a.landmarks, ordered.a.handedness);
                  const pred = matchCustomStatic(feat, [syntheticSign]);
                  const pct = Math.round(pred.confidence * 100);
                  if (pred.label) {
                    setRecBanner(`Matched "${s.signLabel || 'Sign'}" — ${pct}% accuracy ✓`);
                    setRecTone('ok');
                  } else {
                    setRecBanner(`Not matched yet (${pct}% similarity — needs ≥84%)`);
                    setRecTone('warn');
                  }
                } else {
                  const fvec = obs.length > 0 ? frameVectorV1(obs) : null;
                  const seg = s.testSegmenter.push(detectRes.captureTs, fvec);
                  if (seg) {
                    const pred = matchCustomDynamic(seg, [syntheticSign]);
                    const pct = Math.round(pred.confidence * 100);
                    if (pred.label) {
                      setRecBanner(`Matched "${s.signLabel || 'Sign'}" — ${pct}% similarity ✓`);
                      setRecTone('ok');
                    } else {
                      setRecBanner(
                        `Not matched (${pct}% similarity — needs ≥76%; try adding another take)`,
                      );
                      setRecTone('warn');
                    }
                  }
                }
              }
            })
            .catch(() => { });
        };

        frameHandle = { kind: 'raf', id: requestAnimationFrame(loop), video: null };
      } catch (err) {
        if (!cancelled) {
          setCamStatus('error');
          const detail =
            err instanceof Error
              ? err.name && err.name !== 'Error' && !err.message.includes(err.name)
                ? `${err.name}: ${err.message || 'Camera initialization failed.'}`
                : err.message || err.name
              : String(err || 'Unable to start camera.');
          setCamError(detail);
        }
      }
    }

    initCamera();

    return () => {
      cancelled = true;
      cancelVideoTick(frameHandle);
      frameHandle = null;
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [captureMode, facingMode, retryKey, suspended, finalizeDynamicRecording, finalizeStaticRecording]);

  // ---------------- Video-clip file & URL handlers ----------------
  const handleSelectLocalFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const objUrl = URL.createObjectURL(file);
    objectUrlRef.current = objUrl;
    setClipSrc(objUrl);
    setClipFileName(file.name);
    setClipMsg({
      text: `Loaded "${file.name}" locally (never uploaded). Set Start/End trim below and click Extract.`,
      tone: 'ok',
    });
  };

  const handleLoadDirectUrl = () => {
    const trimmed = clipUrlInput.trim();
    if (!trimmed) {
      setClipMsg({ text: 'Paste a direct .mp4 / .webm URL or pick a local video file.', tone: 'warn' });
      return;
    }
    if (isUnsupportedVideoHost(trimmed)) {
      setClipMsg({
        text: 'YouTube / Vimeo / Drive block direct browser landmark extraction (CORS). Keep that link in "Tutorial Video URL" above so learners can watch it, and either upload a local .mp4 clip here or switch to Webcam mode!',
        tone: 'warn',
      });
      return;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setClipFileName(null);
    setClipSrc(trimmed);
    setClipMsg({ text: 'Loading video stream…', tone: 'neutral' });
  };

  const handleExtractClip = async () => {
    const video = clipVideoRef.current;
    if (!video || !clipSrc || !(video.duration > 0)) {
      setClipMsg({ text: 'Load a video clip first before extracting landmarks.', tone: 'warn' });
      return;
    }
    const clampedStart = Math.max(0, Math.min(startSec, video.duration));
    const clampedEnd = Math.max(clampedStart, Math.min(endSec, video.duration));
    if (motion === 'dynamic' && clampedEnd - clampedStart < 0.25) {
      setClipMsg({
        text: 'For movement signs, select at least a 0.3s clip window using Set Start and Set End.',
        tone: 'warn',
      });
      return;
    }

    setExtractBusy(true);
    setClipMsg(null);
    setExtractProgress('Initializing WebGL2 GPU hand detector…');

    try {
      video.pause();
      const { landmarker } = await createGpuImageLandmarker();
      const offscreen = document.createElement('canvas');
      const w = Math.min(640, video.videoWidth || 640);
      const scale = w / Math.max(1, video.videoWidth || 640);
      const h = Math.max(120, Math.round((video.videoHeight || 480) * scale));
      offscreen.width = w;
      offscreen.height = h;
      const ctx = offscreen.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');

      const numSteps = motion === 'static' ? 5 : 20;
      const span = motion === 'static' ? Math.min(0.4, Math.max(0.05, clampedEnd - clampedStart)) : clampedEnd - clampedStart;
      const baseStart = motion === 'static' ? Math.max(0, (clampedStart + clampedEnd) / 2 - span / 2) : clampedStart;

      const staticVecs: number[][] = [];
      const dynVecs: number[][] = [];
      const rawDemoFrames: RawDemoFrame[] = [];
      let sawTwoHands = false;

      for (let i = 0; i < numSteps; i++) {
        const tSec = baseStart + (span * i) / Math.max(1, numSteps - 1);
        setExtractProgress(`Extracting landmarks… frame ${i + 1}/${numSteps}`);
        await seekVideo(video, tSec);
        ctx.drawImage(video, 0, 0, w, h);

        // Immediately verify pixels are readable (catches cross-origin CORS taint cleanly)
        if (i === 0) {
          try {
            ctx.getImageData(0, 0, 1, 1);
          } catch {
            throw new Error(
              'This remote video server blocks browser pixel access (CORS). Download the clip and choose it via "Pick Local Video File", or use the Manual Webcam Trainer.',
            );
          }
        }

        const result = landmarker.detect(offscreen);
        const obs = extractObservations(result);
        if (obs.length === 0) continue;
        if (obs.length >= 2) sawTwoHands = true;
        const df = toRawDemoFrame(obs);
        if (df) rawDemoFrames.push(df);

        if (motion === 'static') {
          const ordered = orderHands(obs);
          if (ordered.a) {
            staticVecs.push(landmarksV1(ordered.a.landmarks, ordered.a.handedness));
          }
        } else {
          const fv = frameVectorV1(obs);
          if (fv) dynVecs.push(fv);
        }
      }

      const hands: 1 | 2 = sawTwoHands ? 2 : 1;
      if (motion === 'static') {
        if (staticVecs.length === 0) {
          throw new Error('No hand detected in the selected clip window. Adjust Start/End so the hand is clearly visible.');
        }
        const vector = roundVector(medianVector(staticVecs), 4);
        const demo = buildCustomSignDemo({
          motion: 'static',
          hands,
          durationMs: 1000,
          rawFrames: rawDemoFrames,
          source: 'Admin Video Extractor',
        });
        await onCaptureTake({ vector, hands, durationMs: 1000, demo, source: 'video' });
        setClipMsg({
          text: `Extracted static handshape take (${staticVecs.length} frames) — zero video stored!`,
          tone: 'ok',
        });
      } else {
        if (dynVecs.length < 4) {
          throw new Error(
            `Only ${dynVecs.length} hand frame(s) detected in [${clampedStart.toFixed(1)}s–${clampedEnd.toFixed(1)}s]. Widen or adjust the trim window where the sign is clearly visible.`,
          );
        }
        const durationMs = Math.round((clampedEnd - clampedStart) * 1000);
        const seqVec = sequenceV1(dynVecs, durationMs, CUSTOM_SEQ_FRAMES);
        if (!seqVec) throw new Error('Could not build sequence vector from clip.');
        const demo = buildCustomSignDemo({
          motion: 'dynamic',
          hands,
          durationMs,
          rawFrames: rawDemoFrames,
          source: 'Admin Video Extractor',
        });
        await onCaptureTake({
          vector: roundVector(seqVec, 4),
          hands,
          durationMs,
          demo,
          source: 'video',
        });
        setClipMsg({
          text: `Extracted movement take (${dynVecs.length} hand frames · ${(durationMs / 1000).toFixed(1)}s) — zero video stored! Tip: if the tutorial repeats the sign, trim another repetition and extract again.`,
          tone: 'ok',
        });
      }
    } catch (err) {
      setClipMsg({
        text: err instanceof Error ? err.message : 'Failed to extract landmarks from clip.',
        tone: 'warn',
      });
    } finally {
      setExtractBusy(false);
      setExtractProgress(null);
    }
  };

  // ---------------- Render: VIDEO EXTRACTOR MODE ----------------
  if (captureMode === 'video') {
    return (
      <div style={styles.videoRoot}>
        <div style={styles.privacyBanner}>
          On-device extraction only — video stays in your browser and is never uploaded.
        </div>

        <div style={styles.sourceRow}>
          <label style={styles.fileBtn}>
            Pick Local Video (.mp4 / .webm / .mov)
            <input
              type="file"
              accept="video/*"
              onChange={handleSelectLocalFile}
              style={{ display: 'none' }}
            />
          </label>
          {clipFileName && <span style={styles.fileTag}>{clipFileName}</span>}
        </div>

        <div style={styles.urlRow}>
          <input
            type="url"
            value={clipUrlInput}
            onChange={(e) => setClipUrlInput(e.target.value)}
            placeholder="Or paste direct CORS-enabled .mp4 video URL…"
            style={styles.urlInput}
          />
          <button type="button" onClick={handleLoadDirectUrl} style={styles.loadBtn}>
            Load
          </button>
        </div>

        {clipSrc ? (
          <div style={styles.playerBox}>
            <video
              ref={clipVideoRef}
              src={clipSrc}
              crossOrigin={clipSrc.startsWith('blob:') ? undefined : 'anonymous'}
              controls
              playsInline
              style={styles.clipVideo}
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration || 0;
                setClipDuration(dur);
                setStartSec(0);
                setEndSec(Math.min(dur, 2.5));
                setClipMsg({
                  text: `Video ready (${dur.toFixed(1)}s). Pause at sign start/end and click Set Start / Set End.`,
                  tone: 'neutral',
                });
              }}
              onTimeUpdate={(e) => setClipCurrent(e.currentTarget.currentTime)}
              onError={() =>
                setClipMsg({
                  text: 'Could not load video URL (missing CORS headers or unsupported format). Use "Pick Local Video" or Webcam mode.',
                  tone: 'warn',
                })
              }
            />

            <div style={styles.trimRow}>
              <button
                type="button"
                onClick={() => {
                  const t = Math.round(clipCurrent * 100) / 100;
                  setStartSec(t);
                  if (endSec <= t) setEndSec(Math.min(clipDuration, Math.round((t + 1.5) * 100) / 100));
                }}
                style={styles.trimBtn}>
                Set Start ({startSec.toFixed(2)}s)
              </button>
              <button
                type="button"
                onClick={() => {
                  const t = Math.round(clipCurrent * 100) / 100;
                  setEndSec(Math.max(startSec, t));
                }}
                style={styles.trimBtn}>
                Set End ({endSec.toFixed(2)}s)
              </button>
              <span style={styles.trimInfo}>
                Window: {Math.max(0, endSec - startSec).toFixed(2)}s / {clipDuration.toFixed(1)}s
              </span>
            </div>

            <button
              type="button"
              disabled={extractBusy}
              onClick={handleExtractClip}
              style={{
                ...styles.primaryActionBtn,
                opacity: extractBusy ? 0.65 : 1,
                backgroundColor: '#0F766E',
              }}>
              {extractBusy
                ? extractProgress || 'Extracting landmarks…'
                : `Extract Take #${takeCount + 1} From Clip`}
            </button>
          </div>
        ) : (
          <div style={styles.emptyClipBox}>
            Pick a local sign tutorial video above (e.g. a downloaded .mp4 clip) or paste a direct CORS-enabled .mp4 URL to extract hand landmarks.
          </div>
        )}

        {clipMsg && (
          <div
            style={{
              ...styles.feedbackBox,
              borderColor:
                clipMsg.tone === 'ok'
                  ? 'rgba(45, 212, 191, 0.55)'
                  : clipMsg.tone === 'warn'
                    ? 'rgba(251, 191, 36, 0.65)'
                    : 'rgba(56, 189, 248, 0.5)',
              color:
                clipMsg.tone === 'ok'
                  ? '#2DD4BF'
                  : clipMsg.tone === 'warn'
                    ? '#FBBF24'
                    : '#BAE6FD',
            }}>
            {clipMsg.text}
          </div>
        )}
      </div>
    );
  }

  // ---------------- Render: MANUAL MULTI-TAKE WEBCAM MODE ----------------
  const mirrored = facingMode === 'user';
  const tipIndex = Math.min(takeCount, TAKE_COACHING_TIPS.length - 1);
  const coachingTip = TAKE_COACHING_TIPS[tipIndex];

  return (
    <div style={styles.camRoot}>
      <div style={styles.stageWrap}>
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

        {/* Top badges */}
        <div style={styles.topHud}>
          <div style={styles.badgeGroup}>
            <span style={styles.badge}>
              Takes: {takeCount} / {targetTakes}
            </span>
            {camStatus === 'ready' && (
              <span style={styles.handBadge}>
                {handCount === 0 ? 'No hand' : handCount === 1 ? '1 hand' : '2 hands'}
              </span>
            )}
            {phase === 'recording' && <span style={styles.recPill}>● REC</span>}
            {phase === 'testing' && <span style={styles.testPill}>LIVE TEST</span>}
          </div>
          <button
            type="button"
            onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
            style={styles.flipBtn}>
            Flip
          </button>
        </div>

        {/* Big center countdown overlay */}
        {phase === 'countdown' && countdownNum > 0 && (
          <div style={styles.countdownOverlay}>
            <div style={styles.countdownCircle}>{countdownNum}</div>
            <div style={styles.countdownLabel}>Get ready to sign…</div>
          </div>
        )}

        {/* Loading / error overlay */}
        {camStatus === 'loading' && (
          <div style={styles.overlay}>
            <div style={styles.overlayText}>Starting trainer camera &amp; 2-hand tracker…</div>
          </div>
        )}
        {camStatus === 'error' && (
          <div style={styles.overlay}>
            <div style={styles.overlayTitle}>Camera unavailable</div>
            <div style={styles.overlayText}>{camError}</div>
            <button
              type="button"
              onClick={() => setRetryKey((k) => k + 1)}
              style={styles.retryBtn}>
              Try again
            </button>
          </div>
        )}
      </div>

      {/* Controls & live accuracy feedback bar */}
      <div style={styles.controlsPanel}>
        <div style={styles.tipLine}>
          {recBanner ? (
            <span
              style={{
                color:
                  recTone === 'ok'
                    ? '#2DD4BF'
                    : recTone === 'warn'
                      ? '#FBBF24'
                      : recTone === 'rec'
                        ? '#F87171'
                        : '#BAE6FD',
                fontWeight: 700,
              }}>
              {recBanner}
            </span>
          ) : (
            <span style={{ color: '#94A3B8' }}>{coachingTip}</span>
          )}
        </div>

        <div style={styles.actionRow}>
          {phase === 'recording' || phase === 'countdown' ? (
            <button
              type="button"
              onClick={stopManualRecording}
              style={{ ...styles.primaryActionBtn, backgroundColor: '#DC2626', flex: 1 }}>
              {phase === 'countdown' ? 'Cancel Countdown' : 'Stop & Save Take'}
            </button>
          ) : (
            <button
              type="button"
              disabled={camStatus !== 'ready'}
              onClick={startCaptureWithCountdown}
              style={{
                ...styles.primaryActionBtn,
                backgroundColor: '#0F766E',
                opacity: camStatus === 'ready' ? 1 : 0.5,
                flex: 1.4,
              }}>
              {motion === 'dynamic'
                ? `Record Take #${takeCount + 1} (2s timer)`
                : `Capture Shape #${takeCount + 1} (2s timer)`}
            </button>
          )}

          <button
            type="button"
            disabled={camStatus !== 'ready' || testPrototypes.length === 0 || phase === 'recording' || phase === 'countdown'}
            onClick={toggleLiveTest}
            style={{
              ...styles.secondaryActionBtn,
              backgroundColor: phase === 'testing' ? '#0369A1' : '#1C2630',
              borderColor: phase === 'testing' ? '#38BDF8' : 'rgba(255,255,255,0.16)',
              color: '#F3F6F8',
              opacity: camStatus === 'ready' && testPrototypes.length > 0 ? 1 : 0.45,
              flex: 1,
            }}>
            {phase === 'testing' ? 'Stop Live Test' : 'Test My Sign'}
          </button>
        </div>

        <div style={styles.privacyMicro}>
          On-device processing only — 21-point hand landmarks are captured without storing video.
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  camRoot: {
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#0E1318',
    borderRadius: 16,
    overflow: 'hidden',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    userSelect: 'none',
  },
  stageWrap: {
    position: 'relative',
    flex: 1,
    minHeight: 230,
    backgroundColor: '#0E1318',
    overflow: 'hidden',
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
    top: 10,
    left: 10,
    right: 10,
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
    backgroundColor: 'rgba(14, 19, 24, 0.86)',
    border: '1px solid rgba(255,255,255,0.12)',
    color: '#F3F6F8',
    fontSize: 12,
    fontWeight: 700,
    fontVariantNumeric: 'tabular-nums',
    padding: '4px 10px',
    borderRadius: 999,
  },
  handBadge: {
    backgroundColor: 'rgba(3, 105, 161, 0.34)',
    border: '1px solid rgba(56, 189, 248, 0.45)',
    color: '#BAE6FD',
    fontSize: 11,
    fontWeight: 700,
    padding: '4px 9px',
    borderRadius: 999,
  },
  recPill: {
    backgroundColor: '#DC2626',
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: 800,
    padding: '4px 9px',
    borderRadius: 999,
  },
  testPill: {
    backgroundColor: '#0369A1',
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: 800,
    padding: '4px 9px',
    borderRadius: 999,
  },
  flipBtn: {
    backgroundColor: 'rgba(14, 19, 24, 0.86)',
    color: '#F3F6F8',
    border: '1px solid rgba(255,255,255,0.18)',
    borderRadius: 999,
    padding: '5px 12px',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
  },
  countdownOverlay: {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(14, 19, 24, 0.5)',
    zIndex: 3,
    gap: 8,
  },
  countdownCircle: {
    width: 72,
    height: 72,
    borderRadius: 999,
    backgroundColor: '#D97706',
    color: '#FFFFFF',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 36,
    fontWeight: 800,
    fontVariantNumeric: 'tabular-nums',
    boxShadow: '0 6px 20px rgba(0,0,0,0.45)',
  },
  countdownLabel: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 700,
    textShadow: '0 2px 6px rgba(0,0,0,0.6)',
  },
  overlay: {
    position: 'absolute',
    inset: 0,
    backgroundColor: 'rgba(14, 19, 24, 0.9)',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    gap: 8,
    textAlign: 'center',
    zIndex: 4,
  },
  overlayTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: 700 },
  overlayText: { color: '#94A3B8', fontSize: 13, lineHeight: '19px', maxWidth: 320 },
  retryBtn: {
    marginTop: 6,
    minHeight: 40,
    backgroundColor: '#0F766E',
    color: '#FFFFFF',
    border: 'none',
    borderRadius: 12,
    padding: '8px 18px',
    fontSize: 13,
    fontWeight: 700,
    cursor: 'pointer',
  },
  controlsPanel: {
    padding: '10px 12px 12px',
    backgroundColor: '#151C23',
    borderTop: '1px solid #24303B',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  tipLine: {
    fontSize: 12,
    lineHeight: '17px',
    minHeight: 18,
  },
  actionRow: {
    display: 'flex',
    gap: 8,
    flexWrap: 'wrap',
  },
  primaryActionBtn: {
    border: 'none',
    borderRadius: 12,
    minHeight: 42,
    padding: '10px 14px',
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: 700,
    cursor: 'pointer',
    transition: 'opacity 150ms ease, background-color 150ms ease',
  },
  secondaryActionBtn: {
    border: '1px solid rgba(255,255,255,0.16)',
    borderRadius: 12,
    minHeight: 42,
    padding: '10px 12px',
    fontSize: 13,
    fontWeight: 700,
    cursor: 'pointer',
    transition: 'opacity 150ms ease, background-color 150ms ease',
  },
  privacyMicro: {
    fontSize: 11,
    color: '#94A3B8',
  },
  // Video extractor styles
  videoRoot: {
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    padding: 14,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    backgroundColor: '#0E1318',
    color: '#F3F6F8',
    borderRadius: 16,
    fontFamily: 'system-ui, -apple-system, sans-serif',
    overflowY: 'auto',
  },
  privacyBanner: {
    backgroundColor: 'rgba(45, 212, 191, 0.14)',
    border: '1px solid rgba(45, 212, 191, 0.38)',
    borderRadius: 12,
    padding: '8px 10px',
    fontSize: 12,
    color: '#2DD4BF',
    fontWeight: 700,
  },
  sourceRow: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  fileBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    boxSizing: 'border-box',
    backgroundColor: '#0369A1',
    color: '#FFFFFF',
    padding: '8px 14px',
    borderRadius: 12,
    fontSize: 12.5,
    fontWeight: 700,
    cursor: 'pointer',
  },
  fileTag: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: 600,
  },
  urlRow: {
    display: 'flex',
    gap: 6,
  },
  urlInput: {
    flex: 1,
    backgroundColor: '#151C23',
    border: '1px solid #24303B',
    borderRadius: 12,
    padding: '8px 12px',
    color: '#F3F6F8',
    fontSize: 12.5,
    outline: 'none',
  },
  loadBtn: {
    backgroundColor: '#1C2630',
    color: '#F3F6F8',
    border: '1px solid #24303B',
    borderRadius: 12,
    minHeight: 40,
    padding: '8px 14px',
    fontSize: 12.5,
    fontWeight: 700,
    cursor: 'pointer',
  },
  playerBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  clipVideo: {
    width: '100%',
    maxHeight: 205,
    borderRadius: 12,
    backgroundColor: '#000000',
  },
  trimRow: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  trimBtn: {
    backgroundColor: '#1C2630',
    color: '#BAE6FD',
    border: '1px solid rgba(56, 189, 248, 0.45)',
    borderRadius: 10,
    padding: '6px 10px',
    fontSize: 12,
    fontWeight: 700,
    fontVariantNumeric: 'tabular-nums',
    cursor: 'pointer',
    transition: 'opacity 150ms ease',
  },
  trimInfo: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: 700,
    fontVariantNumeric: 'tabular-nums',
    marginLeft: 'auto',
  },
  emptyClipBox: {
    flex: 1,
    minHeight: 150,
    border: '1px dashed #24303B',
    borderRadius: 12,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
    padding: 18,
    color: '#94A3B8',
    fontSize: 13,
    lineHeight: '19px',
  },
  feedbackBox: {
    border: '1px solid #24303B',
    borderRadius: 12,
    padding: '8px 10px',
    fontSize: 12,
    lineHeight: '17px',
    fontWeight: 600,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
};
