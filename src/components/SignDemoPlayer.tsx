import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Palette, Radius, Spacing } from '@/constants/theme';
import type { SignDemoData, SignDemoFrame } from '@/content/sign-demos';
import { useTheme } from '@/hooks/use-theme';

/** Standard MediaPipe 21-point hand skeleton connections. */
const HAND_CONNECTIONS: readonly [number, number][] = [
  // Thumb
  [0, 1], [1, 2], [2, 3], [3, 4],
  // Index
  [0, 5], [5, 6], [6, 7], [7, 8],
  // Middle
  [0, 9], [9, 10], [10, 11], [11, 12],
  // Ring
  [0, 13], [13, 14], [14, 15], [15, 16],
  // Pinky
  [0, 17], [17, 18], [18, 19], [19, 20],
  // Palm bridge
  [5, 9], [9, 13], [13, 17],
];

const FINGERTIPS = new Set([4, 8, 12, 16, 20]);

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

interface BoneLayerProps {
  points: [number, number][];
  size: number;
  boneColor: string;
  tipColor: string;
  jointColor: string;
}

function HandSkeletonLayer({ points, size, boneColor, tipColor, jointColor }: BoneLayerProps) {
  return (
    <>
      {HAND_CONNECTIONS.map(([s, e], idx) => {
        const p1 = points[s];
        const p2 = points[e];
        if (!p1 || !p2) return null;
        const x1 = p1[0] * size;
        const y1 = p1[1] * size;
        const x2 = p2[0] * size;
        const y2 = p2[1] * size;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy);
        if (len < 0.5) return null;
        const angle = Math.atan2(dy, dx);
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        return (
          <View
            key={`b-${idx}`}
            style={{
              position: 'absolute',
              left: mx - len / 2,
              top: my - 1.75,
              width: len,
              height: 3.5,
              borderRadius: 2,
              backgroundColor: boneColor,
              transform: [{ rotate: `${angle}rad` }],
            }}
          />
        );
      })}
      {points.map((p, idx) => {
        const isTip = FINGERTIPS.has(idx);
        const isWrist = idx === 0;
        const r = isWrist ? 5 : isTip ? 4.2 : 3;
        return (
          <View
            key={`j-${idx}`}
            style={{
              position: 'absolute',
              left: p[0] * size - r,
              top: p[1] * size - r,
              width: r * 2,
              height: r * 2,
              borderRadius: r,
              backgroundColor: isWrist ? '#FF9600' : isTip ? tipColor : jointColor,
            }}
          />
        );
      })}
    </>
  );
}

const MotionTrails = React.memo(function MotionTrails({
  trailA,
  trailB,
  size,
}: {
  trailA: [number, number][];
  trailB: [number, number][];
  size: number;
}) {
  return (
    <>
      {trailA.map((pt, idx) => {
        const isStart = idx === 0;
        const isEnd = idx === trailA.length - 1;
        const r = isStart || isEnd ? 4 : 2;
        return (
          <View
            key={`ta-${idx}`}
            style={{
              position: 'absolute',
              left: pt[0] * size - r,
              top: pt[1] * size - r,
              width: r * 2,
              height: r * 2,
              borderRadius: r,
              backgroundColor: isStart
                ? '#58CC02'
                : isEnd
                  ? '#FF9600'
                  : 'rgba(28, 176, 246, 0.35)',
            }}
          />
        );
      })}
      {trailB.map((pt, idx) => (
        <View
          key={`tb-${idx}`}
          style={{
            position: 'absolute',
            left: pt[0] * size - 2,
            top: pt[1] * size - 2,
            width: 4,
            height: 4,
            borderRadius: 2,
            backgroundColor: 'rgba(206, 130, 255, 0.35)',
          }}
        />
      ))}
    </>
  );
});

export interface SignDemoPlayerProps {
  demo: SignDemoData;
  title?: string;
  size?: number;
  compact?: boolean;
}

/**
 * Pure React Native offline 21-point animated hand-skeleton sign demonstration player.
 * Works identically on Web, Android, and iOS with zero native SVG/video dependencies.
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

  // Wrist trajectory dots for dynamic signs (memoized so trail views never churn per frame)
  const { trailA, trailB } = useMemo(() => {
    if (!isDynamic) return { trailA: [] as [number, number][], trailB: [] as [number, number][] };
    return {
      trailA: demo.frames.map((f) => f.a[0]),
      trailB: demo.frames.filter((f) => f.b).map((f) => f.b![0]),
    };
  }, [isDynamic, demo]);

  return (
    <View
      style={[
        styles.wrapper,
        {
          backgroundColor: '#121E26',
          borderColor: theme.border,
          padding: compact ? Spacing.sm : Spacing.md,
        },
      ]}>
      {/* Top badges */}
      <View style={styles.topRow}>
        <View style={styles.badgeRow}>
          <View style={styles.badge}>
            <Ionicons
              name={demo.hands === 2 ? 'people-outline' : 'hand-left-outline'}
              size={12}
              color="#FFFFFF"
            />
            <Text style={styles.badgeText}>{demo.hands === 2 ? '2 hands' : '1 hand'}</Text>
          </View>
          <View style={[styles.badge, { backgroundColor: isDynamic ? 'rgba(206,130,255,0.28)' : 'rgba(88,204,2,0.28)' }]}>
            <Text style={styles.badgeText}>{isDynamic ? 'Motion demo' : 'Hold shape'}</Text>
          </View>
        </View>
        {title && (
          <Text style={styles.titleText} numberOfLines={1}>
            {title}
          </Text>
        )}
      </View>

      {/* Square skeleton stage */}
      <View style={[styles.stage, { width: size, height: size }]}>
        {/* Subtle reference crosshair */}
        <View style={styles.crosshairH} />
        <View style={styles.crosshairV} />

        {/* Motion trail dots (green = start, orange = end) */}
        {isDynamic && <MotionTrails trailA={trailA} trailB={trailB} size={size} />}

        {/* Secondary hand first (behind primary if overlapping) */}
        {activeFrame?.b && (
          <HandSkeletonLayer
            points={activeFrame.b}
            size={size}
            boneColor="#CE82FF"
            tipColor="#F5E4FF"
            jointColor="#E2B5FF"
          />
        )}

        {/* Primary hand */}
        {activeFrame?.a && (
          <HandSkeletonLayer
            points={activeFrame.a}
            size={size}
            boneColor="#1CB0F6"
            tipColor="#58CC02"
            jointColor="#FFFFFF"
          />
        )}
      </View>

      {/* Controls & progress */}
      {isDynamic && (
        <View style={styles.controls}>
          <View style={styles.track}>
            <View style={[styles.trackFill, { width: `${Math.round(phase * 100)}%` }]} />
          </View>
          <View style={styles.btnRow}>
            <Pressable onPress={() => setPlaying((p) => !p)} style={styles.ctrlBtn}>
              <Ionicons name={playing ? 'pause' : 'play'} size={13} color="#FFFFFF" />
              <Text style={styles.ctrlText}>{playing ? 'Pause' : 'Play'}</Text>
            </Pressable>
            <Pressable
              onPress={() => setSlowMo((s) => !s)}
              style={[styles.ctrlBtn, slowMo && { backgroundColor: Palette.blue }]}>
              <Ionicons name="speedometer-outline" size={13} color="#FFFFFF" />
              <Text style={styles.ctrlText}>{slowMo ? '0.5× Slow' : '1× Speed'}</Text>
            </Pressable>
            <View style={{ flex: 1 }} />
            <Text style={styles.legendText}>
              <Text style={{ color: '#58CC02' }}>●</Text> start{' '}
              <Text style={{ color: '#FF9600' }}>●</Text> end
            </Text>
          </View>
        </View>
      )}

      {/* Attribution */}
      <Text style={styles.sourceText}>
        Landmark demo from {demo.source} · Instructor view (face-to-face)
      </Text>
    </View>
  );
}

export const SignDemoPlayer = React.memo(SignDemoPlayerInner);

const styles = StyleSheet.create({
  wrapper: {
    borderRadius: Radius.lg,
    borderWidth: 2,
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
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  badgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  titleText: { color: '#DCE8F0', fontSize: 12, fontWeight: '700' },
  stage: {
    position: 'relative',
    backgroundColor: '#0D171E',
    borderRadius: Radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  crosshairH: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '50%',
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  crosshairV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '50%',
    width: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  controls: { width: '100%', gap: 6 },
  track: {
    width: '100%',
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.14)',
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    backgroundColor: '#1CB0F6',
    borderRadius: 3,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  ctrlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  ctrlText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  legendText: { color: '#9BB0BE', fontSize: 11, fontWeight: '700' },
  sourceText: { color: '#869BA9', fontSize: 10, textAlign: 'center' },
});
