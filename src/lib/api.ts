/**
 * Data access layer. Uses Supabase when configured, otherwise the bundled curriculum
 * and local storage (guest mode). Progress for signed-out users is always local.
 */
import { SEED_LESSONS, SEED_RESOURCE_CATEGORIES, SEED_RESOURCES } from '@/content/curriculum';

import { addDays, toLocalDateString } from './dates';
import {
  loadCachedBuiltInSignSettings,
  loadCachedCustomSigns,
  loadLocalSnapshot,
  recordLocalQuiz,
  saveCachedBuiltInSignSettings,
  saveCachedCustomSigns,
} from './local-store';
import { requireSupabase, supabase } from './supabase';
import type {
  AccountPermissions,
  BuiltInSignSetting,
  BuiltInSignSettingInput,
  CustomSign,
  CustomSignInput,
  Lesson,
  LessonItem,
  ManagedAccount,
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
      is_published: true,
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
  is_published: true,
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
    items: [...(l.items ?? [])]
      .map((it) => ({ ...it, is_published: it.is_published ?? true }))
      .sort((a, b) => a.order_index - b.order_index),
    quiz_questions: [...(l.quiz_questions ?? [])].sort((a, b) => a.order_index - b.order_index),
  };
}

function migrationHintError(
  err: { code?: string; message?: string },
  feature: string,
  migrationFile = 'supabase/migrations/20261209000000_prebuilt_management.sql',
): Error {
  if (
    err.code === '42703' ||
    err.code === '42P01' ||
    err.code === '42883' ||
    err.code === 'PGRST202' ||
    err.code === 'PGRST205'
  ) {
    return new Error(
      `Database migration required for ${feature}. Run ${migrationFile} in your Supabase SQL Editor.`,
    );
  }
  return new Error(err.message || `Failed to update ${feature}.`);
}

// ---------------------------------------------------------------------------
// Lessons
// ---------------------------------------------------------------------------
export async function fetchLessons(language: SignLanguage, includeUnpublished = false): Promise<Lesson[]> {
  if (!supabase) {
    return OFFLINE_LESSONS.filter(
      (l) => l.language === language && (includeUnpublished || l.is_published),
    );
  }
  let query = supabase
    .from('lessons')
    .select('*, items:lesson_items(*), quiz_questions(*)')
    .eq('language', language)
    .order('order_index');
  if (!includeUnpublished) query = query.eq('is_published', true);
  const { data, error } = await query;
  if (error) throw error;
  return (data as Lesson[]).map((row) => {
    const sorted = sortLesson(row);
    if (!includeUnpublished) {
      return { ...sorted, items: sorted.items.filter((it) => it.is_published !== false) };
    }
    return sorted;
  });
}

export async function fetchLesson(id: string, includeUnpublished = false): Promise<Lesson | null> {
  if (!supabase) return OFFLINE_LESSONS.find((l) => l.id === id) ?? null;
  const { data, error } = await supabase
    .from('lessons')
    .select('*, items:lesson_items(*), quiz_questions(*)')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const sorted = sortLesson(data as Lesson);
  if (!includeUnpublished) {
    return { ...sorted, items: sorted.items.filter((it) => it.is_published !== false) };
  }
  return sorted;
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
export async function fetchResourceCategories(
  opts: { includeUnpublished?: boolean } = {},
): Promise<ResourceCategory[]> {
  if (!supabase) {
    return OFFLINE_CATEGORIES.filter((c) => opts.includeUnpublished || c.is_published);
  }
  const { data, error } = await supabase.from('resource_categories').select('*').order('order_index');
  if (error) throw error;
  const normalized = (data as ResourceCategory[]).map((c) => ({
    ...c,
    is_published: c.is_published ?? true,
  }));
  return opts.includeUnpublished ? normalized : normalized.filter((c) => c.is_published !== false);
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
export type LessonInput = Omit<Lesson, 'id' | 'items' | 'quiz_questions'> & { id?: string };

export async function saveResource(input: ResourceInput): Promise<Resource> {
  const sb = requireSupabase();
  const { id, ...rest } = input;
  const res = id
    ? await sb.from('resources').update({ ...rest, updated_at: new Date().toISOString() }).eq('id', id).select('*').single()
    : await sb.from('resources').insert(rest).select('*').single();
  if (res.error) throw res.error;
  return res.data as Resource;
}

export async function toggleResourcePublished(id: string, isPublished: boolean): Promise<Resource> {
  const { data, error } = await requireSupabase()
    .from('resources')
    .update({ is_published: isPublished, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw error;
  return data as Resource;
}

export async function toggleResourceFeatured(id: string, isFeatured: boolean): Promise<Resource> {
  const { data, error } = await requireSupabase()
    .from('resources')
    .update({ is_featured: isFeatured, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw error;
  return data as Resource;
}

export async function deleteResource(id: string): Promise<void> {
  const { error } = await requireSupabase().from('resources').delete().eq('id', id);
  if (error) throw error;
}

export async function saveCategory(input: CategoryInput): Promise<ResourceCategory> {
  const sb = requireSupabase();
  const { id, ...rest } = input;
  let res = id
    ? await sb.from('resource_categories').update(rest).eq('id', id).select('*').single()
    : await sb.from('resource_categories').insert(rest).select('*').single();
  if (res.error?.code === '42703') {
    if (rest.is_published === false) {
      throw migrationHintError(res.error, 'category visibility toggles');
    }
    const { is_published: _ignored, ...legacyRest } = rest;
    res = id
      ? await sb.from('resource_categories').update(legacyRest).eq('id', id).select('*').single()
      : await sb.from('resource_categories').insert(legacyRest).select('*').single();
  }
  if (res.error) throw res.error;
  const row = res.data as ResourceCategory;
  return { ...row, is_published: row.is_published ?? true };
}

export async function toggleCategoryPublished(
  id: string,
  isPublished: boolean,
): Promise<ResourceCategory> {
  const { data, error } = await requireSupabase()
    .from('resource_categories')
    .update({ is_published: isPublished })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw migrationHintError(error, 'category visibility toggles');
  const row = data as ResourceCategory;
  return { ...row, is_published: row.is_published ?? true };
}

export async function deleteCategory(id: string): Promise<void> {
  const { error } = await requireSupabase().from('resource_categories').delete().eq('id', id);
  if (error) throw error;
}

export async function restoreSeedCategories(): Promise<number> {
  const sb = requireSupabase();
  const { data: existing, error: fetchErr } = await sb
    .from('resource_categories')
    .select('slug');
  if (fetchErr) throw fetchErr;
  const existingSlugs = new Set((existing ?? []).map((r: { slug: string }) => r.slug));
  const missing = SEED_RESOURCE_CATEGORIES.map((c, idx) => ({
    slug: c.slug,
    name: c.name,
    description: c.description,
    icon: c.icon,
    color: c.color,
    order_index: idx,
  })).filter((c) => !existingSlugs.has(c.slug));

  if (missing.length === 0) return 0;
  const { error: insertErr } = await sb.from('resource_categories').insert(missing);
  if (insertErr) throw insertErr;
  return missing.length;
}

export async function restoreSeedResources(categories: ResourceCategory[]): Promise<number> {
  const sb = requireSupabase();
  const { data: existing, error: fetchErr } = await sb.from('resources').select('url');
  if (fetchErr) throw fetchErr;
  const existingUrls = new Set((existing ?? []).map((r: { url: string }) => r.url));
  const catBySlug = new Map(categories.map((c) => [c.slug, c.id]));

  const missing = SEED_RESOURCES.filter((r) => !existingUrls.has(r.url)).map((r, idx) => ({
    category_id: catBySlug.get(r.category_slug) ?? null,
    title: r.title,
    description: r.description,
    url: r.url,
    resource_type: r.resource_type,
    thumbnail_url: null,
    display_mode: r.display_mode,
    language: r.language,
    tags: r.tags,
    accent_color: null,
    is_featured: Boolean(r.is_featured),
    is_published: true,
    order_index: idx,
  }));

  if (missing.length === 0) return 0;
  const { error: insertErr } = await sb.from('resources').insert(missing);
  if (insertErr) throw insertErr;
  return missing.length;
}

export async function saveLesson(input: LessonInput): Promise<Lesson> {
  const sb = requireSupabase();
  const { id, ...rest } = input;
  const res = id
    ? await sb.from('lessons').update(rest).eq('id', id).select('*, items:lesson_items(*), quiz_questions(*)').single()
    : await sb.from('lessons').insert(rest).select('*, items:lesson_items(*), quiz_questions(*)').single();
  if (res.error) throw res.error;
  return sortLesson(res.data as Lesson);
}

export async function deleteLesson(id: string): Promise<void> {
  const { error } = await requireSupabase().from('lessons').delete().eq('id', id);
  if (error) throw error;
}

export async function toggleLessonPublished(id: string, isPublished: boolean): Promise<void> {
  await updateLesson(id, { is_published: isPublished });
}

export async function saveLessonItem(
  item: Partial<LessonItem> & { lesson_id: string },
): Promise<LessonItem> {
  const sb = requireSupabase();
  const { id, ...rest } = item;
  let res = id
    ? await sb.from('lesson_items').update(rest).eq('id', id).select('*').single()
    : await sb.from('lesson_items').insert(rest).select('*').single();
  if (res.error?.code === '42703') {
    if (rest.is_published === false) {
      throw migrationHintError(res.error, 'lesson sign visibility toggles');
    }
    const { is_published: _ignored, ...legacyRest } = rest;
    res = id
      ? await sb.from('lesson_items').update(legacyRest).eq('id', id).select('*').single()
      : await sb.from('lesson_items').insert(legacyRest).select('*').single();
  }
  if (res.error) throw res.error;
  const row = res.data as LessonItem;
  return { ...row, is_published: row.is_published ?? true };
}

export async function toggleLessonItemPublished(
  id: string,
  isPublished: boolean,
): Promise<LessonItem> {
  const { data, error } = await requireSupabase()
    .from('lesson_items')
    .update({ is_published: isPublished })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw migrationHintError(error, 'lesson sign visibility toggles');
  const row = data as LessonItem;
  return { ...row, is_published: row.is_published ?? true };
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
// Pre-built Sign Settings (enable/disable + overrides synced across devices)
// ---------------------------------------------------------------------------
export async function fetchBuiltInSignSettings(): Promise<BuiltInSignSetting[]> {
  if (!supabase) {
    return loadCachedBuiltInSignSettings();
  }
  try {
    const { data, error } = await supabase
      .from('built_in_sign_settings')
      .select('*')
      .eq('language', 'fsl');
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return loadCachedBuiltInSignSettings();
      }
      throw error;
    }
    const rows = (data ?? []) as BuiltInSignSetting[];
    await saveCachedBuiltInSignSettings(rows);
    return rows;
  } catch (err) {
    const cached = await loadCachedBuiltInSignSettings();
    if (cached.length > 0) return cached;
    console.warn('fetchBuiltInSignSettings fallback:', err);
    return [];
  }
}

export async function saveBuiltInSignSetting(
  input: BuiltInSignSettingInput,
): Promise<BuiltInSignSetting> {
  const { data, error } = await requireSupabase()
    .from('built_in_sign_settings')
    .upsert(
      { ...input, updated_at: new Date().toISOString() },
      { onConflict: 'language,sign_id' },
    )
    .select('*')
    .single();
  if (error) throw migrationHintError(error, 'built-in FSL sign management');
  return data as BuiltInSignSetting;
}

export async function resetBuiltInSignSetting(
  language: SignLanguage,
  signId: string,
): Promise<void> {
  const { error } = await requireSupabase()
    .from('built_in_sign_settings')
    .delete()
    .eq('language', language)
    .eq('sign_id', signId);
  if (error) throw migrationHintError(error, 'built-in FSL sign management');
}

export async function enableAllBuiltInSigns(language: SignLanguage): Promise<void> {
  const { error } = await requireSupabase()
    .from('built_in_sign_settings')
    .update({ is_enabled: true, updated_at: new Date().toISOString() })
    .eq('language', language)
    .eq('is_enabled', false);
  if (error) throw migrationHintError(error, 'built-in FSL sign management');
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

export async function toggleCustomSignPublished(
  id: string,
  isPublished: boolean,
): Promise<CustomSign> {
  const { data, error } = await requireSupabase()
    .from('custom_signs')
    .update({ is_published: isPublished, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw error;
  return data as CustomSign;
}

export async function deleteCustomSign(id: string): Promise<void> {
  const { error } = await requireSupabase().from('custom_signs').delete().eq('id', id);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Bulk multi-select visibility & status toggles
// ---------------------------------------------------------------------------
export async function bulkToggleResourcesPublished(
  ids: string[],
  isPublished: boolean,
): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await requireSupabase()
    .from('resources')
    .update({ is_published: isPublished, updated_at: new Date().toISOString() })
    .in('id', ids);
  if (error) throw error;
}

export async function bulkToggleCategoriesPublished(
  ids: string[],
  isPublished: boolean,
): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await requireSupabase()
    .from('resource_categories')
    .update({ is_published: isPublished })
    .in('id', ids);
  if (error) throw migrationHintError(error, 'category visibility toggles');
}

export async function bulkToggleLessonsPublished(
  ids: string[],
  isPublished: boolean,
): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await requireSupabase()
    .from('lessons')
    .update({ is_published: isPublished })
    .in('id', ids);
  if (error) throw error;
}

export async function bulkToggleLessonItemsPublished(
  ids: string[],
  isPublished: boolean,
): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await requireSupabase()
    .from('lesson_items')
    .update({ is_published: isPublished })
    .in('id', ids);
  if (error) throw migrationHintError(error, 'lesson sign visibility toggles');
}

export async function bulkToggleBuiltInSignsEnabled(
  items: BuiltInSignSettingInput[],
): Promise<void> {
  if (items.length === 0) return;
  const now = new Date().toISOString();
  const payload = items.map((item) => ({ ...item, updated_at: now }));
  const { error } = await requireSupabase()
    .from('built_in_sign_settings')
    .upsert(payload, { onConflict: 'language,sign_id' });
  if (error) throw migrationHintError(error, 'built-in FSL sign management');
}

export async function bulkToggleCustomSignsPublished(
  ids: string[],
  isPublished: boolean,
): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await requireSupabase()
    .from('custom_signs')
    .update({ is_published: isPublished, updated_at: new Date().toISOString() })
    .in('id', ids);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// App Manager Account & Permission Management (DB-only App Manager role)
// ---------------------------------------------------------------------------
const MANAGER_MIGRATION = 'supabase/migrations/20261210000000_app_manager_permissions.sql';

export async function fetchManagedAccounts(): Promise<ManagedAccount[]> {
  const { data, error } = await requireSupabase().rpc('list_managed_accounts');
  if (error) {
    throw migrationHintError(error, 'App Manager account management', MANAGER_MIGRATION);
  }
  return (data ?? []) as ManagedAccount[];
}

export async function updateAccountPermissions(
  userId: string,
  isAdmin: boolean,
  permissions: AccountPermissions,
): Promise<ManagedAccount> {
  const { data, error } = await requireSupabase().rpc('update_account_permissions', {
    p_user_id: userId,
    p_is_admin: isAdmin,
    p_permissions: permissions,
  });
  if (error) {
    throw migrationHintError(error, 'account permission updates', MANAGER_MIGRATION);
  }
  const rows = Array.isArray(data) ? (data as ManagedAccount[]) : data ? [data as ManagedAccount] : [];
  if (!rows[0]) {
    throw new Error('Could not update account permissions.');
  }
  return rows[0];
}

// ---------------------------------------------------------------------------
// Self-service personal account management
// ---------------------------------------------------------------------------
const PERSONAL_ACCOUNT_MIGRATION =
  'supabase/migrations/20261219000000_personal_account_management.sql';

export async function resetOwnProgress(): Promise<Profile> {
  const { data, error } = await requireSupabase().rpc('reset_own_progress');
  if (error) {
    throw migrationHintError(error, 'progress reset', PERSONAL_ACCOUNT_MIGRATION);
  }
  return data as Profile;
}

export async function deleteOwnAccount(): Promise<void> {
  const { error } = await requireSupabase().rpc('delete_own_account');
  if (error) {
    throw migrationHintError(error, 'account deletion', PERSONAL_ACCOUNT_MIGRATION);
  }
}
