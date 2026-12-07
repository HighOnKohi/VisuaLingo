/**
 * Data access layer. Uses Supabase when configured, otherwise the bundled curriculum
 * and local storage (guest mode). Progress for signed-out users is always local.
 */
import { SEED_LESSONS, SEED_RESOURCE_CATEGORIES, SEED_RESOURCES } from '@/content/curriculum';

import { addDays, toLocalDateString } from './dates';
import {
  loadCachedCustomSigns,
  loadLocalSnapshot,
  recordLocalQuiz,
  saveCachedCustomSigns,
} from './local-store';
import { requireSupabase, supabase } from './supabase';
import type {
  CustomSign,
  CustomSignInput,
  Lesson,
  LessonItem,
  Profile,
  ProgressSnapshot,
  QuizQuestionRow,
  QuizResult,
  Resource,
  ResourceCategory,
  SignLanguage,
} from './types';

// ---------------------------------------------------------------------------
// Offline curriculum (ids are deterministic: "<language>:<slug>")
// ---------------------------------------------------------------------------
const OFFLINE_LESSONS: Lesson[] = SEED_LESSONS.map((l, li) => {
  const id = `${l.language}:${l.slug}`;
  return {
    id,
    slug: l.slug,
    language: l.language,
    category: l.category,
    title: l.title,
    description: l.description,
    order_index: li,
    xp_reward: l.xp_reward,
    pass_percent: 70,
    is_published: true,
    quiz_questions: [],
    items: l.items.map((it, ii) => ({
      id: `${id}:${it.sign_label}`,
      lesson_id: id,
      sign_label: it.sign_label,
      meaning: it.meaning,
      instructions: it.instructions,
      media_url: it.media_url ?? null,
      recognizable: it.recognizable,
      order_index: ii,
    })),
  };
});

const OFFLINE_CATEGORIES: ResourceCategory[] = SEED_RESOURCE_CATEGORIES.map((c, i) => ({
  id: c.slug,
  name: c.name,
  slug: c.slug,
  description: c.description,
  icon: c.icon,
  color: c.color,
  order_index: i,
}));

const OFFLINE_RESOURCES: Resource[] = SEED_RESOURCES.map((r, i) => ({
  id: `offline-${i}`,
  category_id: r.category_slug,
  title: r.title,
  description: r.description,
  url: r.url,
  resource_type: r.resource_type,
  thumbnail_url: null,
  display_mode: r.display_mode,
  language: r.language,
  tags: r.tags,
  accent_color: null,
  is_featured: !!r.is_featured,
  is_published: true,
  order_index: i,
}));

function sortLesson(l: Lesson): Lesson {
  return {
    ...l,
    items: [...(l.items ?? [])].sort((a, b) => a.order_index - b.order_index),
    quiz_questions: [...(l.quiz_questions ?? [])].sort((a, b) => a.order_index - b.order_index),
  };
}

// ---------------------------------------------------------------------------
// Lessons
// ---------------------------------------------------------------------------
export async function fetchLessons(language: SignLanguage, includeUnpublished = false): Promise<Lesson[]> {
  if (!supabase) return OFFLINE_LESSONS.filter((l) => l.language === language);
  let query = supabase
    .from('lessons')
    .select('*, items:lesson_items(*), quiz_questions(*)')
    .eq('language', language)
    .order('order_index');
  if (!includeUnpublished) query = query.eq('is_published', true);
  const { data, error } = await query;
  if (error) throw error;
  return (data as Lesson[]).map(sortLesson);
}

export async function fetchLesson(id: string): Promise<Lesson | null> {
  if (!supabase) return OFFLINE_LESSONS.find((l) => l.id === id) ?? null;
  const { data, error } = await supabase
    .from('lessons')
    .select('*, items:lesson_items(*), quiz_questions(*)')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data ? sortLesson(data as Lesson) : null;
}

/** All items for a language — used for quiz distractors. */
export async function fetchAllItems(language: SignLanguage): Promise<LessonItem[]> {
  const lessons = await fetchLessons(language);
  return lessons.flatMap((l) => l.items);
}

// ---------------------------------------------------------------------------
// Profile & progress
// ---------------------------------------------------------------------------
export async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await requireSupabase().from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data as Profile | null;
}

export async function updateProfile(userId: string, patch: Partial<Profile>): Promise<Profile> {
  const { data, error } = await requireSupabase()
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select('*')
    .single();
  if (error) throw error;
  return data as Profile;
}

export async function fetchProgress(userId: string | null, goal: number): Promise<ProgressSnapshot> {
  if (!supabase || !userId) return loadLocalSnapshot(goal);
  const since = addDays(toLocalDateString(), -180);
  const [profile, progress, attempts, activity] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).single(),
    supabase.from('lesson_progress').select('*').eq('user_id', userId),
    supabase.from('quiz_attempts').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50),
    supabase.from('daily_activity').select('*').eq('user_id', userId).gte('activity_date', since),
  ]);
  for (const r of [profile, progress, attempts, activity]) if (r.error) throw r.error;
  const p = profile.data as Profile;
  return {
    stats: {
      xp: p.xp,
      current_streak: p.current_streak,
      longest_streak: p.longest_streak,
      last_active_date: p.last_active_date,
      daily_goal_xp: p.daily_goal_xp,
    },
    progress: Object.fromEntries((progress.data ?? []).map((row) => [row.lesson_id, row])),
    attempts: attempts.data ?? [],
    activity: activity.data ?? [],
  };
}

export async function recordQuiz(
  userId: string | null,
  lesson: Lesson,
  score: number,
  total: number,
  goal: number,
): Promise<QuizResult> {
  if (!supabase || !userId) return recordLocalQuiz(lesson, score, total, goal);
  const today = toLocalDateString();
  const before = await fetchProfile(userId);
  const { data, error } = await supabase.rpc('record_quiz_attempt', {
    p_lesson_id: lesson.id,
    p_score: score,
    p_total: total,
    p_local_date: today,
  });
  if (error) throw error;
  const p = data as Profile;
  const percent = Math.round((100 * score) / total);
  return {
    stats: {
      xp: p.xp,
      current_streak: p.current_streak,
      longest_streak: p.longest_streak,
      last_active_date: p.last_active_date,
      daily_goal_xp: p.daily_goal_xp,
    },
    xpEarned: p.xp - (before?.xp ?? 0),
    passed: percent >= lesson.pass_percent,
    percent,
    streakExtended: before?.last_active_date !== today,
  };
}

// ---------------------------------------------------------------------------
// Resources
// ---------------------------------------------------------------------------
export async function fetchResourceCategories(): Promise<ResourceCategory[]> {
  if (!supabase) return OFFLINE_CATEGORIES;
  const { data, error } = await supabase.from('resource_categories').select('*').order('order_index');
  if (error) throw error;
  return data as ResourceCategory[];
}

export async function fetchResources(opts: { language?: SignLanguage; includeUnpublished?: boolean } = {}): Promise<Resource[]> {
  let rows: Resource[];
  if (!supabase) {
    rows = OFFLINE_RESOURCES;
  } else {
    let q = supabase.from('resources').select('*').order('order_index').order('created_at', { ascending: false });
    if (!opts.includeUnpublished) q = q.eq('is_published', true);
    const { data, error } = await q;
    if (error) throw error;
    rows = data as Resource[];
  }
  const fslRows = rows.filter((r) => !r.language || r.language === 'fsl');
  return opts.language ? fslRows.filter((r) => !r.language || r.language === opts.language) : fslRows;
}

export async function fetchResource(id: string): Promise<Resource | null> {
  if (!supabase) return OFFLINE_RESOURCES.find((r) => r.id === id) ?? null;
  const { data, error } = await supabase.from('resources').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as Resource | null;
}

// ---------------------------------------------------------------------------
// Admin mutations (RLS enforces is_admin on the server)
// ---------------------------------------------------------------------------
export type ResourceInput = Omit<Resource, 'id'> & { id?: string };
export type CategoryInput = Omit<ResourceCategory, 'id'> & { id?: string };

export async function saveResource(input: ResourceInput): Promise<Resource> {
  const sb = requireSupabase();
  const { id, ...rest } = input;
  const res = id
    ? await sb.from('resources').update({ ...rest, updated_at: new Date().toISOString() }).eq('id', id).select('*').single()
    : await sb.from('resources').insert(rest).select('*').single();
  if (res.error) throw res.error;
  return res.data as Resource;
}

export async function deleteResource(id: string): Promise<void> {
  const { error } = await requireSupabase().from('resources').delete().eq('id', id);
  if (error) throw error;
}

export async function saveCategory(input: CategoryInput): Promise<ResourceCategory> {
  const sb = requireSupabase();
  const { id, ...rest } = input;
  const res = id
    ? await sb.from('resource_categories').update(rest).eq('id', id).select('*').single()
    : await sb.from('resource_categories').insert(rest).select('*').single();
  if (res.error) throw res.error;
  return res.data as ResourceCategory;
}

export async function deleteCategory(id: string): Promise<void> {
  const { error } = await requireSupabase().from('resource_categories').delete().eq('id', id);
  if (error) throw error;
}

export async function saveLessonItem(item: Partial<LessonItem> & { lesson_id: string }): Promise<LessonItem> {
  const sb = requireSupabase();
  const { id, ...rest } = item;
  const res = id
    ? await sb.from('lesson_items').update(rest).eq('id', id).select('*').single()
    : await sb.from('lesson_items').insert(rest).select('*').single();
  if (res.error) throw res.error;
  return res.data as LessonItem;
}

export async function deleteLessonItem(id: string): Promise<void> {
  const { error } = await requireSupabase().from('lesson_items').delete().eq('id', id);
  if (error) throw error;
}

export async function updateLesson(id: string, patch: Partial<Omit<Lesson, 'items' | 'quiz_questions'>>): Promise<void> {
  const { error } = await requireSupabase().from('lessons').update(patch).eq('id', id);
  if (error) throw error;
}

export async function saveQuizQuestion(q: Partial<QuizQuestionRow> & { lesson_id: string }): Promise<void> {
  const sb = requireSupabase();
  const { id, ...rest } = q;
  const res = id ? await sb.from('quiz_questions').update(rest).eq('id', id) : await sb.from('quiz_questions').insert(rest);
  if (res.error) throw res.error;
}

export async function deleteQuizQuestion(id: string): Promise<void> {
  const { error } = await requireSupabase().from('quiz_questions').delete().eq('id', id);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Custom Admin-Trained Signs (landmarks-only; synced to all users + cached offline)
// ---------------------------------------------------------------------------
export async function fetchCustomSigns(opts: { includeUnpublished?: boolean } = {}): Promise<CustomSign[]> {
  if (!supabase) {
    const cached = await loadCachedCustomSigns();
    return opts.includeUnpublished ? cached : cached.filter((s) => s.is_published);
  }
  try {
    let q = supabase
      .from('custom_signs')
      .select('*')
      .eq('language', 'fsl')
      .order('updated_at', { ascending: false });
    if (!opts.includeUnpublished) q = q.eq('is_published', true);
    const { data, error } = await q;
    if (error) {
      // Gracefully degrade if the custom_signs migration has not been applied to this DB yet.
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return loadCachedCustomSigns();
      }
      throw error;
    }
    const rows = (data ?? []) as CustomSign[];
    await saveCachedCustomSigns(rows.filter((r) => r.is_published));
    return rows;
  } catch (err) {
    const cached = await loadCachedCustomSigns();
    if (cached.length > 0) return opts.includeUnpublished ? cached : cached.filter((s) => s.is_published);
    console.warn('fetchCustomSigns fallback:', err);
    return [];
  }
}

export async function saveCustomSign(input: CustomSignInput): Promise<CustomSign> {
  const sb = requireSupabase();
  const { id, ...rest } = input;
  const payload = {
    ...rest,
    updated_at: new Date().toISOString(),
  };
  const res = id
    ? await sb.from('custom_signs').update(payload).eq('id', id).select('*').single()
    : await sb
        .from('custom_signs')
        .upsert(payload, { onConflict: 'language,slug' })
        .select('*')
        .single();
  if (res.error) throw res.error;
  return res.data as CustomSign;
}

export async function deleteCustomSign(id: string): Promise<void> {
  const { error } = await requireSupabase().from('custom_signs').delete().eq('id', id);
  if (error) throw error;
}
