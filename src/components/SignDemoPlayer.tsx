import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  computeHandScale,
  computeMotionTrail,
  PRIMARY_HAND_PALETTE,
  SECONDARY_HAND_PALETTE,
} from '@/components/hand-overlay-geometry';
import { HandOverlayStage } from '@/components/HandOverlayStage';
import { Palette, Radius, Spacing } from '@/constants/theme';
import type { SignDemoData, SignDemoFrame } from '@/content/sign-demos';
import { useTheme } from '@/hooks/use-theme';

function lerpPoints(
  a: [number, number][],
  b: [number, number][],
  t: number,
): [number, number][] {
  return a.map((p, i) => [
    p[0] + (b[i][0] - p[0]) * t,
    p[1] + (b[i][1] - p[1]) * t,
  ]);
}

function interpolateFrame(frames: SignDemoFrame[], phase: number): SignDemoFrame {
  const n = frames.length;
  if (n <= 1) return frames[0];
  const pos = phase * (n - 1);
  const i0 = Math.floor(pos);
  const i1 = Math.min(n - 1, i0 + 1);
  const w = pos - i0;
  const f0 = frames[i0];
  const f1 = frames[i1];
  const a = lerpPoints(f0.a, f1.a, w);
  let b: [number, number][] | undefined;
  if (f0.b && f1.b) {
    b = lerpPoints(f0.b, f1.b, w);
  } else if (f0.b && w < 0.5) {
    b = f0.b;
  } else if (f1.b && w >= 0.5) {
    b = f1.b;
  }
  return { a, b };
}

export interface SignDemoPlayerProps {
  demo: SignDemoData;
  title?: string;
  size?: number;
  compact?: boolean;
}

/**
 * Offline animated hand-overlay sign demonstration player.
 * Renders an illustrated palm-and-finger hand overlay on Web (SVG) and
 * React Native (Android/iOS View silhouettes) with zero native SVG/video deps.
 */
function SignDemoPlayerInner({ demo, title, size = 210, compact = false }: SignDemoPlayerProps) {
  const theme = useTheme();
  const isFocused = useIsFocused();
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  const [playing, setPlaying] = useState(true);
  const [slowMo, setSlowMo] = useState(false);
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      setAppActive(nextState === 'active');
    });
    return () => sub.remove();
  }, []);

  const isDynamic = demo.kind === 'dynamic' && demo.frames.length > 1;
  const cycleMs = Math.max(900, demo.durationMs || 1400) * (slowMo ? 2 : 1);
  // Pause briefly at the end of each loop so the start/end handshape is easy to read
  const pauseMs = 450;
  const shouldAnimate = isDynamic && playing && isFocused && appActive;

  useEffect(() => {
    if (!shouldAnimate) return;
    let last = Date.now();
    let elapsed = 0;
    const total = cycleMs + pauseMs;
    // 15 fps on native halves Fabric view-diff work while keeping 12-frame demos smooth
    const tickMs = Platform.OS === 'web' ? 40 : 66;
    const id = setInterval(() => {
      const now = Date.now();
      elapsed = (elapsed + (now - last)) % total;
      last = now;
      const next = Math.min(1, elapsed / cycleMs);
      setPhase((prev) => (prev === next ? prev : next));
    }, tickMs);
    return () => clearInterval(id);
  }, [shouldAnimate, cycleMs, pauseMs, demo]);

  const activeFrame = isDynamic ? interpolateFrame(demo.frames, phase) : demo.frames[0];

  const { scaleA, scaleB, motionTrail } = useMemo(() => {
    return {
      scaleA: computeHandScale(demo.frames, 'a'),
      scaleB: computeHandScale(demo.frames, 'b'),
      motionTrail: isDynamic ? computeMotionTrail(demo.frames, size) : null,
    };
  }, [demo, isDynamic, size]);

  return (
    <View
      style={[
        styles.wrapper,
        {
          backgroundColor: '#111920',
          borderColor: theme.isDark ? 'rgba(148, 163, 184, 0.18)' : theme.border,
          padding: compact ? Spacing.sm : Spacing.md,
        },
      ]}>
      {/* Top metadata */}
      <View style={styles.topRow}>
        <View style={styles.badge}>
          <Ionicons
            name={demo.hands === 2 ? 'people-outline' : 'hand-left-outline'}
            size={12}
            color="#2DD4BF"
          />
          <Text style={styles.badgeText}>
            {demo.hands === 2 ? '2 hands' : '1 hand'} · {isDynamic ? 'Motion' : 'Hold'}
          </Text>
        </View>
        {title && (
          <Text style={styles.titleText} numberOfLines={1}>
            {title}
          </Text>
        )}
      </View>

      {/* Square illustrated hand overlay stage */}
      <View style={[styles.stage, { width: size, height: size }]}>
        {activeFrame?.a ? (
          <HandOverlayStage
            size={size}
            frameA={activeFrame.a}
            frameB={activeFrame.b}
            scaleA={scaleA}
            scaleB={scaleB}
            trail={motionTrail}
          />
        ) : null}
      </View>

      {/* Two-hand contrast legend on static 2-hand demos */}
      {demo.hands === 2 && !isDynamic && (
        <View style={styles.twoHandLegend}>
          <Text style={styles.legendText}>
            <Text style={{ color: PRIMARY_HAND_PALETTE.palmTop }}>●</Text> Primary{' '}
            <Text style={{ color: SECONDARY_HAND_PALETTE.palmTop }}>●</Text> Support
          </Text>
        </View>
      )}

      {/* Controls & progress */}
      {isDynamic && (
        <View style={styles.controls}>
          <View style={styles.track}>
            <View style={[styles.trackFill, { width: `${Math.round(phase * 100)}%` }]} />
          </View>
          <View style={styles.btnRow}>
            <Pressable
              onPress={() => setPlaying((p) => !p)}
              style={({ pressed }) => [styles.ctrlBtn, pressed && { opacity: 0.8 }]}>
              <Ionicons name={playing ? 'pause' : 'play'} size={14} color="#FFFFFF" />
              <Text style={styles.ctrlText}>{playing ? 'Pause' : 'Play'}</Text>
            </Pressable>
            <Pressable
              onPress={() => setSlowMo((s) => !s)}
              style={({ pressed }) => [
                styles.ctrlBtn,
                slowMo && { backgroundColor: Palette.primary },
                pressed && { opacity: 0.8 },
              ]}>
              <Ionicons name="speedometer-outline" size={14} color="#FFFFFF" />
              <Text style={styles.ctrlText}>{slowMo ? '0.5× Slow' : '1× Speed'}</Text>
            </Pressable>
            <View style={{ flex: 1 }} />
            <Text style={styles.legendText}>
              <Text style={{ color: '#14B8A6' }}>●</Text> start{' '}
              <Text style={{ color: '#F59E0B' }}>●</Text> end
              {demo.hands === 2 ? (
                <>
                  {' · '}
                  <Text style={{ color: PRIMARY_HAND_PALETTE.palmTop }}>●</Text>/
                  <Text style={{ color: SECONDARY_HAND_PALETTE.palmTop }}>●</Text>
                </>
              ) : null}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

export const SignDemoPlayer = React.memo(SignDemoPlayerInner);

const styles = StyleSheet.create({
  wrapper: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    alignItems: 'center',
    gap: Spacing.sm,
  },
  topRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(20, 184, 166, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.28)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  badgeText: { color: '#F3F6F8', fontSize: 11, fontWeight: '700' },
  titleText: { color: '#CBD5E1', fontSize: 12, fontWeight: '700', flexShrink: 1 },
  stage: {
    position: 'relative',
    backgroundColor: '#0B1117',
    borderRadius: Radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.14)',
  },
  twoHandLegend: {
    width: '100%',
    alignItems: 'center',
  },
  controls: { width: '100%', gap: 6 },
  track: {
    width: '100%',
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(148, 163, 184, 0.18)',
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    backgroundColor: '#14B8A6',
    borderRadius: 3,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
  ctrlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 36,
    backgroundColor: 'rgba(148, 163, 184, 0.16)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
  },
  ctrlText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  legendText: { color: '#94A3B8', fontSize: 11, fontWeight: '700' },
});
