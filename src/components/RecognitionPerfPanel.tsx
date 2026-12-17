import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { EngineTelemetryPayload } from '@/recognition/HandScanner';
import { MODE_CONFIGS } from '@/recognition/modes';

export interface RecognitionPerfPanelProps {
  telemetry: EngineTelemetryPayload;
  visible: boolean;
}

/**
 * Lightweight developer/diagnostic telemetry panel showing live camera & engine metrics.
 * Hidden by default in normal learner flows and toggled explicitly in Profile settings.
 */
export function RecognitionPerfPanel({ telemetry, visible }: RecognitionPerfPanelProps) {
  const theme = useTheme();
  if (!visible) return null;

  const modeLabel = telemetry.mode ? MODE_CONFIGS[telemetry.mode]?.label ?? telemetry.mode : 'Mixed';
  const rows: { label: string; value: string }[] = [
    { label: 'Camera FPS', value: `${telemetry.cameraFps ?? telemetry.fps ?? 0}` },
    { label: 'Infer FPS', value: `${telemetry.fps ?? 0}` },
    {
      label: 'Avg Infer',
      value: `${telemetry.avgInferMs ?? telemetry.inferMs ?? 0} ms`,
    },
    {
      label: 'Latency',
      value:
        telemetry.recognitionLatencyMs != null
          ? `${Math.round(telemetry.recognitionLatencyMs)} ms`
          : `${telemetry.inferMs ?? 0} ms`,
    },
    { label: 'Dropped', value: `${telemetry.droppedFrames ?? 0}` },
    {
      label: 'Hand State',
      value: `${telemetry.handCount} · ${telemetry.state}`,
    },
    { label: 'Mode', value: modeLabel },
    {
      label: 'Confidence',
      value:
        telemetry.confidence && telemetry.confidence > 0
          ? `${Math.round(telemetry.confidence * 100)}%`
          : '—',
    },
    {
      label: 'Buffer',
      value: `${telemetry.bufferFrames ?? 0} f · ${(telemetry.motionSpeed ?? 0).toFixed(2)}/s`,
    },
    { label: 'Backend', value: telemetry.delegate ?? 'On-device' },
  ];

  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: theme.card, borderColor: theme.border },
      ]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.text }]}>Performance Monitor</Text>
        <Text style={[styles.subtitle, { color: theme.textSecondary }]}>Dev telemetry</Text>
      </View>
      <View style={styles.grid}>
        {rows.map((r) => (
          <View
            key={r.label}
            style={[
              styles.cell,
              {
                backgroundColor: theme.muted,
                flexBasis: r.label === 'Backend' ? '62%' : '30%',
              },
            ]}>
            <Text style={[styles.cellLabel, { color: theme.textSecondary }]} numberOfLines={1}>
              {r.label}
            </Text>
            <Text
              style={[styles.cellVal, { color: theme.text }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}>
              {r.value}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 11,
    fontWeight: '600',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs + 2,
  },
  cell: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 96,
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: Spacing.xs + 3,
    borderRadius: Radius.sm,
    gap: 2,
  },
  cellLabel: {
    fontSize: 10,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  cellVal: {
    fontSize: 12,
    fontWeight: '700',
    fontFamily: Fonts?.mono,
    fontVariant: ['tabular-nums'],
  },
});
