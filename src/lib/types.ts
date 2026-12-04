import type { LessonCategory, SignLanguage } from '@/content/curriculum';

export type { LessonCategory, SignLanguage };

export interface LessonItem {
  id: string;
  lesson_id: string;
  sign_label: string;
  meaning: string;
  instructions: string | null;
  media_url: string | null;
  recognizable: boolean;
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
  preferred_language: SignLanguage;
  daily_goal_xp: number;
  xp: number;
  current_streak: number;
  longest_streak: number;
  last_active_date: string | null;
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
