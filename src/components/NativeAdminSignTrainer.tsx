import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  NativeHandTrackerView,
  type NativeLandmarksEvent,
  type NativeTrackerErrorEvent,
  type NativeTrackerReadyEvent,
} from '../../modules/visualingo-hand-tracker';
import type { CustomSign } from '@/lib/types';
import {
  buildCustomSignDemo,
  CUSTOM_SEQ_FRAMES,
  matchCustomDynamic,
  matchCustomStatic,
  medianVector,
  roundVector,
  type RawDemoFrame,
} from '@/recognition/custom-signs';
import { landmarksV1, type Landmark } from '@/recognition/recognizer';
import {
  frameVectorV1,
  MotionSegmenter,
  orderHands,
  sequenceV1,
  type HandObservation,
} from '@/recognition/sequence';

import type { CapturedSignTake } from './AdminSignTrainerDom';

type CapturePhase = 'idle' | 'countdown' | 'recording' | 'testing';

const TAKE_COACHING_TIPS = [
  'Take 1: Perform cleanly centered in front of the camera.',
  'Take 2: Repeat naturally at your normal signing speed.',
  'Take 3: Shift angle or distance slightly for real-world variety.',
  'Take 4: Perform slightly slower or faster to widen tempo tolerance.',
  'Take 5: Final verification take — keep handshape crisp.',
];

export interface NativeAdminSignTrainerProps {
  motion: 'static' | 'dynamic';
  signLabel: string;
  takeCount: number;
  targetTakes: number;
  testPrototypes: number[][];
  suspended?: boolean;
  onCaptureTake: (take: CapturedSignTake) => Promise<void>;
}

function pointsToLandmarks(flat: ArrayLike<number>): Landmark[] | null {
  if (!flat || typeof flat.length !== 'number' || flat.length < 63) return null;
  const pts: Landmark[] = new Array(21);
  for (let i = 0; i < 21; i++) {
    const base = i * 3;
    pts[i] = { x: flat[base], y: flat[base + 1], z: flat[base + 2] };
  }
  return pts;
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

/**
 * Native Android CameraX + MediaPipe C++ multi-take webcam sign trainer.
 * Matches the performance of `NativeHandScanner` (<=720p@30fps preview, 320x240 RGBA analysis,
 * native GPU/CPU MediaPipe LIVE_STREAM, native Canvas skeleton overlay) so Admin Sign
 * registration and live accuracy testing run smoothly on Android devices.
 */
function NativeAdminSignTrainerInner({
  motion,
  signLabel,
  takeCount,
  targetTakes,
  testPrototypes,
  suspended = false,
  onCaptureTake,
}: NativeAdminSignTrainerProps) {
  const [camStatus, setCamStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [camError, setCamError] = useState<string | null>(null);
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [handCount, setHandCount] = useState(0);
  const [perfText, setPerfText] = useState<string | null>(null);
  const [phase, setPhase] = useState<CapturePhase>('idle');
  const [countdownNum, setCountdownNum] = useState(0);
  const [recBanner, setRecBanner] = useState<string | null>(null);
  const [recTone, setRecTone] = useState<'neutral' | 'ok' | 'warn' | 'rec'>('neutral');
  const [retryKey, setRetryKey] = useState(0);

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
    lastHandsReported: -1,
    lastPerfAt: 0,
  });

  useEffect(() => {
    stateRef.current.motion = motion;
    stateRef.current.signLabel = signLabel;
    stateRef.current.takeCount = takeCount;
    stateRef.current.testPrototypes = testPrototypes;
    stateRef.current.onCaptureTake = onCaptureTake;
  }, [motion, signLabel, takeCount, testPrototypes, onCaptureTake]);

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

  const finalizeDynamicRecording = useCallback(
    (now: number) => {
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
        source: 'Admin Camera Trainer',
      });

      setRecBanner(
        `Captured Take #${s.takeCount + 1} (${vecs.length} frames · ${(durationMs / 1000).toFixed(1)}s)`,
      );
      setRecTone('ok');
      s.onCaptureTake({
        vector: roundVector(seqVec, 4),
        hands,
        durationMs,
        demo,
        source: 'webcam',
      }).catch(() => {});
    },
    [resetRecBuffers],
  );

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
      source: 'Admin Camera Trainer',
    });

    setRecBanner(`Captured Shape Take #${s.takeCount + 1}`);
    setRecTone('ok');
    s.onCaptureTake({
      vector: med,
      hands,
      durationMs: 1000,
      demo,
      source: 'webcam',
    }).catch(() => {});
  }, [resetRecBuffers]);

  // Smooth JS clock for countdown and max recording timeout (works even when 0 hands are in frame)
  useEffect(() => {
    if (phase !== 'countdown' && phase !== 'recording') return;
    const id = setInterval(() => {
      const s = stateRef.current;
      const now = Date.now();
      if (s.phase === 'countdown') {
        const remMs = s.countdownUntil - now;
        if (remMs <= 0) {
          s.phase = 'recording';
          s.recStartAt = now;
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
          setCountdownNum((prev) => (prev === sec ? prev : sec));
        }
      } else if (s.phase === 'recording') {
        const elapsed = now - s.recStartAt;
        if (s.motion === 'static' && elapsed >= 2200) {
          finalizeStaticRecording();
        } else if (s.motion === 'dynamic' && elapsed >= 3400) {
          finalizeDynamicRecording(now);
        }
      }
    }, 80);
    return () => clearInterval(id);
  }, [phase, finalizeDynamicRecording, finalizeStaticRecording]);

  const startCaptureWithCountdown = () => {
    const s = stateRef.current;
    resetRecBuffers();
    s.phase = 'countdown';
    s.countdownUntil = Date.now() + 2000;
    setPhase('countdown');
    setCountdownNum(2);
    setRecBanner('Get your hand in starting position…');
    setRecTone('neutral');
  };

  const stopManualRecording = () => {
    const s = stateRef.current;
    if (s.phase === 'recording') {
      if (s.motion === 'dynamic') finalizeDynamicRecording(Date.now());
      else finalizeStaticRecording();
    } else {
      s.phase = 'idle';
      setPhase('idle');
      setCountdownNum(0);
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

  const handleTrackerReady = useCallback((_ev: { nativeEvent: NativeTrackerReadyEvent }) => {
    setCamStatus('ready');
    setCamError(null);
  }, []);

  const handleTrackerError = useCallback((ev: { nativeEvent: NativeTrackerErrorEvent }) => {
    setCamStatus('error');
    setCamError(ev.nativeEvent?.message || 'Unable to start native trainer camera.');
  }, []);

  const handleLandmarks = useCallback(
    (ev: { nativeEvent: NativeLandmarksEvent }) => {
      const s = stateRef.current;
      const payload = ev.nativeEvent;
      const now = Date.now();

      if (payload.fps > 0 && now - s.lastPerfAt >= 900) {
        s.lastPerfAt = now;
        const ms = Math.round(payload.inferMs || 0);
        setPerfText(`${payload.fps} fps · ${ms}ms · ${payload.delegate}`);
      }

      const obs: HandObservation[] = [];
      const rawHands = payload.hands ?? [];
      for (let i = 0; i < rawHands.length; i++) {
        const h = rawHands[i];
        const pts = pointsToLandmarks(h.points);
        if (!pts) continue;
        obs.push({ landmarks: pts, handedness: h.handedness || 'Right' });
      }

      if (obs.length !== s.lastHandsReported) {
        s.lastHandsReported = obs.length;
        setHandCount(obs.length);
      }

      // --- Recording phase ---
      if (s.phase === 'recording') {
        const elapsed = now - s.recStartAt;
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

            // Auto-stop helper: detect motion followed by brief stillness
            if (s.lastFrameVec) {
              const dt = Math.max(0.01, (now - s.lastFrameVec.t) / 1000);
              const sc = (s.lastFrameVec.v[32] + fvec[32]) / 2 || 1;
              const spd =
                Math.hypot(fvec[30] - s.lastFrameVec.v[30], fvec[31] - s.lastFrameVec.v[31]) /
                sc /
                dt;
              const scaleSpd = (Math.abs(fvec[32] - s.lastFrameVec.v[32]) / sc / dt) * 1.4;
              const effSpd = Math.max(spd, scaleSpd);
              if (effSpd > 0.75) {
                s.hadMotion = true;
                s.restSince = null;
              } else if (s.hadMotion && effSpd < 0.35) {
                if (s.restSince === null) s.restSince = now;
              } else {
                s.restSince = null;
              }
            }
            s.lastFrameVec = { t: now, v: fvec };
          }
        }

        const restedAfterMotion =
          s.hadMotion &&
          s.restSince !== null &&
          now - s.restSince >= 450 &&
          elapsed >= 450 &&
          s.dynVecs.length >= 8;
        if (restedAfterMotion || elapsed >= 3400) {
          finalizeDynamicRecording(now);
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
          if (now - s.lastTestReportAt < 180) return;
          s.lastTestReportAt = now;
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
          const seg = s.testSegmenter.push(payload.timestampMs || now, fvec);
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
    },
    [finalizeDynamicRecording, finalizeStaticRecording],
  );

  if (!NativeHandTrackerView) return null;

  const accentColor: 'idle' | 'motion' | 'recording' | 'match' =
    phase === 'recording'
      ? 'recording'
      : phase === 'testing'
        ? 'match'
        : phase === 'countdown'
          ? 'motion'
          : 'idle';

  const tipIndex = Math.min(takeCount, TAKE_COACHING_TIPS.length - 1);
  const coachingTip = TAKE_COACHING_TIPS[tipIndex];

  const bannerColor =
    recTone === 'ok'
      ? '#2DD4BF'
      : recTone === 'warn'
        ? '#FBBF24'
        : recTone === 'rec'
          ? '#F87171'
          : '#BAE6FD';

  const testDisabled =
    camStatus !== 'ready' ||
    testPrototypes.length === 0 ||
    phase === 'recording' ||
    phase === 'countdown';

  return (
    <View style={styles.camRoot}>
      <View style={styles.stageWrap}>
        <NativeHandTrackerView
          key={retryKey}
          facing={facing}
          paused={false}
          suspended={suspended}
          maxHands={2}
          accentColor={accentColor}
          style={StyleSheet.absoluteFill}
          onLandmarks={handleLandmarks}
          onTrackerReady={handleTrackerReady}
          onTrackerError={handleTrackerError}
        />

        {/* Top HUD */}
        <View style={styles.topHud} pointerEvents="box-none">
          <View style={styles.badgeGroup} pointerEvents="none">
            <View style={styles.badge}>
              <Text style={styles.badgeText}>
                Takes: {takeCount} / {targetTakes}
              </Text>
            </View>
            {camStatus === 'ready' && !suspended && (
              <View style={styles.handBadge}>
                <Text style={styles.handBadgeText}>
                  {handCount === 0 ? 'No hand' : handCount === 1 ? '1 hand' : '2 hands'}
                </Text>
              </View>
            )}
            {camStatus === 'ready' && !suspended && perfText && (
              <View style={styles.perfBadge}>
                <Text style={styles.perfBadgeText}>{perfText}</Text>
              </View>
            )}
            {phase === 'recording' && (
              <View style={styles.recPill}>
                <Text style={styles.pillText}>● REC</Text>
              </View>
            )}
            {phase === 'testing' && (
              <View style={styles.testPill}>
                <Text style={styles.pillText}>LIVE TEST</Text>
              </View>
            )}
          </View>

          <Pressable
            onPress={() => setFacing((m) => (m === 'front' ? 'back' : 'front'))}
            style={styles.flipBtn}
            accessibilityLabel="Flip trainer camera">
            <Text style={styles.flipBtnText}>Flip</Text>
          </Pressable>
        </View>

        {/* Big center countdown overlay */}
        {phase === 'countdown' && countdownNum > 0 && (
          <View style={styles.countdownOverlay} pointerEvents="none">
            <View style={styles.countdownCircle}>
              <Text style={styles.countdownNum}>{countdownNum}</Text>
            </View>
            <Text style={styles.countdownLabel}>Get ready to sign…</Text>
          </View>
        )}

        {/* Loading / error overlay */}
        {camStatus === 'loading' && !suspended && (
          <View style={styles.overlay} pointerEvents="none">
            <Text style={styles.overlayText}>Starting native trainer camera…</Text>
          </View>
        )}
        {camStatus === 'error' && (
          <View style={styles.overlay}>
            <Text style={styles.overlayTitle}>Camera unavailable</Text>
            <Text style={styles.overlayText}>{camError}</Text>
            <Pressable
              onPress={() => {
                setCamStatus('loading');
                setCamError(null);
                setRetryKey((k) => k + 1);
              }}
              style={styles.retryBtn}>
              <Text style={styles.retryBtnText}>Try again</Text>
            </Pressable>
          </View>
        )}
      </View>

      {/* Controls & live accuracy feedback bar */}
      <View style={styles.controlsPanel}>
        <Text
          style={[
            styles.tipLine,
            recBanner ? { color: bannerColor, fontWeight: '700' } : { color: '#94A3B8' },
          ]}>
          {recBanner ?? coachingTip}
        </Text>

        <View style={styles.actionRow}>
          {phase === 'recording' || phase === 'countdown' ? (
            <Pressable
              onPress={stopManualRecording}
              style={[styles.primaryActionBtn, { backgroundColor: '#DC2626', flex: 1 }]}>
              <Text style={styles.actionBtnText}>
                {phase === 'countdown' ? 'Cancel Countdown' : 'Stop & Save Take'}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              disabled={camStatus !== 'ready'}
              onPress={startCaptureWithCountdown}
              style={[
                styles.primaryActionBtn,
                {
                  backgroundColor: '#0F766E',
                  opacity: camStatus === 'ready' ? 1 : 0.5,
                  flex: 1.4,
                },
              ]}>
              <Text style={styles.actionBtnText}>
                {motion === 'dynamic'
                  ? `Record Take #${takeCount + 1} (2s timer)`
                  : `Capture Shape #${takeCount + 1} (2s timer)`}
              </Text>
            </Pressable>
          )}

          <Pressable
            disabled={testDisabled}
            onPress={toggleLiveTest}
            style={[
              styles.secondaryActionBtn,
              {
                backgroundColor: phase === 'testing' ? '#0369A1' : '#1C2630',
                borderColor: phase === 'testing' ? '#38BDF8' : 'rgba(255,255,255,0.16)',
                opacity: testDisabled ? 0.45 : 1,
                flex: 1,
              },
            ]}>
            <Text style={styles.actionBtnText}>
              {phase === 'testing' ? 'Stop Live Test' : 'Test My Sign'}
            </Text>
          </Pressable>
        </View>

        <Text style={styles.privacyMicro}>
          On-device processing only — 21-point hand landmarks are captured without storing video.
        </Text>
      </View>
    </View>
  );
}

export const NativeAdminSignTrainer = React.memo(NativeAdminSignTrainerInner);

const styles = StyleSheet.create({
  camRoot: {
    flex: 1,
    backgroundColor: '#0E1318',
  },
  stageWrap: {
    flex: 1,
    minHeight: 230,
    backgroundColor: '#0E1318',
    overflow: 'hidden',
  },
  topHud: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  badgeGroup: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  badge: {
    backgroundColor: 'rgba(14, 19, 24, 0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    color: '#F3F6F8',
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  handBadge: {
    backgroundColor: 'rgba(3, 105, 161, 0.34)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.45)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  handBadgeText: {
    color: '#BAE6FD',
    fontSize: 11,
    fontWeight: '700',
  },
  perfBadge: {
    backgroundColor: 'rgba(14, 19, 24, 0.8)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
  },
  perfBadgeText: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '700',
  },
  recPill: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  testPill: {
    backgroundColor: '#0369A1',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  flipBtn: {
    backgroundColor: 'rgba(14, 19, 24, 0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  flipBtnText: {
    color: '#F3F6F8',
    fontSize: 12,
    fontWeight: '700',
  },
  countdownOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(14, 19, 24, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  countdownCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#D97706',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countdownNum: {
    color: '#FFFFFF',
    fontSize: 36,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  countdownLabel: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(14, 19, 24, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    gap: 8,
  },
  overlayTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  overlayText: {
    color: '#94A3B8',
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 320,
  },
  retryBtn: {
    marginTop: 6,
    minHeight: 40,
    backgroundColor: '#0F766E',
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  controlsPanel: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: '#151C23',
    borderTopWidth: 1,
    borderTopColor: '#24303B',
    gap: 8,
  },
  tipLine: {
    fontSize: 12,
    lineHeight: 17,
    minHeight: 18,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryActionBtn: {
    borderRadius: 12,
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryActionBtn: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    borderRadius: 12,
    minHeight: 42,
    paddingHorizontal: 10,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  privacyMicro: {
    fontSize: 11,
    color: '#94A3B8',
  },
});
