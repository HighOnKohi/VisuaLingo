import type { Session } from '@supabase/supabase-js';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';

import { isInvalidCredentialsError } from '@/lib/account';
import {
  deleteOwnAccount,
  fetchBuiltInSignSettings,
  fetchCustomSigns,
  fetchLessons,
  fetchProfile,
  fetchProgress,
  fetchResourceCategories,
  fetchResources,
  recordQuiz,
  resetOwnProgress,
  updateProfile,
} from '@/lib/api';
import {
  DEFAULT_SETTINGS,
  loadCachedBuiltInSignSettings,
  loadCachedCustomSigns,
  loadSettings,
  resetLocalProgress,
  saveSettings,
  type LocalSettings,
} from '@/lib/local-store';
import {
  hasAnyAdminAccess,
  resolvePermissions,
  type AccountPermissions,
} from '@/lib/permissions';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  BuiltInSignSetting,
  CustomSign,
  Lesson,
  Profile,
  ProgressSnapshot,
  QuizResult,
  Resource,
  ResourceCategory,
  SignLanguage,
} from '@/lib/types';
import { setActiveBuiltInSignSettings } from '@/recognition/built-in-signs';
import { setActiveCustomSigns } from '@/recognition/custom-signs';

interface AppContextValue {
  ready: boolean;
  supabaseEnabled: boolean;
  session: Session | null;
  profile: Profile | null;
  isAdmin: boolean;
  isAppManager: boolean;
  permissions: AccountPermissions;
  hasAdminAccess: boolean;
  language: SignLanguage;
  settings: LocalSettings;
  lessons: Lesson[];
  progress: ProgressSnapshot;
  categories: ResourceCategory[];
  resources: Resource[];
  customSigns: CustomSign[];
  builtInSignSettings: BuiltInSignSetting[];
  updateSettings: (patch: Partial<LocalSettings>) => Promise<void>;
  refreshAll: () => Promise<void>;
  refreshResources: () => Promise<void>;
  refreshCustomSigns: () => Promise<void>;
  refreshBuiltInSignSettings: () => Promise<void>;
  completeQuiz: (lesson: Lesson, score: number, total: number) => Promise<QuizResult>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, displayName: string) => Promise<{ needsConfirm: boolean }>;
  signOut: () => Promise<void>;
  signOutScope: (scope: 'local' | 'others' | 'global') => Promise<void>;
  updateAccountProfile: (patch: { display_name?: string }) => Promise<Profile>;
  changePassword: (opts: { currentPassword: string; newPassword: string; nonce?: string }) => Promise<void>;
  requestReauthentication: () => Promise<void>;
  changeEmail: (opts: { newEmail: string; currentPassword: string }) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resetAccountProgress: () => Promise<void>;
  deleteAccount: (currentPassword: string) => Promise<void>;
  resetGuestProgress: () => Promise<void>;
}

const EMPTY_PROGRESS: ProgressSnapshot = {
  stats: { xp: 0, current_streak: 0, longest_streak: 0, last_active_date: null, daily_goal_xp: 20 },
  progress: {},
  attempts: [],
  activity: [],
};

export const AppContext = createContext<AppContextValue | null>(null);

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
  const [builtInSignSettings, setBuiltInSignSettings] = useState<BuiltInSignSetting[]>([]);

  const language: SignLanguage = 'fsl';
  const userId = session?.user?.id ?? null;
  const userEmail = session?.user?.email ?? null;
  const isAppManager = Boolean(profile?.is_app_manager);
  const permissions = useMemo(() => resolvePermissions(profile), [profile]);
  const hasAdminAccess = hasAnyAdminAccess(profile);
  const isAdmin = Boolean(profile?.is_admin || isAppManager);

  const loadData = useCallback(
    async (lang: SignLanguage, uid: string | null, goal: number, perms: AccountPermissions) => {
      const [ls, prog, cats, res, signs, builtIn] = await Promise.all([
        fetchLessons(lang, perms.manage_lessons),
        fetchProgress(uid, goal),
        fetchResourceCategories({
          includeUnpublished: perms.manage_categories || perms.manage_resources,
        }),
        fetchResources({
          language: perms.manage_resources ? undefined : lang,
          includeUnpublished: perms.manage_resources,
        }),
        fetchCustomSigns({ includeUnpublished: perms.manage_custom_signs }),
        fetchBuiltInSignSettings(),
      ]);
      setActiveCustomSigns(signs);
      setActiveBuiltInSignSettings(builtIn);
      setLessons(ls);
      setProgress(prog);
      setCategories(cats);
      setResources(res);
      setCustomSigns(signs);
      setBuiltInSignSettings(builtIn);
    },
    [],
  );

  // Boot: load local settings & Supabase session
  useEffect(() => {
    let active = true;
    (async () => {
      const [local, cachedSigns, cachedBuiltIn] = await Promise.all([
        loadSettings(),
        loadCachedCustomSigns(),
        loadCachedBuiltInSignSettings(),
      ]);
      if (!active) return;
      setSettings(local);
      if (cachedSigns.length > 0) {
        setActiveCustomSigns(cachedSigns);
        setCustomSigns(cachedSigns);
      }
      if (cachedBuiltIn.length > 0) {
        setActiveBuiltInSignSettings(cachedBuiltIn);
        setBuiltInSignSettings(cachedBuiltIn);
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
        const goal = prof?.daily_goal_xp ?? local.daily_goal_xp;
        try {
          await loadData('fsl', sess?.user?.id ?? null, goal, resolvePermissions(prof));
        } catch (err) {
          console.warn('Initial load failed:', err);
        }
      } else {
        await loadData('fsl', null, local.daily_goal_xp, resolvePermissions(null));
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
            'fsl',
            nextSession.user.id,
            prof?.daily_goal_xp ?? local.daily_goal_xp,
            resolvePermissions(prof),
          );
        } catch (err) {
          console.warn('Auth sync error:', err);
        }
      } else {
        setProfile(null);
        const local = await loadSettings();
        await loadData('fsl', null, local.daily_goal_xp, resolvePermissions(null));
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadData]);

  const refreshAll = useCallback(async () => {
    let activePerms = permissions;
    let goal = profile?.daily_goal_xp ?? settings.daily_goal_xp;
    if (userId && supabase) {
      try {
        const freshProf = await fetchProfile(userId);
        if (freshProf) {
          setProfile(freshProf);
          activePerms = resolvePermissions(freshProf);
          goal = freshProf.daily_goal_xp ?? goal;
        }
      } catch {
        // ignore transient profile fetch errors; fall back to cached profile
      }
    }
    await loadData(language, userId, goal, activePerms);
  }, [language, loadData, permissions, profile?.daily_goal_xp, settings.daily_goal_xp, userId]);

  const refreshResources = useCallback(async () => {
    const [cats, res] = await Promise.all([
      fetchResourceCategories({
        includeUnpublished: permissions.manage_categories || permissions.manage_resources,
      }),
      fetchResources({
        language: permissions.manage_resources ? undefined : language,
        includeUnpublished: permissions.manage_resources,
      }),
    ]);
    setCategories(cats);
    setResources(res);
  }, [language, permissions.manage_categories, permissions.manage_resources]);

  const refreshCustomSigns = useCallback(async () => {
    const signs = await fetchCustomSigns({ includeUnpublished: permissions.manage_custom_signs });
    setActiveCustomSigns(signs);
    setCustomSigns(signs);
  }, [permissions.manage_custom_signs]);

  const refreshBuiltInSignSettings = useCallback(async () => {
    const settingsRows = await fetchBuiltInSignSettings();
    setActiveBuiltInSignSettings(settingsRows);
    setBuiltInSignSettings(settingsRows);
  }, []);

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

  const signOutScope = useCallback(async (scope: 'local' | 'others' | 'global') => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut({ scope });
    if (error) throw error;
  }, []);

  const verifyCurrentPassword = useCallback(
    async (currentPassword: string) => {
      if (!supabase || !userEmail) {
        throw new Error('You must be signed in to perform this action.');
      }
      const { error } = await supabase.auth.signInWithPassword({
        email: userEmail,
        password: currentPassword,
      });
      if (error) {
        if (isInvalidCredentialsError(error)) {
          throw new Error('Current password is incorrect.');
        }
        throw error;
      }
    },
    [userEmail],
  );

  const updateAccountProfile = useCallback(
    async (patch: { display_name?: string }) => {
      if (!supabase || !userId) {
        throw new Error('You must be signed in to update your profile.');
      }
      const updated = await updateProfile(userId, patch);
      setProfile(updated);
      if (patch.display_name !== undefined) {
        await supabase.auth
          .updateUser({ data: { display_name: patch.display_name } })
          .catch(() => {});
      }
      return updated;
    },
    [userId],
  );

  const requestReauthentication = useCallback(async () => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { error } = await supabase.auth.reauthenticate();
    if (error) throw error;
  }, []);

  const changePassword = useCallback(
    async ({
      currentPassword,
      newPassword,
      nonce,
    }: {
      currentPassword: string;
      newPassword: string;
      nonce?: string;
    }) => {
      if (!supabase) throw new Error('Supabase is not configured.');
      await verifyCurrentPassword(currentPassword);
      const { error } = await supabase.auth.updateUser(
        nonce?.trim() ? { password: newPassword, nonce: nonce.trim() } : { password: newPassword },
      );
      if (error) throw error;
    },
    [verifyCurrentPassword],
  );

  const changeEmail = useCallback(
    async ({ newEmail, currentPassword }: { newEmail: string; currentPassword: string }) => {
      if (!supabase) throw new Error('Supabase is not configured.');
      await verifyCurrentPassword(currentPassword);
      const emailRedirectTo =
        Platform.OS === 'web' && typeof window !== 'undefined'
          ? `${window.location.origin}/auth-callback`
          : 'visualingo://auth-callback';
      const { error } = await supabase.auth.updateUser(
        { email: newEmail.trim().toLowerCase() },
        { emailRedirectTo },
      );
      if (error) throw error;
    },
    [verifyCurrentPassword],
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const redirectTo =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? `${window.location.origin}/reset-password`
        : 'visualingo://reset-password';
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    if (error) throw error;
  }, []);

  const resetAccountProgress = useCallback(async () => {
    if (!supabase || !userId) {
      throw new Error('You must be signed in to reset your cloud progress.');
    }
    const updated = await resetOwnProgress();
    setProfile(updated);
    const snap = await fetchProgress(userId, updated.daily_goal_xp ?? settings.daily_goal_xp);
    setProgress(snap);
  }, [settings.daily_goal_xp, userId]);

  const deleteAccount = useCallback(
    async (currentPassword: string) => {
      if (!supabase || !userId) {
        throw new Error('You must be signed in to delete your account.');
      }
      await verifyCurrentPassword(currentPassword);
      await deleteOwnAccount();
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      setSession(null);
      setProfile(null);
      await loadData(language, null, settings.daily_goal_xp, resolvePermissions(null));
    },
    [language, loadData, settings.daily_goal_xp, userId, verifyCurrentPassword],
  );

  const resetGuestProgress = useCallback(async () => {
    await resetLocalProgress();
    await loadData(language, null, settings.daily_goal_xp, resolvePermissions(null));
  }, [language, loadData, settings.daily_goal_xp]);

  const contextValue = useMemo<AppContextValue>(
    () => ({
      ready,
      supabaseEnabled: isSupabaseConfigured,
      session,
      profile,
      isAdmin,
      isAppManager,
      permissions,
      hasAdminAccess,
      language,
      settings,
      lessons,
      progress,
      categories,
      resources,
      customSigns,
      builtInSignSettings,
      updateSettings,
      refreshAll,
      refreshResources,
      refreshCustomSigns,
      refreshBuiltInSignSettings,
      completeQuiz,
      signIn,
      signUp,
      signOut,
      signOutScope,
      updateAccountProfile,
      changePassword,
      requestReauthentication,
      changeEmail,
      sendPasswordReset,
      resetAccountProgress,
      deleteAccount,
      resetGuestProgress,
    }),
    [
      ready,
      session,
      profile,
      isAdmin,
      isAppManager,
      permissions,
      hasAdminAccess,
      language,
      settings,
      lessons,
      progress,
      categories,
      resources,
      customSigns,
      builtInSignSettings,
      updateSettings,
      refreshAll,
      refreshResources,
      refreshCustomSigns,
      refreshBuiltInSignSettings,
      completeQuiz,
      signIn,
      signUp,
      signOut,
      signOutScope,
      updateAccountProfile,
      changePassword,
      requestReauthentication,
      changeEmail,
      sendPasswordReset,
      resetAccountProgress,
      deleteAccount,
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
