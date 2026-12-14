import { Ionicons } from '@expo/vector-icons';
import { useCameraPermissions } from 'expo-camera';
import { useIsFocused } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useApp } from '@/context/AppContext';
import { Palette, Radius, Spacing } from '@/constants/theme';
import type { BuiltInSignSetting, CustomSign, SignLanguage } from '@/lib/types';

import { isNativeHandTrackerAvailable } from '../../modules/visualingo-hand-tracker';
import { isBuiltInSignCustomized } from './built-in-signs';
import HandScannerDom, {
  type DynamicResultPayload,
  type EngineTelemetryPayload,
  type HandStatePayload,
} from './HandScannerDom';
import { NativeHandScanner } from './NativeHandScanner';
import type { RecognitionMode } from './modes';
import type { EngineState, RecognitionEvent } from './temporal-engine';

export type {
  DynamicResultPayload,
  EngineState,
  EngineTelemetryPayload,
  HandStatePayload,
  RecognitionEvent,
  RecognitionMode,
};

export interface HandScannerProps {
  language: SignLanguage;
  mode?: RecognitionMode;
  targetLabel?: string | null;
  allowedLabels?: string[] | null;
  customSigns?: CustomSign[];
  paused?: boolean;
  compactHud?: boolean;
  enableDynamic?: boolean;
  height?: number;
  onPrediction?: (label: string | null, confidence: number, source: 'model' | 'starter') => void;
  onMatch?: (label: string) => void;
  onReady?: (source: 'model' | 'starter', labels: string[]) => void;
  onDynamicResult?: (result: DynamicResultPayload) => void;
  onHandState?: (state: HandStatePayload) => void;
  onRecognitionEvent?: (event: RecognitionEvent) => void;
  onEngineState?: (telemetry: EngineTelemetryPayload) => void;
}

// Keep DOM WebView config & component memoized so parent UI updates never re-serialize
// all props back across the native JNI bridge (`$$props` injection storm).
const MemoHandScannerDom = React.memo(HandScannerDom);

const SCANNER_DOM_PROPS: import('expo/dom').DOMProps = {
  scrollEnabled: false,
  nestedScrollEnabled: false,
  allowsInlineMediaPlayback: true,
  mediaPlaybackRequiresUserAction: false,
  style: { flex: 1, backgroundColor: '#131F24' },
};

function HandScannerInner({
  language,
  mode = 'practice',
  targetLabel = null,
  allowedLabels = null,
  customSigns: customSignsProp,
  paused = false,
  compactHud = false,
  enableDynamic = true,
  height = 320,
  onPrediction,
  onMatch,
  onReady,
  onDynamicResult,
  onHandState,
  onRecognitionEvent,
  onEngineState,
}: HandScannerProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const { customSigns: contextCustomSigns, builtInSignSettings: contextBuiltInSettings } = useApp();
  const isFocused = useIsFocused();
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      setAppActive(nextState === 'active');
    });
    return () => sub.remove();
  }, []);

  // Keep latest callback closures in a ref so the DOM WebView always receives stable
  // function references and only subscribes to callbacks the caller actually passed.
  const callbacksRef = useRef({
    onPrediction,
    onMatch,
    onReady,
    onDynamicResult,
    onHandState,
    onRecognitionEvent,
    onEngineState,
  });
  useEffect(() => {
    callbacksRef.current = {
      onPrediction,
      onMatch,
      onReady,
      onDynamicResult,
      onHandState,
      onRecognitionEvent,
      onEngineState,
    };
  }, [
    onPrediction,
    onMatch,
    onReady,
    onDynamicResult,
    onHandState,
    onRecognitionEvent,
    onEngineState,
  ]);

  const handlePrediction = useCallback(
    async (label: string | null, confidence: number, source: 'model' | 'starter') => {
      callbacksRef.current.onPrediction?.(label, confidence, source);
    },
    [],
  );
  const handleMatch = useCallback(async (label: string) => {
    callbacksRef.current.onMatch?.(label);
  }, []);
  const handleReady = useCallback(async (source: 'model' | 'starter', labels: string[]) => {
    callbacksRef.current.onReady?.(source, labels);
  }, []);
  const handleDynamicResult = useCallback(async (res: DynamicResultPayload) => {
    callbacksRef.current.onDynamicResult?.(res);
  }, []);
  const handleHandState = useCallback(async (state: HandStatePayload) => {
    callbacksRef.current.onHandState?.(state);
  }, []);
  const handleRecognitionEvent = useCallback(async (ev: RecognitionEvent) => {
    callbacksRef.current.onRecognitionEvent?.(ev);
  }, []);
  const handleEngineState = useCallback(async (telemetry: EngineTelemetryPayload) => {
    callbacksRef.current.onEngineState?.(telemetry);
  }, []);

  // Stabilize inline `allowedLabels` arrays passed by lesson/quiz screens.
  const allowedLabelsKey = allowedLabels ? allowedLabels.join('\u0001') : null;
  const stableAllowedLabels = useMemo<string[] | null>(
    () =>
      allowedLabelsKey === null
        ? null
        : allowedLabelsKey.length === 0
          ? []
          : allowedLabelsKey.split('\u0001'),
    [allowedLabelsKey],
  );

  // Pass compact, published custom signs for the active language across the `'use dom'` boundary
  // (omitting visual `demo` frames so native WebView prop serialization stays tiny).
  const activeCustomSigns = useMemo<CustomSign[]>(() => {
    const src = customSignsProp ?? contextCustomSigns;
    return src
      .filter(
        (s) =>
          s.language === language &&
          s.is_published &&
          Array.isArray(s.prototypes) &&
          s.prototypes.length > 0,
      )
      .map((s) => ({ ...s, demo: null }));
  }, [customSignsProp, contextCustomSigns, language]);

  // Only forward active language settings that actually disable a sign or override display text.
  const activeBuiltInSignSettings = useMemo<BuiltInSignSetting[]>(
    () =>
      contextBuiltInSettings.filter(
        (s) => s.language === language && (!s.is_enabled || isBuiltInSignCustomized(s)),
      ),
    [contextBuiltInSettings, language],
  );

  // Release camera tracks completely when the screen loses focus or the app goes to background.
  const suspended = !isFocused || !appActive;

  // On native, ask for OS camera permission before mounting the DOM WebView.
  if (Platform.OS !== 'web' && !permission?.granted) {
    const blocked = Boolean(permission && !permission.canAskAgain);
    return (
      <View style={[styles.gate, { height }]}>
        <Ionicons name="camera-outline" size={36} color={Palette.blue} />
        <Text style={styles.gateTitle}>Camera permission needed</Text>
        <Text style={styles.gateBody}>
          {blocked
            ? 'Camera access was denied in Android/iOS settings. Open App Settings to enable Camera for VisuaLingo.'
            : 'VisuaLingo uses your camera on-device to detect hand landmarks and recognize signs. No video leaves your device.'}
        </Text>
        <Pressable
          style={styles.gateBtn}
          onPress={() => {
            if (blocked) {
              Linking.openSettings().catch(() => {});
            } else {
              requestPermission().catch(() => {});
            }
          }}>
          <Text style={styles.gateBtnText}>{blocked ? 'Open App Settings' : 'Allow camera'}</Text>
        </Pressable>
      </View>
    );
  }

  // On Android builds with our native CameraX + MediaPipe C++ module, bypass the WebView
  // completely for 25–30 fps native tracking with zero main-thread blocking.
  if (Platform.OS === 'android' && isNativeHandTrackerAvailable) {
    return (
      <View style={[styles.wrap, { height }]}>
        <NativeHandScanner
          language={language}
          mode={mode}
          targetLabel={targetLabel}
          allowedLabels={stableAllowedLabels}
          customSigns={activeCustomSigns}
          builtInSignSettings={activeBuiltInSignSettings}
          paused={paused}
          suspended={suspended}
          compactHud={compactHud}
          enableDynamic={enableDynamic}
          onPrediction={onPrediction ? handlePrediction : undefined}
          onMatch={onMatch ? handleMatch : undefined}
          onReady={onReady ? handleReady : undefined}
          onDynamicResult={onDynamicResult ? handleDynamicResult : undefined}
          onHandState={onHandState ? handleHandState : undefined}
          onRecognitionEvent={onRecognitionEvent ? handleRecognitionEvent : undefined}
          onEngineState={onEngineState ? handleEngineState : undefined}
        />
      </View>
    );
  }

  return (
    <View style={[styles.wrap, { height }]}>
      <MemoHandScannerDom
        language={language}
        mode={mode}
        targetLabel={targetLabel}
        allowedLabels={stableAllowedLabels}
        customSigns={activeCustomSigns}
        builtInSignSettings={activeBuiltInSignSettings}
        paused={paused}
        suspended={suspended}
        compactHud={compactHud}
        enableDynamic={enableDynamic}
        onPrediction={onPrediction ? handlePrediction : undefined}
        onMatch={onMatch ? handleMatch : undefined}
        onReady={onReady ? handleReady : undefined}
        onDynamicResult={onDynamicResult ? handleDynamicResult : undefined}
        onHandState={onHandState ? handleHandState : undefined}
        onRecognitionEvent={onRecognitionEvent ? handleRecognitionEvent : undefined}
        onEngineState={onEngineState ? handleEngineState : undefined}
        dom={SCANNER_DOM_PROPS}
      />
    </View>
  );
}

export const HandScanner = React.memo(HandScannerInner);

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    borderRadius: Radius.xl,
    overflow: 'hidden',
    backgroundColor: '#131F24',
  },
  gate: {
    width: '100%',
    borderRadius: Radius.xl,
    backgroundColor: '#142028',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
    gap: Spacing.sm,
  },
  gateTitle: {
    color: '#F2F7FA',
    fontSize: 17,
    fontWeight: '800',
  },
  gateBody: {
    color: '#94A8B7',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 320,
  },
  gateBtn: {
    marginTop: Spacing.sm,
    backgroundColor: Palette.green,
    minHeight: 46,
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
    paddingVertical: 11,
    borderRadius: Radius.md,
  },
  gateBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 14,
  },
});
