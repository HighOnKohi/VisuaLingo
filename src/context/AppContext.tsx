import type { Session } from '@supabase/supabase-js';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import {
  fetchCustomSigns,
  fetchLessons,
  fetchProfile,
  fetchProgress,
  fetchResourceCategories,
  fetchResources,
  recordQuiz,
  updateProfile,
} from '@/lib/api';
import {
  DEFAULT_SETTINGS,
  loadCachedCustomSigns,
  loadSettings,
  resetLocalProgress,
  saveSettings,
  type LocalSettings,
} from '@/lib/local-store';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  CustomSign,
  Lesson,
  Profile,
  ProgressSnapshot,
  QuizResult,
  Resource,
  ResourceCategory,
  SignLanguage,
} from '@/lib/types';
import { setActiveCustomSigns } from '@/recognition/custom-signs';

interface AppContextValue {
  ready: boolean;
  supabaseEnabled: boolean;
  session: Session | null;
  profile: Profile | null;
  isAdmin: boolean;
  language: SignLanguage;
  settings: LocalSettings;
  lessons: Lesson[];
  progress: ProgressSnapshot;
  categories: ResourceCategory[];
  resources: Resource[];
  customSigns: CustomSign[];
  setLanguage: (lang: SignLanguage) => Promise<void>;
  updateSettings: (patch: Partial<LocalSettings>) => Promise<void>;
  refreshAll: () => Promise<void>;
  refreshResources: () => Promise<void>;
  refreshCustomSigns: () => Promise<void>;
  completeQuiz: (lesson: Lesson, score: number, total: number) => Promise<QuizResult>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, displayName: string) => Promise<{ needsConfirm: boolean }>;
  signOut: () => Promise<void>;
  resetGuestProgress: () => Promise<void>;
}

const EMPTY_PROGRESS: ProgressSnapshot = {
  stats: { xp: 0, current_streak: 0, longest_streak: 0, last_active_date: null, daily_goal_xp: 20 },
  progress: {},
  attempts: [],
  activity: [],
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<LocalSettings>(DEFAULT_SETTINGS);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [progress, setProgress] = useState<ProgressSnapshot>(EMPTY_PROGRESS);
  const [categories, setCategories] = useState<ResourceCategory[]>([]);
  const [resources, setResources] = useState<Resource[]>([]);
  const [customSigns, setCustomSigns] = useState<CustomSign[]>([]);

  const language: SignLanguage = profile?.preferred_language ?? settings.language;
  const userId = session?.user?.id ?? null;
  const isAdmin = Boolean(profile?.is_admin);

  const loadData = useCallback(
    async (lang: SignLanguage, uid: string | null, goal: number, admin: boolean) => {
      const [ls, prog, cats, res, signs] = await Promise.all([
        fetchLessons(lang, admin),
        fetchProgress(uid, goal),
        fetchResourceCategories(),
        fetchResources({ language: admin ? undefined : lang, includeUnpublished: admin }),
        fetchCustomSigns({ includeUnpublished: admin }),
      ]);
      setActiveCustomSigns(signs);
      setLessons(ls);
      setProgress(prog);
      setCategories(cats);
      setResources(res);
      setCustomSigns(signs);
    },
    [],
  );

  // Boot: load local settings & Supabase session
  useEffect(() => {
    let active = true;
    (async () => {
      const [local, cachedSigns] = await Promise.all([loadSettings(), loadCachedCustomSigns()]);
      if (!active) return;
      setSettings(local);
      if (cachedSigns.length > 0) {
        setActiveCustomSigns(cachedSigns);
        setCustomSigns(cachedSigns);
      }

      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (!active) return;
        const sess = data.session;
        setSession(sess);
        let prof: Profile | null = null;
        if (sess?.user) {
          try {
            prof = await fetchProfile(sess.user.id);
          } catch {
            prof = null;
          }
        }
        if (!active) return;
        setProfile(prof);
        const lang = prof?.preferred_language ?? local.language;
        const goal = prof?.daily_goal_xp ?? local.daily_goal_xp;
        try {
          await loadData(lang, sess?.user?.id ?? null, goal, Boolean(prof?.is_admin));
        } catch (err) {
          console.warn('Initial load failed:', err);
        }
      } else {
        await loadData(local.language, null, local.daily_goal_xp, false);
      }
      if (active) setReady(true);
    })();

    if (!supabase) return () => { active = false; };
    const { data: sub } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      setSession(nextSession);
      if (nextSession?.user) {
        try {
          const prof = await fetchProfile(nextSession.user.id);
          setProfile(prof);
          const local = await loadSettings();
          await loadData(
            prof?.preferred_language ?? local.language,
            nextSession.user.id,
            prof?.daily_goal_xp ?? local.daily_goal_xp,
            Boolean(prof?.is_admin),
          );
        } catch (err) {
          console.warn('Auth sync error:', err);
        }
      } else {
        setProfile(null);
        const local = await loadSettings();
        await loadData(local.language, null, local.daily_goal_xp, false);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadData]);

  const refreshAll = useCallback(async () => {
    await loadData(language, userId, profile?.daily_goal_xp ?? settings.daily_goal_xp, isAdmin);
  }, [isAdmin, language, loadData, profile?.daily_goal_xp, settings.daily_goal_xp, userId]);

  const refreshResources = useCallback(async () => {
    const [cats, res] = await Promise.all([
      fetchResourceCategories(),
      fetchResources({ language: isAdmin ? undefined : language, includeUnpublished: isAdmin }),
    ]);
    setCategories(cats);
    setResources(res);
  }, [isAdmin, language]);

  const refreshCustomSigns = useCallback(async () => {
    const signs = await fetchCustomSigns({ includeUnpublished: isAdmin });
    setActiveCustomSigns(signs);
    setCustomSigns(signs);
  }, [isAdmin]);

  const setLanguage = useCallback(
    async (lang: SignLanguage) => {
      const next = { ...settings, language: lang };
      setSettings(next);
      await saveSettings(next);
      if (userId && supabase) {
        const updated = await updateProfile(userId, { preferred_language: lang });
        setProfile(updated);
      }
      await loadData(lang, userId, profile?.daily_goal_xp ?? next.daily_goal_xp, isAdmin);
    },
    [isAdmin, loadData, profile?.daily_goal_xp, settings, userId],
  );

  const updateSettings = useCallback(
    async (patch: Partial<LocalSettings>) => {
      const next = { ...settings, ...patch };
      setSettings(next);
      await saveSettings(next);
      if (patch.daily_goal_xp && userId && supabase) {
        const updated = await updateProfile(userId, { daily_goal_xp: patch.daily_goal_xp });
        setProfile(updated);
      }
      setProgress((prev) => ({
        ...prev,
        stats: { ...prev.stats, daily_goal_xp: next.daily_goal_xp },
      }));
    },
    [settings, userId],
  );

  const completeQuiz = useCallback(
    async (lesson: Lesson, score: number, total: number) => {
      const goal = profile?.daily_goal_xp ?? settings.daily_goal_xp;
      const result = await recordQuiz(userId, lesson, score, total, goal);
      const snap = await fetchProgress(userId, goal);
      setProgress(snap);
      if (userId && supabase) {
        fetchProfile(userId).then(setProfile).catch(() => {});
      }
      return result;
    },
    [profile?.daily_goal_xp, settings.daily_goal_xp, userId],
  );

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
  }, []);

  const signUp = useCallback(async (email: string, password: string, displayName: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { display_name: displayName.trim() } },
    });
    if (error) throw error;
    return { needsConfirm: !data.session };
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
  }, []);

  const resetGuestProgress = useCallback(async () => {
    await resetLocalProgress();
    await loadData(language, null, settings.daily_goal_xp, false);
  }, [language, loadData, settings.daily_goal_xp]);

  const contextValue = useMemo<AppContextValue>(
    () => ({
      ready,
      supabaseEnabled: isSupabaseConfigured,
      session,
      profile,
      isAdmin,
      language,
      settings,
      lessons,
      progress,
      categories,
      resources,
      customSigns,
      setLanguage,
      updateSettings,
      refreshAll,
      refreshResources,
      refreshCustomSigns,
      completeQuiz,
      signIn,
      signUp,
      signOut,
      resetGuestProgress,
    }),
    [
      ready,
      session,
      profile,
      isAdmin,
      language,
      settings,
      lessons,
      progress,
      categories,
      resources,
      customSigns,
      setLanguage,
      updateSettings,
      refreshAll,
      refreshResources,
      refreshCustomSigns,
      completeQuiz,
      signIn,
      signUp,
      signOut,
      resetGuestProgress,
    ],
  );

  return <AppContext.Provider value={contextValue}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
