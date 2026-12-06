'use dom';

import type { HandLandmarker as HandLandmarkerInstance } from '@mediapipe/tasks-vision';
import React, { useEffect, useRef, useState } from 'react';

import { evaluateDynamicSegment, getDynamicSource, getRecognizer } from './models';
import { landmarksV1, PredictionSmoother } from './recognizer';
import {
  frameVectorV1,
  MotionSegmenter,
  orderHands,
  type HandObservation,
} from './sequence';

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

let visionModulePromise: Promise<VisionModule> | null = null;
function loadVisionModule(): Promise<VisionModule> {
  if (!visionModulePromise) {
    // Native browser dynamic import avoids Metro trying to parse MediaPipe's internal import(t.toString()).
    const nativeImport = new Function('u', 'return import(u)') as (u: string) => Promise<VisionModule>;
    visionModulePromise = nativeImport(DEFAULT_BUNDLE_URL);
  }
  return visionModulePromise;
}

const HOLD_MS = 750;
const DYNAMIC_FLASH_MS = 1400;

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

export interface HandScannerDomProps {
  language: 'asl' | 'fsl';
  targetLabel?: string | null;
  allowedLabels?: string[] | null;
  paused?: boolean;
  enableDynamic?: boolean;
  onPrediction?: (label: string | null, confidence: number, source: 'model' | 'starter') => Promise<void>;
  onMatch?: (label: string) => Promise<void>;
  onReady?: (source: 'model' | 'starter', labels: string[]) => Promise<void>;
  onDynamicResult?: (result: DynamicResultPayload) => Promise<void>;
  onHandState?: (state: HandStatePayload) => Promise<void>;
  dom?: import('expo/dom').DOMProps;
}

type Status = 'loading' | 'ready' | 'error';

interface HudBanner {
  text: string;
  confidence: number | null;
  tone: 'neutral' | 'match' | 'motion' | 'uncertain';
}

export default function HandScannerDom({
  language,
  targetLabel = null,
  allowedLabels = null,
  paused = false,
  enableDynamic = true,
  onPrediction,
  onMatch,
  onReady,
  onDynamicResult,
  onHandState,
}: HandScannerDomProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [handCount, setHandCount] = useState(0);
  const [hud, setHud] = useState<HudBanner>({
    text: 'Show your hand…',
    confidence: null,
    tone: 'neutral',
  });
  const [holdState, setHoldState] = useState<{ key: string; pct: number }>({ key: '', pct: 0 });
  const [retryKey, setRetryKey] = useState(0);

  const targetKey = `${language}:${targetLabel ?? ''}`;
  const holdProgress = holdState.key === targetKey ? holdState.pct : 0;

  // Keep latest props in a ref via useEffect so the rAF loop sees fresh values without restarting.
  const propsRef = useRef({
    language,
    targetLabel,
    allowedLabels,
    paused,
    enableDynamic,
    onPrediction,
    onMatch,
    onDynamicResult,
    onHandState,
  });
  useEffect(() => {
    propsRef.current = {
      language,
      targetLabel,
      allowedLabels,
      paused,
      enableDynamic,
      onPrediction,
      onMatch,
      onDynamicResult,
      onHandState,
    };
  }, [
    language,
    targetLabel,
    allowedLabels,
    paused,
    enableDynamic,
    onPrediction,
    onMatch,
    onDynamicResult,
    onHandState,
  ]);

  const matchedForTargetRef = useRef<string | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const lastReportedRef = useRef<{ label: string | null; at: number }>({ label: null, at: 0 });
  const lastHandStateRef = useRef<{ handCount: number; isMoving: boolean }>({
    handCount: 0,
    isMoving: false,
  });
  const flashRef = useRef<{ until: number; banner: HudBanner } | null>(null);

  const recognizer = getRecognizer(language);
  const dynSource = getDynamicSource(language);

  useEffect(() => {
    matchedForTargetRef.current = null;
    holdStartRef.current = null;
  }, [targetLabel, language]);

  useEffect(() => {
    onReady?.(recognizer.source, Array.from(recognizer.labels)).catch(() => {});
  }, [language, onReady, recognizer]);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let landmarker: HandLandmarkerInstance | null = null;
    let rafId = 0;
    const smoother = new PredictionSmoother(6);
    const segmenter = new MotionSegmenter();

    async function init() {
      setStatus('loading');
      setErrorMsg(null);
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera access is not available in this browser or context (HTTPS required).');
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const { FilesetResolver, HandLandmarker } = await loadVisionModule();
        if (cancelled) return;
        const vision = await FilesetResolver.forVisionTasks(DEFAULT_WASM_URL);
        if (cancelled) return;

        const createWith = (delegate: 'GPU' | 'CPU') =>
          HandLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: DEFAULT_MODEL_URL, delegate },
            runningMode: 'VIDEO',
            numHands: 2,
            minHandDetectionConfidence: 0.5,
            minHandPresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          });

        try {
          landmarker = await createWith('GPU');
        } catch {
          landmarker = await createWith('CPU');
        }
        if (cancelled) {
          landmarker.close();
          return;
        }

        setStatus('ready');
        let lastVideoTime = -1;

        const drawHand = (
          ctx: CanvasRenderingContext2D,
          canvas: HTMLCanvasElement,
          pts: { x: number; y: number; z: number }[],
          stroke: string,
          dot: string,
        ) => {
          ctx.lineWidth = 3;
          ctx.strokeStyle = stroke;
          for (const conn of HandLandmarker.HAND_CONNECTIONS) {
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
            ctx.arc(pt.x * canvas.width, pt.y * canvas.height, 4.5, 0, Math.PI * 2);
            ctx.fill();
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

        const updateHud = (next: HudBanner) => {
          setHud((prev) =>
            prev.text === next.text &&
            prev.tone === next.tone &&
            Math.abs((prev.confidence ?? -1) - (next.confidence ?? -1)) < 0.05
              ? prev
              : next,
          );
        };

        const loop = () => {
          if (cancelled) return;
          rafId = requestAnimationFrame(loop);

          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (!v || !canvas || !landmarker || v.readyState < 2) return;

          if (canvas.width !== v.videoWidth || canvas.height !== v.videoHeight) {
            canvas.width = v.videoWidth || 640;
            canvas.height = v.videoHeight || 480;
          }

          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          const {
            language: lang,
            targetLabel: target,
            allowedLabels: allowed,
            paused: isPaused,
            enableDynamic: dynEnabled,
          } = propsRef.current;
          if (isPaused) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            segmenter.reset();
            reportHandState(0, false);
            return;
          }

          if (v.currentTime === lastVideoTime) return;
          lastVideoTime = v.currentTime;

          const now = performance.now();
          const result = landmarker.detectForVideo(v, now);
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          const rawHands = result.landmarks ?? [];
          const handednessAll = result.handedness ?? result.handednesses ?? [];
          const observations: HandObservation[] = [];
          for (let i = 0; i < rawHands.length; i++) {
            const pts = rawHands[i];
            if (!pts || pts.length !== 21) continue;
            const handed = handednessAll[i]?.[0]?.categoryName ?? 'Right';
            observations.push({ landmarks: pts, handedness: handed });
          }

          if (observations.length === 0) {
            smoother.push(null);
            holdStartRef.current = null;
            setHoldState({ key: `${lang}:${target ?? ''}`, pct: 0 });

            if (dynEnabled) {
              const finished = segmenter.push(now, null);
              if (finished) {
                const evalRes = evaluateDynamicSegment(lang, finished);
                if (evalRes.source !== 'none') {
                  const lbl = evalRes.prediction.label;
                  const uncertain = lbl === null;
                  if (lbl) {
                    flashRef.current = {
                      until: now + DYNAMIC_FLASH_MS,
                      banner: { text: lbl, confidence: evalRes.prediction.confidence, tone: 'match' },
                    };
                    if (target && lbl === target && matchedForTargetRef.current !== target) {
                      matchedForTargetRef.current = target;
                      propsRef.current.onMatch?.(target).catch(() => {});
                    }
                  } else {
                    flashRef.current = {
                      until: now + 1100,
                      banner: { text: 'Sign not recognized', confidence: null, tone: 'uncertain' },
                    };
                  }
                  propsRef.current
                    .onDynamicResult?.({
                      label: lbl,
                      confidence: evalRes.prediction.confidence,
                      source: evalRes.source,
                      uncertain,
                      handCount: 0,
                    })
                    .catch(() => {});
                }
              }
            }

            reportHandState(0, false);
            if (flashRef.current && now < flashRef.current.until) {
              updateHud(flashRef.current.banner);
            } else {
              updateHud({ text: 'Show your hand…', confidence: null, tone: 'neutral' });
            }

            if (lastReportedRef.current.label !== null && now - lastReportedRef.current.at > 250) {
              lastReportedRef.current = { label: null, at: now };
              propsRef.current.onPrediction?.(null, 0, getRecognizer(lang).source).catch(() => {});
            }
            return;
          }

          const { a: primary, b: secondary } = orderHands(observations);
          if (!primary) return;

          // Static recognition on primary hand (preserves landmarks_v1 contract)
          const rec = getRecognizer(lang);
          const features = landmarksV1(primary.landmarks, primary.handedness);
          const pred = rec.predict(features, allowed);
          const smoothLabel = smoother.push(pred.label);

          const isTargetHit = Boolean(
            target && (pred.matches.includes(target) || smoothLabel === target),
          );

          // Dynamic motion segmentation over 1 or 2 hands
          let isMoving = false;
          if (dynEnabled) {
            const vec = frameVectorV1(observations);
            const finished = segmenter.push(now, vec);
            isMoving = segmenter.isMoving;
            if (finished) {
              const evalRes = evaluateDynamicSegment(lang, finished);
              if (evalRes.source !== 'none') {
                const lbl = evalRes.prediction.label;
                const uncertain = lbl === null;
                if (lbl) {
                  flashRef.current = {
                    until: now + DYNAMIC_FLASH_MS,
                    banner: { text: lbl, confidence: evalRes.prediction.confidence, tone: 'match' },
                  };
                  if (target && lbl === target && matchedForTargetRef.current !== target) {
                    matchedForTargetRef.current = target;
                    propsRef.current.onMatch?.(target).catch(() => {});
                  }
                } else {
                  flashRef.current = {
                    until: now + 1100,
                    banner: { text: 'Sign not recognized', confidence: null, tone: 'uncertain' },
                  };
                }
                propsRef.current
                  .onDynamicResult?.({
                    label: lbl,
                    confidence: evalRes.prediction.confidence,
                    source: evalRes.source,
                    uncertain,
                    handCount: observations.length,
                  })
                  .catch(() => {});
              }
            }
          }

          reportHandState(observations.length, isMoving);

          // Draw primary & secondary skeletons (CSS mirrors canvas with video)
          drawHand(
            ctx,
            canvas,
            primary.landmarks,
            isTargetHit ? '#58CC02' : '#1CB0F6',
            isTargetHit ? '#A5ED6E' : '#FFFFFF',
          );
          if (secondary) {
            drawHand(
              ctx,
              canvas,
              secondary.landmarks,
              isTargetHit ? '#58CC02' : '#CE82FF',
              isTargetHit ? '#A5ED6E' : '#F1E2FF',
            );
          }

          const displayLabel = isTargetHit && target ? target : smoothLabel;

          if (flashRef.current && now < flashRef.current.until) {
            updateHud(flashRef.current.banner);
          } else if (isMoving && dynEnabled && getDynamicSource(lang) !== 'none') {
            updateHud({ text: 'Tracking motion…', confidence: null, tone: 'motion' });
          } else if (displayLabel) {
            updateHud({
              text: displayLabel,
              confidence: pred.confidence,
              tone: isTargetHit ? 'match' : 'neutral',
            });
          } else {
            updateHud({ text: 'Hand detected — hold steady or sign', confidence: null, tone: 'neutral' });
          }

          if (
            displayLabel !== lastReportedRef.current.label ||
            now - lastReportedRef.current.at > 300
          ) {
            lastReportedRef.current = { label: displayLabel, at: now };
            propsRef.current.onPrediction?.(displayLabel, pred.confidence, rec.source).catch(() => {});
          }

          if (target) {
            const key = `${lang}:${target}`;
            if (isTargetHit) {
              if (holdStartRef.current === null) holdStartRef.current = now;
              const pct = Math.min(1, (now - holdStartRef.current) / HOLD_MS);
              setHoldState({ key, pct });
              if (pct >= 1 && matchedForTargetRef.current !== target) {
                matchedForTargetRef.current = target;
                propsRef.current.onMatch?.(target).catch(() => {});
              }
            } else {
              holdStartRef.current = null;
              setHoldState({ key, pct: 0 });
            }
          }
        };

        rafId = requestAnimationFrame(loop);
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(err instanceof Error ? err.message : 'Unable to start camera.');
        }
      }
    }

    init();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (landmarker) landmarker.close();
    };
  }, [facingMode, retryKey]);

  const mirrored = facingMode === 'user';
  const modelBadge =
    recognizer.source === 'model' || dynSource === 'model'
      ? `${language.toUpperCase()} Model`
      : `${language.toUpperCase()} Starter`;

  const pillBorder =
    hud.tone === 'match'
      ? '1px solid rgba(88, 204, 2, 0.7)'
      : hud.tone === 'motion'
        ? '1px solid rgba(28, 176, 246, 0.7)'
        : hud.tone === 'uncertain'
          ? '1px solid rgba(255, 150, 0, 0.75)'
          : '1px solid rgba(255, 255, 255, 0.12)';

  return (
    <div style={styles.root}>
      <video
        ref={videoRef}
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
              {handCount === 0 ? 'No hand' : handCount === 1 ? '1 hand' : '2 hands'}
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

      {/* Bottom detection pill + hold progress */}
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
                      ? '#8BE0FF'
                      : '#FFFFFF',
              }}>
              {hud.text}
            </span>
            {hud.confidence !== null && (
              <span style={styles.pillConf}>{Math.round(hud.confidence * 100)}%</span>
            )}
          </div>
          {targetLabel && (
            <div style={styles.holdTrack}>
              <div
                style={{
                  ...styles.holdFill,
                  width: `${Math.round(holdProgress * 100)}%`,
                }}
              />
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
    zIndex: 2,
  },
  badgeGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
  },
  badge: {
    backgroundColor: 'rgba(19, 31, 36, 0.76)',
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
  flipBtn: {
    backgroundColor: 'rgba(19, 31, 36, 0.76)',
    color: '#FFFFFF',
    border: '1px solid rgba(255,255,255,0.2)',
    borderRadius: 999,
    padding: '5px 12px',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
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
    backgroundColor: 'rgba(19, 31, 36, 0.84)',
    color: '#FFFFFF',
    padding: '8px 16px',
    borderRadius: 999,
    backdropFilter: 'blur(6px)',
  },
  pillLabel: {
    fontSize: 15,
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
    height: 8,
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderRadius: 999,
    overflow: 'hidden',
  },
  holdFill: {
    height: '100%',
    backgroundColor: '#58CC02',
    transition: 'width 60ms linear',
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
