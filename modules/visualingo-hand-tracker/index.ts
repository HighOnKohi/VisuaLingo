import { requireNativeView } from 'expo';
import type { ComponentType } from 'react';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';

export interface NativeHandPayload {
  handedness: string;
  /** Flat 63-float array [x0, y0, z0, ..., x20, y20, z20] in unmirrored upright normalized coordinates. */
  points: readonly number[] | ArrayLike<number>;
}

export interface NativeLandmarksEvent {
  timestampMs: number;
  inferMs: number;
  avgInferMs?: number;
  fps: number;
  cameraFps?: number;
  droppedFrames?: number;
  delegate: string;
  hands: NativeHandPayload[];
}

export interface NativeTrackerReadyEvent {
  delegate: string;
  maxHands: number;
}

export interface NativeTrackerErrorEvent {
  message: string;
}

export interface NativeHandTrackerViewProps {
  facing?: 'front' | 'back';
  paused?: boolean;
  suspended?: boolean;
  maxHands?: 1 | 2;
  accentColor?: 'idle' | 'motion' | 'recording' | 'match' | 'cooldown';
  style?: StyleProp<ViewStyle>;
  onLandmarks?: (event: { nativeEvent: NativeLandmarksEvent }) => void;
  onTrackerReady?: (event: { nativeEvent: NativeTrackerReadyEvent }) => void;
  onTrackerError?: (event: { nativeEvent: NativeTrackerErrorEvent }) => void;
}

let CachedNativeView: ComponentType<NativeHandTrackerViewProps> | null = null;

if (Platform.OS === 'android') {
  try {
    CachedNativeView = requireNativeView<NativeHandTrackerViewProps>('VisualingoHandTracker');
  } catch {
    CachedNativeView = null;
  }
}

export const isNativeHandTrackerAvailable: boolean = CachedNativeView !== null;
export const NativeHandTrackerView: ComponentType<NativeHandTrackerViewProps> | null =
  CachedNativeView;
