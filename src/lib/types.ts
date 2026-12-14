import type { LessonCategory, SignLanguage } from '@/content/curriculum';

import type { AccountPermissions, PermissionKey } from './permissions';

export type { AccountPermissions, LessonCategory, PermissionKey, SignLanguage };

export interface LessonItem {
  id: string;
  lesson_id: string;
  sign_label: string;
  meaning: string;
  instructions: string | null;
  media_url: string | null;
  recognizable: boolean;
  is_published: boolean;
  order_index: number;
}

export interface QuizQuestionRow {
  id: string;
  lesson_id: string;
  type: 'multiple_choice' | 'sign_it';
  prompt: string;
  media_url: string | null;
  options: string[];
  answer: string;
  order_index: number;
}

export interface Lesson {
  id: string;
  slug: string;
  language: SignLanguage;
  category: LessonCategory;
  title: string;
  description: string | null;
  order_index: number;
  xp_reward: number;
  pass_percent: number;
  is_published: boolean;
  items: LessonItem[];
  quiz_questions: QuizQuestionRow[];
}

export interface Profile {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  is_admin: boolean;
  is_app_manager?: boolean;
  permissions?: Partial<Record<PermissionKey, boolean>> | null;
  preferred_language: SignLanguage;
  daily_goal_xp: number;
  xp: number;
  current_streak: number;
  longest_streak: number;
  last_active_date: string | null;
}

export interface ManagedAccount {
  id: string;
  email: string;
  display_name: string | null;
  is_admin: boolean;
  permissions: Partial<Record<PermissionKey, boolean>> | null;
  xp: number;
  created_at: string;
  updated_at: string;
}

/** Stats shared by guest (local) and signed-in (Supabase) users. */
export interface Stats {
  xp: number;
  current_streak: number;
  longest_streak: number;
  last_active_date: string | null;
  daily_goal_xp: number;
}

export interface LessonProgress {
  lesson_id: string;
  status: 'in_progress' | 'completed';
  best_score_percent: number;
  attempts: number;
  completed_at: string | null;
}

export interface QuizAttempt {
  id: string;
  lesson_id: string;
  score: number;
  total: number;
  passed: boolean;
  xp_earned: number;
  created_at: string;
}

export interface DailyActivity {
  activity_date: string; // YYYY-MM-DD (user's local day)
  xp: number;
  lessons_completed: number;
}

export interface ProgressSnapshot {
  stats: Stats;
  progress: Record<string, LessonProgress>;
  attempts: QuizAttempt[];
  activity: DailyActivity[];
}

export interface QuizResult {
  stats: Stats;
  xpEarned: number;
  passed: boolean;
  percent: number;
  streakExtended: boolean;
}

export type ResourceType = 'youtube' | 'video' | 'image' | 'article' | 'pdf' | 'link';

export interface ResourceCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  color: string | null;
  is_published: boolean;
  order_index: number;
}

export interface Resource {
  id: string;
  category_id: string | null;
  title: string;
  description: string | null;
  url: string;
  resource_type: ResourceType;
  thumbnail_url: string | null;
  display_mode: 'embed' | 'link';
  language: SignLanguage | null;
  tags: string[];
  accent_color: string | null;
  is_featured: boolean;
  is_published: boolean;
  order_index: number;
}

export type CustomSignCategory =
  | 'greetings'
  | 'courtesy'
  | 'responses'
  | 'people'
  | 'needs'
  | 'emotions'
  | 'general'
  | 'alphabet'
  | 'numbers';

export interface SignDemoFrame {
  /** Primary hand: 21 normalized [x, y] points in [0..1] viewport. */
  a: [number, number][];
  /** Optional secondary hand: 21 normalized [x, y] points in [0..1] viewport. */
  b?: [number, number][];
}

export interface SignDemoData {
  kind: 'static' | 'dynamic';
  hands: 1 | 2;
  durationMs: number;
  frames: SignDemoFrame[];
  source: string;
}

/**
 * Admin-trained custom sign persisted in `public.custom_signs` (landmarks-only; no raw video stored).
 */
export interface CustomSign {
  id: string;
  language: SignLanguage;
  slug: string;
  gloss: string;
  english: string;
  category: CustomSignCategory;
  motion: 'static' | 'dynamic';
  hands: 1 | 2;
  instructions: string | null;
  preview_url: string | null;
  demo: SignDemoData | null;
  /** Feature vectors: 63-float `landmarks_v1` (static) or 805-float `seq_v1` at 12 frames (dynamic). */
  prototypes: number[][];
  sample_count: number;
  consistency_score: number | null;
  is_published: boolean;
  created_at?: string;
  updated_at?: string;
}

export type CustomSignInput = Omit<CustomSign, 'id' | 'created_at' | 'updated_at'> & {
  id?: string;
};

export interface BuiltInSignSetting {
  language: SignLanguage;
  sign_id: string;
  is_enabled: boolean;
  filipino_override: string | null;
  english_override: string | null;
  gloss_override: string | null;
  instructions_override: string | null;
  media_url_override: string | null;
  updated_at?: string;
}

export type BuiltInSignSettingInput = Omit<BuiltInSignSetting, 'updated_at'>;
