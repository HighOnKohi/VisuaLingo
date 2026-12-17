/**
 * Guest-mode persistence (AsyncStorage / localStorage on web).
 * Mirrors the Supabase record_quiz_attempt() logic so guests get the same experience.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { nextStreak, toLocalDateString } from './dates';
import type {
  BuiltInSignSetting,
  CustomSign,
  Lesson,
  ProgressSnapshot,
  QuizResult,
  SignLanguage,
} from './types';

const KEY_PROGRESS = 'visualingo.guest.progress.v1';
const KEY_SETTINGS = 'visualingo.settings.v1';
const KEY_CUSTOM_SIGNS = 'visualingo.custom_signs.v1';
const KEY_BUILT_IN_SIGN_SETTINGS = 'visualingo.built_in_signs.v1';

export type ThemeModePref = 'system' | 'light' | 'dark';

export interface LocalSettings {
  language: SignLanguage;
  daily_goal_xp: number;
  camera_enabled: boolean;
  onboarded: boolean;
  theme_mode: ThemeModePref;
  show_perf_panel: boolean;
}

export const DEFAULT_SETTINGS: LocalSettings = {
  language: 'fsl',
  daily_goal_xp: 20,
  camera_enabled: true,
  onboarded: false,
  theme_mode: 'system',
  show_perf_panel: false,
};

function emptySnapshot(goal: number): ProgressSnapshot {
  return {
    stats: { xp: 0, current_streak: 0, longest_streak: 0, last_active_date: null, daily_goal_xp: goal },
    progress: {},
    attempts: [],
    activity: [],
  };
}

export async function loadSettings(): Promise<LocalSettings> {
  try {
    const raw = await AsyncStorage.getItem(KEY_SETTINGS);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw), language: 'fsl' };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(s: LocalSettings): Promise<void> {
  await AsyncStorage.setItem(KEY_SETTINGS, JSON.stringify(s));
}

export async function loadLocalSnapshot(goal: number): Promise<ProgressSnapshot> {
  try {
    const raw = await AsyncStorage.getItem(KEY_PROGRESS);
    if (!raw) return emptySnapshot(goal);
    const snap = JSON.parse(raw) as ProgressSnapshot;
    snap.stats.daily_goal_xp = goal;
    return snap;
  } catch {
    return emptySnapshot(goal);
  }
}

export async function recordLocalQuiz(
  lesson: Lesson,
  score: number,
  total: number,
  goal: number,
): Promise<QuizResult> {
  const snap = await loadLocalSnapshot(goal);
  const today = toLocalDateString();
  const percent = Math.round((100 * score) / total);
  const passed = percent >= lesson.pass_percent;
  const prev = snap.progress[lesson.id];
  const firstPass = passed && prev?.status !== 'completed';
  const xpEarned = firstPass
    ? lesson.xp_reward
    : passed
      ? Math.max(1, Math.floor(lesson.xp_reward / 4))
      : Math.max(1, score);

  snap.attempts.unshift({
    id: `${Date.now()}`,
    lesson_id: lesson.id,
    score,
    total,
    passed,
    xp_earned: xpEarned,
    created_at: new Date().toISOString(),
  });
  snap.attempts = snap.attempts.slice(0, 100);

  snap.progress[lesson.id] = {
    lesson_id: lesson.id,
    status: prev?.status === 'completed' || passed ? 'completed' : 'in_progress',
    best_score_percent: Math.max(prev?.best_score_percent ?? 0, percent),
    attempts: (prev?.attempts ?? 0) + 1,
    completed_at: prev?.completed_at ?? (passed ? new Date().toISOString() : null),
  };

  const day = snap.activity.find((a) => a.activity_date === today);
  if (day) {
    day.xp += xpEarned;
    day.lessons_completed += passed ? 1 : 0;
  } else {
    snap.activity.push({ activity_date: today, xp: xpEarned, lessons_completed: passed ? 1 : 0 });
  }

  const before = snap.stats.current_streak;
  const wasActiveToday = snap.stats.last_active_date === today;
  const streak = nextStreak(before, snap.stats.last_active_date, today);
  snap.stats = {
    ...snap.stats,
    xp: snap.stats.xp + xpEarned,
    current_streak: streak,
    longest_streak: Math.max(snap.stats.longest_streak, streak),
    last_active_date: today,
  };

  await AsyncStorage.setItem(KEY_PROGRESS, JSON.stringify(snap));
  return { stats: snap.stats, xpEarned, passed, percent, streakExtended: !wasActiveToday };
}

export async function resetLocalProgress(): Promise<void> {
  await AsyncStorage.removeItem(KEY_PROGRESS);
}

export async function loadCachedCustomSigns(): Promise<CustomSign[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY_CUSTOM_SIGNS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed as CustomSign[]).filter((s) => s?.language === 'fsl')
      : [];
  } catch {
    return [];
  }
}

export async function saveCachedCustomSigns(signs: CustomSign[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY_CUSTOM_SIGNS, JSON.stringify(signs));
  } catch {
    // ignore storage quota errors gracefully
  }
}

export async function loadCachedBuiltInSignSettings(): Promise<BuiltInSignSetting[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY_BUILT_IN_SIGN_SETTINGS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed as BuiltInSignSetting[]).filter(
          (s) => s?.language === 'fsl' && typeof s?.sign_id === 'string',
        )
      : [];
  } catch {
    return [];
  }
}

export async function saveCachedBuiltInSignSettings(
  settings: BuiltInSignSetting[],
): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY_BUILT_IN_SIGN_SETTINGS, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors gracefully
  }
}
