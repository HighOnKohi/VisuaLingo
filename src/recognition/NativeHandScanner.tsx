import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  NativeHandTrackerView,
  type NativeLandmarksEvent,
  type NativeTrackerErrorEvent,
  type NativeTrackerReadyEvent,
} from '../../modules/visualingo-hand-tracker';
import { findVocabById } from '@/content/vocabulary';
import type { BuiltInSignSetting, CustomSign, SignLanguage } from '@/lib/types';

import { builtInSignSettingsSignature } from './built-in-signs';
import { customSignsSignature } from './custom-signs';
import type {
  DynamicResultPayload,
  EngineTelemetryPayload,
  HandStatePayload,
} from './HandScannerDom';
import { getDynamicClassifier, getRecognizer } from './models';
import { type RecognitionMode } from './modes';
import type { Landmark } from './recognizer';
import type { HandObservation } from './sequence';
import {
  TemporalRecognitionEngine,
  type EngineState,
  type RecognitionEvent,
} from './temporal-engine';

const EVENT_FLASH_MS = 1350;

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

interface HudBanner {
  text: string;
  confidence: number | null;
  tone: 'neutral' | 'match' | 'motion' | 'uncertain' | 'cooldown';
  stateLabel: string;
}

export interface NativeHandScannerProps {
  language: SignLanguage;
  mode: RecognitionMode;
  targetLabel: string | null;
  allowedLabels: string[] | null;
  customSigns: CustomSign[];
  builtInSignSettings?: BuiltInSignSetting[];
  paused: boolean;
  suspended: boolean;
  compactHud?: boolean;
  enableDynamic: boolean;
  onPrediction?: (label: string | null, confidence: number, source: 'model' | 'starter') => void;
  onMatch?: (label: string) => void;
  onReady?: (source: 'model' | 'starter', labels: string[]) => void;
  onDynamicResult?: (result: DynamicResultPayload) => void;
  onHandState?: (state: HandStatePayload) => void;
  onRecognitionEvent?: (event: RecognitionEvent) => void;
  onEngineState?: (telemetry: EngineTelemetryPayload) => void;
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

function formatHudLabel(language: SignLanguage, label: string): string {
  if (!label || label.length <= 2) return label;
  return findVocabById(language, label)?.filipino ?? label;
}

function NativeHandScannerInner({
  language,
  mode,
  targetLabel,
  allowedLabels,
  customSigns,
  builtInSignSettings = [],
  paused,
  suspended,
  compactHud = false,
  enableDynamic,
  onPrediction,
  onMatch,
  onReady,
  onDynamicResult,
  onHandState,
  onRecognitionEvent,
  onEngineState,
}: NativeHandScannerProps) {
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [handCount, setHandCount] = useState(0);
  const [accentTone, setAccentTone] = useState<'idle' | 'motion' | 'match' | 'cooldown'>('idle');
  const [hud, setHud] = useState<HudBanner>({
    text: 'Show your hand…',
    confidence: null,
    tone: 'neutral',
    stateLabel: 'Idle',
  });
  const [retryKey, setRetryKey] = useState(0);

  // Direct Animated.Value drives hold progress bar with zero React re-renders per frame.
  const [holdAnim] = useState(() => new Animated.Value(0));

  const disabledSignIds = useMemo(
    () => builtInSignSettings.filter((s) => !s.is_enabled).map((s) => s.sign_id),
    [builtInSignSettings],
  );

  const recognizer = useMemo(
    () => getRecognizer(language, customSigns, disabledSignIds),
    [language, customSigns, disabledSignIds],
  );

  // Keep 2-hand tracking active across Mixed/Static/Dynamic switches so toggling modes
  // never closes & recreates the native MediaPipe HandLandmarker mid-session.
  const maxHands: 1 | 2 = useMemo(() => {
    if (mode === 'alphabet' && !enableDynamic) return 1;
    if (targetLabel) {
      if (targetLabel.length <= 2) return 1;
      const vocab = findVocabById(language, targetLabel);
      if (vocab && vocab.hands === 1) return 1;
    }
    return 2;
  }, [mode, enableDynamic, targetLabel, language]);

  const effectiveMode: RecognitionMode =
    !enableDynamic && mode !== 'alphabet' && mode !== 'static' ? 'static' : mode;

  // Keep latest callbacks & props in a ref updated in useEffect (React Compiler compliant).
  const latestRef = useRef({
    language,
    mode: effectiveMode,
    targetLabel,
    allowedLabels,
    customSigns,
    paused,
    enableDynamic,
    staticSource: recognizer.source,
    onPrediction,
    onMatch,
    onDynamicResult,
    onHandState,
    onRecognitionEvent,
    onEngineState,
  });
  useEffect(() => {
    latestRef.current = {
      language,
      mode: effectiveMode,
      targetLabel,
      allowedLabels,
      customSigns,
      paused,
      enableDynamic,
      staticSource: recognizer.source,
      onPrediction,
      onMatch,
      onDynamicResult,
      onHandState,
      onRecognitionEvent,
      onEngineState,
    };
  }, [
    language,
    effectiveMode,
    targetLabel,
    allowedLabels,
    customSigns,
    paused,
    enableDynamic,
    recognizer.source,
    onPrediction,
    onMatch,
    onDynamicResult,
    onHandState,
    onRecognitionEvent,
    onEngineState,
  ]);

  // Persistent temporal recognition engine configured cleanly when language/mode/signs change.
  const engineRef = useRef<TemporalRecognitionEngine | null>(null);
  const configKey = `${language}|${effectiveMode}|${targetLabel ?? ''}|${enableDynamic}|${allowedLabels?.join(',') ?? ''}|${customSignsSignature(customSigns)}|${builtInSignSettingsSignature(builtInSignSettings)}`;
  const prevConfigKeyRef = useRef<string>('');

  const matchedForTargetRef = useRef<string | null>(null);
  const flashRef = useRef<{ until: number; banner: HudBanner } | null>(null);
  const lastHudRef = useRef<HudBanner>({
    text: 'Show your hand…',
    confidence: null,
    tone: 'neutral',
    stateLabel: 'Idle',
  });
  const lastAccentRef = useRef<'idle' | 'motion' | 'match' | 'cooldown'>('idle');
  const lastHandStateRef = useRef<{ handCount: number; isMoving: boolean }>({
    handCount: 0,
    isMoving: false,
  });
  const lastPredRef = useRef<{ label: string | null; confidence: number }>({
    label: null,
    confidence: 0,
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
    mode: effectiveMode,
    handCount: -1,
    isMoving: false,
    liveLabel: null,
    holdBucket: -1,
    perfEmitAt: 0,
  });

  // Sync engine configuration & reset match/hold state whenever inputs change
  useEffect(() => {
    const dynCls = enableDynamic
      ? getDynamicClassifier(language, customSigns, disabledSignIds)
      : {
          source: 'none' as const,
          labels: [],
          classify: () => ({ label: null, confidence: 0, best: null, margin: 0 }),
        };

    if (!engineRef.current) {
      engineRef.current = new TemporalRecognitionEngine({
        language,
        mode: effectiveMode,
        staticRecognizer: recognizer,
        dynamicClassifier: dynCls,
        allowedLabels,
        targetLabel,
      });
    } else if (prevConfigKeyRef.current !== configKey) {
      engineRef.current.configure({
        language,
        mode: effectiveMode,
        staticRecognizer: recognizer,
        dynamicClassifier: dynCls,
        allowedLabels,
        targetLabel,
      });
    }
    prevConfigKeyRef.current = configKey;
    matchedForTargetRef.current = null;
    holdAnim.setValue(0);
  }, [
    configKey,
    language,
    effectiveMode,
    recognizer,
    customSigns,
    disabledSignIds,
    enableDynamic,
    allowedLabels,
    targetLabel,
    holdAnim,
  ]);

  useEffect(() => {
    onReady?.(recognizer.source, Array.from(recognizer.labels));
  }, [language, onReady, recognizer]);

  // Reset engine state when paused or suspended
  useEffect(() => {
    if (!paused && !suspended) return;
    engineRef.current?.reset();
    holdAnim.setValue(0);
    if (lastHandStateRef.current.handCount !== 0 || lastHandStateRef.current.isMoving) {
      lastHandStateRef.current = { handCount: 0, isMoving: false };
      latestRef.current.onHandState?.({ handCount: 0, isMoving: false });
    }
  }, [paused, suspended, holdAnim]);

  const handleTrackerReady = useCallback(
    (_ev: { nativeEvent: NativeTrackerReadyEvent }) => {
      setStatus('ready');
      setErrorMsg(null);
    },
    [],
  );

  const handleTrackerError = useCallback(
    (ev: { nativeEvent: NativeTrackerErrorEvent }) => {
      setStatus('error');
      setErrorMsg(ev.nativeEvent?.message || 'Unable to start native hand tracker.');
    },
    [],
  );

  const handleLandmarks = useCallback(
    (ev: { nativeEvent: NativeLandmarksEvent }) => {
      const cur = latestRef.current;
      if (cur.paused) return;

      const engine = engineRef.current;
      if (!engine) return;

      const payload = ev.nativeEvent;
      const now = payload.timestampMs || Date.now();

      // Build unmirrored HandObservation[] matching Python & Web bit-for-bit
      const observations: HandObservation[] = [];
      const rawHands = payload.hands ?? [];
      for (let i = 0; i < rawHands.length; i++) {
        const h = rawHands[i];
        const pts = pointsToLandmarks(h.points);
        if (!pts) continue;
        observations.push({
          landmarks: pts,
          handedness: h.handedness || 'Right',
        });
      }

      const tickStartNs = typeof performance !== 'undefined' ? performance.now() : 0;
      const tick = engine.tick(now, observations);
      const engineMs = typeof performance !== 'undefined' ? performance.now() - tickStartNs : 0;

      // Update native hold progress directly (0 React renders)
      holdAnim.setValue(Math.max(0, Math.min(1, tick.holdProgress)));

      // Update native skeleton highlight color only when tone changes
      const isMatchHighlight =
        tick.state === 'CONFIRMED' ||
        Boolean(
          cur.targetLabel &&
            (tick.liveStaticLabel === cur.targetLabel ||
              tick.liveStaticMatches.includes(cur.targetLabel)),
        );
      const nextAccent: 'idle' | 'motion' | 'match' | 'cooldown' = isMatchHighlight
        ? 'match'
        : tick.isMoving
          ? 'motion'
          : tick.state === 'COOLDOWN'
            ? 'cooldown'
            : 'idle';
      if (nextAccent !== lastAccentRef.current) {
        lastAccentRef.current = nextAccent;
        setAccentTone(nextAccent);
      }

      // Report hand count / motion transitions
      if (
        lastHandStateRef.current.handCount !== tick.handCount ||
        lastHandStateRef.current.isMoving !== tick.isMoving
      ) {
        lastHandStateRef.current = { handCount: tick.handCount, isMoving: tick.isMoving };
        setHandCount(tick.handCount);
        cur.onHandState?.({ handCount: tick.handCount, isMoving: tick.isMoving });
      }

      // Dispatch recognition events
      if (tick.event) {
        const recEv = tick.event;
        if (recEv.kind === 'dynamic' || recEv.kind === 'static') {
          flashRef.current = {
            until: now + EVENT_FLASH_MS,
            banner: {
              text: formatHudLabel(cur.language, recEv.label ?? ''),
              confidence: recEv.confidence,
              tone: 'match',
              stateLabel: 'Confirmed',
            },
          };
          if (
            cur.targetLabel &&
            recEv.label === cur.targetLabel &&
            matchedForTargetRef.current !== cur.targetLabel
          ) {
            matchedForTargetRef.current = cur.targetLabel;
            cur.onMatch?.(cur.targetLabel);
          }
        } else if (recEv.kind === 'uncertain') {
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

        cur.onRecognitionEvent?.(recEv);

        if (recEv.kind === 'dynamic' || recEv.kind === 'uncertain') {
          cur.onDynamicResult?.({
            label: recEv.label,
            confidence: recEv.confidence,
            source: recEv.source,
            uncertain: recEv.kind === 'uncertain',
            handCount: recEv.handCount,
          });
        }
      }

      // Emit legacy live prediction only on meaningful change
      if (cur.onPrediction) {
        const live = tick.liveStaticLabel;
        const prev = lastPredRef.current;
        const confShifted =
          live !== null && Math.abs(tick.liveStaticConfidence - prev.confidence) >= 0.15;
        if (live !== prev.label || confShifted) {
          lastPredRef.current = { label: live, confidence: tick.liveStaticConfidence };
          cur.onPrediction(live, tick.liveStaticConfidence, cur.staticSource);
        }
      }

      // Emit engine telemetry on state transitions or ~2 Hz for dev performance monitor
      if (cur.onEngineState) {
        const holdBucket = Math.round(tick.holdProgress * 5);
        const prev = lastTelemetryRef.current;
        const wallNow = Date.now();
        const stateChanged =
          prev.state !== tick.state ||
          prev.mode !== tick.mode ||
          prev.handCount !== tick.handCount ||
          prev.isMoving !== tick.isMoving ||
          prev.liveLabel !== tick.liveStaticLabel ||
          prev.holdBucket !== holdBucket;
        if (stateChanged || wallNow - prev.perfEmitAt >= 500) {
          lastTelemetryRef.current = {
            state: tick.state,
            mode: tick.mode,
            handCount: tick.handCount,
            isMoving: tick.isMoving,
            liveLabel: tick.liveStaticLabel,
            holdBucket,
            perfEmitAt: wallNow,
          };
          cur.onEngineState({
            state: tick.state,
            mode: tick.mode,
            handCount: tick.handCount,
            isMoving: tick.isMoving,
            holdProgress: tick.holdProgress,
            liveLabel: tick.liveStaticLabel,
            confidence: tick.confidence,
            fps: payload.fps || 0,
            cameraFps: payload.cameraFps ?? payload.fps ?? 0,
            inferMs: Math.round(payload.inferMs || 0),
            avgInferMs: payload.avgInferMs ?? Math.round(payload.inferMs || 0),
            droppedFrames: payload.droppedFrames ?? 0,
            bufferFrames: tick.bufferFrames,
            motionSpeed: tick.motionSpeed,
            recognitionLatencyMs: Math.round((payload.inferMs || 0) + engineMs),
            delegate: payload.delegate ? `Native ${payload.delegate}` : 'Native C++',
          });
        }
      }

      // Update bottom HUD only on meaningful changes
      const stateLabel = STATE_LABELS[tick.state];
      let nextHud: HudBanner;
      if (flashRef.current && now < flashRef.current.until) {
        nextHud = flashRef.current.banner;
      } else if (tick.state === 'MOVEMENT_STARTED' || tick.state === 'COLLECTING_SEQUENCE') {
        nextHud = {
          text: 'Collecting sign movement…',
          confidence: null,
          tone: 'motion',
          stateLabel,
        };
      } else if (tick.state === 'COOLDOWN') {
        nextHud = {
          text: 'Reset hand for next sign…',
          confidence: null,
          tone: 'cooldown',
          stateLabel,
        };
      } else if (tick.liveStaticLabel) {
        nextHud = {
          text: formatHudLabel(cur.language, tick.liveStaticLabel),
          confidence: tick.liveStaticConfidence,
          tone: isMatchHighlight ? 'match' : 'neutral',
          stateLabel,
        };
      } else if (tick.handCount > 0) {
        const prompt =
          cur.mode === 'alphabet'
            ? 'Hold letter handshape steady…'
            : cur.mode === 'static'
              ? 'Hold a handshape steady…'
              : cur.mode === 'dynamic'
                ? 'Perform a movement sign…'
                : cur.mode === 'word' || cur.mode === 'phrase'
                  ? 'Perform sign clearly…'
                  : 'Hold steady or perform a sign…';
        nextHud = {
          text: prompt,
          confidence: null,
          tone: 'neutral',
          stateLabel,
        };
      } else {
        nextHud = {
          text: 'Show your hand…',
          confidence: null,
          tone: 'neutral',
          stateLabel: 'Idle',
        };
      }

      const prevHud = lastHudRef.current;
      if (
        prevHud.text !== nextHud.text ||
        prevHud.tone !== nextHud.tone ||
        prevHud.stateLabel !== nextHud.stateLabel ||
        Math.abs((prevHud.confidence ?? -1) - (nextHud.confidence ?? -1)) >= 0.05
      ) {
        lastHudRef.current = nextHud;
        setHud(nextHud);
      }
    },
    [holdAnim],
  );

  if (!NativeHandTrackerView) return null;

  const displayHud: HudBanner = paused
    ? { text: 'Camera paused', confidence: null, tone: 'neutral', stateLabel: 'Paused' }
    : hud;

  const pillBorderColor =
    displayHud.tone === 'match'
      ? 'rgba(16, 185, 129, 0.85)'
      : displayHud.tone === 'motion'
        ? 'rgba(245, 158, 11, 0.85)'
        : displayHud.tone === 'uncertain'
          ? 'rgba(220, 38, 38, 0.85)'
          : displayHud.tone === 'cooldown'
            ? 'rgba(148, 163, 184, 0.45)'
            : 'rgba(255, 255, 255, 0.16)';

  const pillLabelColor =
    displayHud.tone === 'uncertain'
      ? '#FBBF24'
      : displayHud.tone === 'motion'
        ? '#FCD34D'
        : displayHud.tone === 'cooldown'
          ? '#94A3B8'
          : '#FFFFFF';

  const showHoldTrack = Boolean(
    targetLabel ||
      effectiveMode === 'mixed' ||
      effectiveMode === 'static' ||
      effectiveMode === 'alphabet' ||
      effectiveMode === 'word' ||
      effectiveMode === 'phrase',
  );

  return (
    <View style={styles.root}>
      <NativeHandTrackerView
        key={retryKey}
        facing={facing}
        paused={paused}
        suspended={suspended}
        maxHands={maxHands}
        accentColor={accentTone}
        style={StyleSheet.absoluteFill}
        onLandmarks={handleLandmarks}
        onTrackerReady={handleTrackerReady}
        onTrackerError={handleTrackerError}
      />

      {/* Top HUD */}
      <View style={styles.topHud} pointerEvents="box-none">
        <View style={styles.badgeGroup} pointerEvents="none">
          {status === 'ready' && !suspended && (paused || handCount > 0) && (
            <View style={styles.handBadge}>
              <Text style={styles.handBadgeText}>
                {paused ? 'Paused' : handCount === 1 ? '1 hand' : '2 hands'}
              </Text>
            </View>
          )}
        </View>

        <Pressable
          onPress={() => setFacing((f) => (f === 'front' ? 'back' : 'front'))}
          style={styles.flipBtn}
          hitSlop={6}
          accessibilityLabel="Flip camera">
          <Text style={styles.flipBtnText}>Flip</Text>
        </Pressable>
      </View>

      {/* Bottom HUD */}
      {status === 'ready' && !suspended && (
        <View style={styles.bottomHud} pointerEvents="none">
          {!compactHud && (
            <View style={[styles.pill, { borderColor: pillBorderColor }]}>
              <Text style={[styles.pillLabel, { color: pillLabelColor }]} numberOfLines={1}>
                {displayHud.text}
              </Text>
              {displayHud.confidence !== null && (
                <Text style={styles.pillConf}>{Math.round(displayHud.confidence * 100)}%</Text>
              )}
            </View>
          )}
          {showHoldTrack && (
            <View style={styles.holdTrack}>
              <Animated.View
                style={[
                  styles.holdFill,
                  {
                    transform: [{ scaleX: holdAnim }],
                  },
                ]}
              />
            </View>
          )}
        </View>
      )}

      {/* Loading overlay */}
      {status === 'loading' && !suspended && (
        <View style={styles.overlay} pointerEvents="none">
          <Text style={styles.overlayText}>Starting native hand tracker…</Text>
        </View>
      )}

      {/* Error overlay */}
      {status === 'error' && (
        <View style={styles.overlay}>
          <Text style={styles.overlayTitle}>Camera unavailable</Text>
          <Text style={styles.overlayText}>{errorMsg}</Text>
          <Pressable
            onPress={() => {
              setStatus('loading');
              setErrorMsg(null);
              setRetryKey((k) => k + 1);
            }}
            style={styles.retryBtn}>
            <Text style={styles.retryBtnText}>Try again</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

export const NativeHandScanner = React.memo(NativeHandScannerInner);

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0E1318',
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
  handBadge: {
    backgroundColor: 'rgba(13, 21, 27, 0.72)',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  handBadgeText: {
    color: '#F2F7FA',
    fontSize: 12,
    fontWeight: '700',
  },
  flipBtn: {
    backgroundColor: 'rgba(13, 21, 27, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    borderRadius: 999,
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  flipBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  bottomHud: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    right: 12,
    alignItems: 'center',
    gap: 8,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(19, 31, 36, 0.90)',
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    maxWidth: '94%',
  },
  pillLabel: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.3,
    flexShrink: 1,
  },
  pillConf: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2DD4BF',
  },
  holdTrack: {
    width: '80%',
    maxWidth: 260,
    height: 7,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    borderRadius: 999,
    overflow: 'hidden',
  },
  holdFill: {
    width: '100%',
    height: '100%',
    backgroundColor: '#14B8A6',
    transformOrigin: 'left center',
  },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(19, 31, 36, 0.90)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  overlayTitle: {
    color: '#F1F7FB',
    fontSize: 16,
    fontWeight: '800',
  },
  overlayText: {
    color: '#A6B4BF',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 320,
  },
  retryBtn: {
    marginTop: 6,
    backgroundColor: '#0F766E',
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
