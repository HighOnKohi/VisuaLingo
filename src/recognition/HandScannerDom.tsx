'use dom';

import type { HandLandmarker as HandLandmarkerInstance } from '@mediapipe/tasks-vision';
import React, { useEffect, useRef, useState } from 'react';

import { getRecognizer } from './models';
import { landmarksV1, PredictionSmoother } from './recognizer';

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

export interface HandScannerDomProps {
  language: 'asl' | 'fsl';
  targetLabel?: string | null;
  allowedLabels?: string[] | null;
  paused?: boolean;
  onPrediction?: (label: string | null, confidence: number, source: 'model' | 'starter') => Promise<void>;
  onMatch?: (label: string) => Promise<void>;
  onReady?: (source: 'model' | 'starter', labels: string[]) => Promise<void>;
  dom?: import('expo/dom').DOMProps;
}

type Status = 'loading' | 'ready' | 'error';

export default function HandScannerDom({
  language,
  targetLabel = null,
  allowedLabels = null,
  paused = false,
  onPrediction,
  onMatch,
  onReady,
}: HandScannerDomProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [detected, setDetected] = useState<{ label: string | null; confidence: number }>({
    label: null,
    confidence: 0,
  });
  const [holdState, setHoldState] = useState<{ key: string; pct: number }>({ key: '', pct: 0 });
  const [retryKey, setRetryKey] = useState(0);

  const targetKey = `${language}:${targetLabel ?? ''}`;
  const holdProgress = holdState.key === targetKey ? holdState.pct : 0;

  // Keep latest props in a ref via useEffect so the rAF loop sees fresh values without restarting.
  const propsRef = useRef({ language, targetLabel, allowedLabels, paused, onPrediction, onMatch });
  useEffect(() => {
    propsRef.current = { language, targetLabel, allowedLabels, paused, onPrediction, onMatch };
  }, [language, targetLabel, allowedLabels, paused, onPrediction, onMatch]);

  const matchedForTargetRef = useRef<string | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const lastReportedRef = useRef<{ label: string | null; at: number }>({ label: null, at: 0 });

  const recognizer = getRecognizer(language);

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
            numHands: 1,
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

          const { language: lang, targetLabel: target, allowedLabels: allowed, paused: isPaused } = propsRef.current;
          if (isPaused) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            return;
          }

          if (v.currentTime === lastVideoTime) return;
          lastVideoTime = v.currentTime;

          const now = performance.now();
          const result = landmarker.detectForVideo(v, now);
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          const hand = result.landmarks?.[0];
          const handednessList = result.handedness?.[0] ?? result.handednesses?.[0];
          const handedness = handednessList?.[0]?.categoryName ?? 'Right';

          if (!hand || hand.length !== 21) {
            smoother.push(null);
            holdStartRef.current = null;
            setHoldState({ key: `${lang}:${target ?? ''}`, pct: 0 });
            setDetected((prev) => (prev.label === null ? prev : { label: null, confidence: 0 }));
            if (lastReportedRef.current.label !== null && now - lastReportedRef.current.at > 250) {
              lastReportedRef.current = { label: null, at: now };
              propsRef.current.onPrediction?.(null, 0, getRecognizer(lang).source).catch(() => {});
            }
            return;
          }

          const rec = getRecognizer(lang);
          const features = landmarksV1(hand, handedness);
          const pred = rec.predict(features, allowed);
          const smoothLabel = smoother.push(pred.label);

          const isTargetHit = Boolean(
            target && (pred.matches.includes(target) || smoothLabel === target),
          );

          // Draw skeleton in unmirrored canvas coordinates (CSS mirrors the canvas with the video).
          const stroke = isTargetHit ? '#58CC02' : '#1CB0F6';
          ctx.lineWidth = 3;
          ctx.strokeStyle = stroke;
          for (const conn of HandLandmarker.HAND_CONNECTIONS) {
            const a = hand[conn.start];
            const b = hand[conn.end];
            if (!a || !b) continue;
            ctx.beginPath();
            ctx.moveTo(a.x * canvas.width, a.y * canvas.height);
            ctx.lineTo(b.x * canvas.width, b.y * canvas.height);
            ctx.stroke();
          }
          ctx.fillStyle = isTargetHit ? '#A5ED6E' : '#FFFFFF';
          for (const pt of hand) {
            ctx.beginPath();
            ctx.arc(pt.x * canvas.width, pt.y * canvas.height, 4.5, 0, Math.PI * 2);
            ctx.fill();
          }

          const displayLabel = isTargetHit && target ? target : smoothLabel;
          setDetected((prev) =>
            prev.label === displayLabel && Math.abs(prev.confidence - pred.confidence) < 0.05
              ? prev
              : { label: displayLabel, confidence: pred.confidence },
          );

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
        <span style={styles.badge}>
          {recognizer.source === 'model' ? `${language.toUpperCase()} Model` : 'Starter Recognizer'}
        </span>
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
          <div style={styles.pill}>
            <span style={styles.pillLabel}>
              {detected.label ? detected.label : 'Show your hand…'}
            </span>
            {detected.label && (
              <span style={styles.pillConf}>{Math.round(detected.confidence * 100)}%</span>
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
          <div style={styles.overlayText}>Starting camera &amp; hand tracker…</div>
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
  badge: {
    backgroundColor: 'rgba(19, 31, 36, 0.72)',
    color: '#F1F7FB',
    fontSize: 12,
    fontWeight: 700,
    padding: '5px 10px',
    borderRadius: 999,
    backdropFilter: 'blur(6px)',
  },
  flipBtn: {
    backgroundColor: 'rgba(19, 31, 36, 0.72)',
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
    backgroundColor: 'rgba(19, 31, 36, 0.82)',
    color: '#FFFFFF',
    padding: '8px 16px',
    borderRadius: 999,
    backdropFilter: 'blur(6px)',
  },
  pillLabel: {
    fontSize: 16,
    fontWeight: 800,
    letterSpacing: 0.4,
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
