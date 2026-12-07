import { Ionicons } from '@expo/vector-icons';
import { useCameraPermissions } from 'expo-camera';
import React from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useApp } from '@/context/AppContext';
import { Palette, Radius, Spacing } from '@/constants/theme';
import type { CustomSign, SignLanguage } from '@/lib/types';

import HandScannerDom, {
  type DynamicResultPayload,
  type EngineTelemetryPayload,
  type HandStatePayload,
} from './HandScannerDom';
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

export function HandScanner({
  language,
  mode = 'practice',
  targetLabel = null,
  allowedLabels = null,
  customSigns: customSignsProp,
  paused = false,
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
  const { customSigns: contextCustomSigns } = useApp();

  // Pass compact, published custom signs for the active language across the `'use dom'` boundary
  // (omitting visual `demo` frames so native WebView prop serialization stays tiny).
  const activeCustomSigns = React.useMemo<CustomSign[]>(() => {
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

  return (
    <View style={[styles.wrap, { height }]}>
      <HandScannerDom
        language={language}
        mode={mode}
        targetLabel={targetLabel}
        allowedLabels={allowedLabels}
        customSigns={activeCustomSigns}
        paused={paused}
        enableDynamic={enableDynamic}
        onPrediction={async (label, confidence, source) => {
          onPrediction?.(label, confidence, source);
        }}
        onMatch={async (label) => {
          onMatch?.(label);
        }}
        onReady={async (source, labels) => {
          onReady?.(source, labels);
        }}
        onDynamicResult={async (res) => {
          onDynamicResult?.(res);
        }}
        onHandState={async (state) => {
          onHandState?.(state);
        }}
        onRecognitionEvent={async (ev) => {
          onRecognitionEvent?.(ev);
        }}
        onEngineState={async (telemetry) => {
          onEngineState?.(telemetry);
        }}
        dom={{
          scrollEnabled: false,
          allowsInlineMediaPlayback: true,
          mediaPlaybackRequiresUserAction: false,
          style: { flex: 1, backgroundColor: '#131F24' },
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    borderRadius: Radius.lg,
    overflow: 'hidden',
    backgroundColor: '#131F24',
  },
  gate: {
    width: '100%',
    borderRadius: Radius.lg,
    backgroundColor: '#1B2B32',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
    gap: Spacing.sm,
  },
  gateTitle: {
    color: '#F1F7FB',
    fontSize: 16,
    fontWeight: '800',
  },
  gateBody: {
    color: '#A6B4BF',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  gateBtn: {
    marginTop: Spacing.sm,
    backgroundColor: Palette.green,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.md,
    borderRadius: Radius.md,
  },
  gateBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 14,
  },
});
