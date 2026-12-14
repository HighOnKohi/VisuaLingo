/**
 * Granular Admin Studio permissions & App Manager role helpers.
 *
 * Parity with `public.has_permission()` / `public.is_app_manager()` in
 * `supabase/migrations/20261210000000_app_manager_permissions.sql`.
 *
 * Keep free of React/Expo imports and `@/` aliases so Node (`npm run test:core`)
 * can import directly.
 */

export const PERMISSION_KEYS = [
  'manage_resources',
  'manage_categories',
  'manage_lessons',
  'manage_builtin_signs',
  'manage_custom_signs',
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type AccountPermissions = Record<PermissionKey, boolean>;

export type AdminTabKey =
  | 'resources'
  | 'categories'
  | 'lessons'
  | 'builtin-signs'
  | 'signs'
  | 'accounts';

export interface PermissionProfileLike {
  is_admin?: boolean;
  is_app_manager?: boolean;
  permissions?: Partial<Record<PermissionKey, boolean>> | null;
}

export const EMPTY_PERMISSIONS: AccountPermissions = {
  manage_resources: false,
  manage_categories: false,
  manage_lessons: false,
  manage_builtin_signs: false,
  manage_custom_signs: false,
};

export const ALL_PERMISSIONS: AccountPermissions = {
  manage_resources: true,
  manage_categories: true,
  manage_lessons: true,
  manage_builtin_signs: true,
  manage_custom_signs: true,
};

export const PERMISSION_META: {
  key: PermissionKey;
  label: string;
  description: string;
}[] = [
  {
    key: 'manage_resources',
    label: 'Resources',
    description: 'Add, edit, delete, feature, and toggle learning resources',
  },
  {
    key: 'manage_categories',
    label: 'Categories',
    description: 'Create, edit, delete, and toggle resource categories',
  },
  {
    key: 'manage_lessons',
    label: 'Lessons & signs',
    description: 'Manage FSL lessons, lesson signs, and demo media links',
  },
  {
    key: 'manage_builtin_signs',
    label: 'Built-in FSL signs',
    description: 'Toggle and customize pre-built camera & dictionary signs',
  },
  {
    key: 'manage_custom_signs',
    label: 'Train custom signs',
    description: 'Record, train, publish, and toggle custom AI signs',
  },
];

export const ROLE_PRESETS: {
  id: string;
  label: string;
  is_admin: boolean;
  permissions: AccountPermissions;
}[] = [
  {
    id: 'learner',
    label: 'Learner',
    is_admin: false,
    permissions: { ...EMPTY_PERMISSIONS },
  },
  {
    id: 'content-editor',
    label: 'Content editor',
    is_admin: false,
    permissions: {
      manage_resources: true,
      manage_categories: true,
      manage_lessons: true,
      manage_builtin_signs: false,
      manage_custom_signs: false,
    },
  },
  {
    id: 'sign-trainer',
    label: 'Sign trainer',
    is_admin: false,
    permissions: {
      manage_resources: false,
      manage_categories: false,
      manage_lessons: true,
      manage_builtin_signs: true,
      manage_custom_signs: true,
    },
  },
  {
    id: 'full-admin',
    label: 'Full admin',
    is_admin: true,
    permissions: { ...ALL_PERMISSIONS },
  },
];

export function resolvePermissions(
  profile: PermissionProfileLike | null | undefined,
): AccountPermissions {
  if (!profile) return { ...EMPTY_PERMISSIONS };
  if (profile.is_app_manager) return { ...ALL_PERMISSIONS };

  const raw = profile.permissions;
  const legacyAdmin = Boolean(profile.is_admin);

  return {
    manage_resources:
      raw && typeof raw.manage_resources === 'boolean' ? raw.manage_resources : legacyAdmin,
    manage_categories:
      raw && typeof raw.manage_categories === 'boolean' ? raw.manage_categories : legacyAdmin,
    manage_lessons:
      raw && typeof raw.manage_lessons === 'boolean' ? raw.manage_lessons : legacyAdmin,
    manage_builtin_signs:
      raw && typeof raw.manage_builtin_signs === 'boolean'
        ? raw.manage_builtin_signs
        : legacyAdmin,
    manage_custom_signs:
      raw && typeof raw.manage_custom_signs === 'boolean' ? raw.manage_custom_signs : legacyAdmin,
  };
}

export function countEnabledPermissions(perms: AccountPermissions): number {
  let count = 0;
  for (const key of PERMISSION_KEYS) {
    if (perms[key]) count += 1;
  }
  return count;
}

export function hasAnyAdminAccess(profile: PermissionProfileLike | null | undefined): boolean {
  if (!profile) return false;
  if (profile.is_app_manager) return true;
  return countEnabledPermissions(resolvePermissions(profile)) > 0;
}

export function getRoleLabel(
  profile: PermissionProfileLike | null | undefined,
): 'App Manager' | 'Admin' | 'Staff' | 'Learner' {
  if (profile?.is_app_manager) return 'App Manager';
  if (profile?.is_admin) return 'Admin';
  if (hasAnyAdminAccess(profile)) return 'Staff';
  return 'Learner';
}

export function getAllowedAdminTabs(profile: PermissionProfileLike | null | undefined): AdminTabKey[] {
  if (!profile) return [];
  const perms = resolvePermissions(profile);
  const tabs: AdminTabKey[] = [];
  if (perms.manage_resources) tabs.push('resources');
  if (perms.manage_categories) tabs.push('categories');
  if (perms.manage_lessons) tabs.push('lessons');
  if (perms.manage_builtin_signs) tabs.push('builtin-signs');
  if (perms.manage_custom_signs) tabs.push('signs');
  if (profile.is_app_manager) tabs.push('accounts');
  return tabs;
}
