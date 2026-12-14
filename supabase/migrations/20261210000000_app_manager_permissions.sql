-- App Manager (DB-only) status & granular per-account permissions for Admin Studio.
-- Idempotent: safe to run on existing databases or after prior migrations.
--
-- IMPORTANT SECURITY & PRIVACY NOTES:
--   1. `is_app_manager` can NEVER be granted, revoked, or modified via the client API
--      or RPCs; it can ONLY be set directly in the database (e.g. Supabase SQL Editor).
--   2. App Manager accounts are excluded from `list_managed_accounts()` and hidden
--      by `profiles` RLS so they are never exposed or editable in the app UI.

-- 1. Columns on public.profiles
alter table public.profiles
  add column if not exists is_app_manager boolean not null default false;

alter table public.profiles
  add column if not exists permissions jsonb not null default '{}'::jsonb;

-- 2. Permission & role helper functions (SECURITY DEFINER avoids recursive RLS)
create or replace function public.is_app_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select is_app_manager from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select (is_admin or is_app_manager) from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.has_permission(p_perm text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select
        p.is_app_manager
        or (
          case
            when p.permissions ? p_perm then coalesce((p.permissions ->> p_perm)::boolean, false)
            else p.is_admin
          end
        )
      from public.profiles p
      where p.id = auth.uid()
    ),
    false
  );
$$;

-- 3. Harden protect_profile_columns() trigger:
--    - `is_app_manager` can only be altered by direct DB/superuser/service_role sessions.
--    - Existing App Manager rows can never have `is_admin` or `permissions` altered via RPC.
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_superuser boolean := (auth.uid() is null or auth.role() = 'service_role');
  v_is_internal boolean := (current_setting('visualingo.internal', true) = 'on');
begin
  if not v_is_superuser then
    new.is_app_manager := old.is_app_manager;
  end if;

  if v_is_superuser or v_is_internal then
    if not v_is_superuser and old.is_app_manager then
      new.is_admin := old.is_admin;
      new.permissions := old.permissions;
    end if;
    new.updated_at := now();
    return new;
  end if;

  new.is_app_manager := old.is_app_manager;
  new.is_admin := old.is_admin;
  new.permissions := old.permissions;
  new.xp := old.xp;
  new.current_streak := old.current_streak;
  new.longest_streak := old.longest_streak;
  new.last_active_date := old.last_active_date;
  new.updated_at := now();
  return new;
end;
$$;

-- 4. Tighten profiles RLS & apply granular content-table RLS
alter table public.resource_categories
  add column if not exists is_published boolean not null default true;

alter table public.lesson_items
  add column if not exists is_published boolean not null default true;

drop policy if exists "profiles: read own or admin" on public.profiles;
drop policy if exists "profiles: read own or manager" on public.profiles;
create policy "profiles: read own or manager" on public.profiles
  for select using (
    id = auth.uid()
    or (public.is_app_manager() and not is_app_manager)
  );

drop policy if exists "profiles: update own or admin" on public.profiles;
drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- Resources
drop policy if exists "resources: public read" on public.resources;
create policy "resources: public read" on public.resources
  for select using (is_published or public.has_permission('manage_resources'));

drop policy if exists "resources: admin write" on public.resources;
create policy "resources: admin write" on public.resources
  for all
  using (public.has_permission('manage_resources'))
  with check (public.has_permission('manage_resources'));

-- Resource Categories
drop policy if exists "resource_categories: public read" on public.resource_categories;
create policy "resource_categories: public read" on public.resource_categories
  for select using (
    is_published
    or public.has_permission('manage_categories')
    or public.has_permission('manage_resources')
  );

drop policy if exists "resource_categories: admin write" on public.resource_categories;
create policy "resource_categories: admin write" on public.resource_categories
  for all
  using (public.has_permission('manage_categories'))
  with check (public.has_permission('manage_categories'));

-- Lessons, Lesson Items & Quiz Questions
drop policy if exists "lessons: public read" on public.lessons;
create policy "lessons: public read" on public.lessons
  for select using (is_published or public.has_permission('manage_lessons'));

drop policy if exists "lessons: admin write" on public.lessons;
create policy "lessons: admin write" on public.lessons
  for all
  using (public.has_permission('manage_lessons'))
  with check (public.has_permission('manage_lessons'));

drop policy if exists "lesson_items: public read" on public.lesson_items;
create policy "lesson_items: public read" on public.lesson_items
  for select using (is_published or public.has_permission('manage_lessons'));

drop policy if exists "lesson_items: admin write" on public.lesson_items;
create policy "lesson_items: admin write" on public.lesson_items
  for all
  using (public.has_permission('manage_lessons'))
  with check (public.has_permission('manage_lessons'));

drop policy if exists "quiz_questions: admin write" on public.quiz_questions;
create policy "quiz_questions: admin write" on public.quiz_questions
  for all
  using (public.has_permission('manage_lessons'))
  with check (public.has_permission('manage_lessons'));

-- Built-in FSL Sign Settings
do $$
begin
  if to_regclass('public.built_in_sign_settings') is not null then
    drop policy if exists "built_in_sign_settings: admin write" on public.built_in_sign_settings;
    create policy "built_in_sign_settings: admin write" on public.built_in_sign_settings
      for all
      using (public.has_permission('manage_builtin_signs'))
      with check (public.has_permission('manage_builtin_signs'));
  end if;
end $$;

-- Custom Admin-Trained Signs
do $$
begin
  if to_regclass('public.custom_signs') is not null then
    drop policy if exists "custom_signs: public read" on public.custom_signs;
    create policy "custom_signs: public read" on public.custom_signs
      for select using (is_published or public.has_permission('manage_custom_signs'));

    drop policy if exists "custom_signs: admin write" on public.custom_signs;
    create policy "custom_signs: admin write" on public.custom_signs
      for all
      using (public.has_permission('manage_custom_signs'))
      with check (public.has_permission('manage_custom_signs'));
  end if;
end $$;

-- 5. App Manager Account Management RPCs (never expose App Manager accounts)
create or replace function public.list_managed_accounts()
returns table (
  id uuid,
  email text,
  display_name text,
  is_admin boolean,
  permissions jsonb,
  xp integer,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.is_app_manager() then
    raise exception 'App Manager access required';
  end if;

  return query
  select
    p.id,
    coalesce(u.email, '')::text as email,
    p.display_name,
    p.is_admin,
    coalesce(p.permissions, '{}'::jsonb) as permissions,
    p.xp,
    p.created_at,
    p.updated_at
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.is_app_manager = false
  order by p.is_admin desc, coalesce(p.display_name, u.email) asc;
end;
$$;

create or replace function public.update_account_permissions(
  p_user_id uuid,
  p_is_admin boolean,
  p_permissions jsonb
)
returns table (
  id uuid,
  email text,
  display_name text,
  is_admin boolean,
  permissions jsonb,
  xp integer,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_target public.profiles;
  v_perms jsonb := coalesce(p_permissions, '{}'::jsonb);
  v_clean_perms jsonb;
begin
  if not public.is_app_manager() then
    raise exception 'App Manager access required';
  end if;

  select * into v_target from public.profiles where profiles.id = p_user_id;
  if not found then
    raise exception 'Account not found';
  end if;

  if v_target.is_app_manager then
    raise exception 'App Manager accounts can only be modified directly in the database';
  end if;

  v_clean_perms := jsonb_build_object(
    'manage_resources', coalesce((v_perms ->> 'manage_resources')::boolean, false),
    'manage_categories', coalesce((v_perms ->> 'manage_categories')::boolean, false),
    'manage_lessons', coalesce((v_perms ->> 'manage_lessons')::boolean, false),
    'manage_builtin_signs', coalesce((v_perms ->> 'manage_builtin_signs')::boolean, false),
    'manage_custom_signs', coalesce((v_perms ->> 'manage_custom_signs')::boolean, false)
  );

  perform set_config('visualingo.internal', 'on', true);
  update public.profiles
  set
    is_admin = coalesce(p_is_admin, false),
    permissions = v_clean_perms
  where profiles.id = p_user_id;
  perform set_config('visualingo.internal', 'off', true);

  return query
  select
    p.id,
    coalesce(u.email, '')::text as email,
    p.display_name,
    p.is_admin,
    coalesce(p.permissions, '{}'::jsonb) as permissions,
    p.xp,
    p.created_at,
    p.updated_at
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = p_user_id;
end;
$$;

-- 6. Function execute grants
grant execute on function public.is_app_manager() to anon, authenticated;
grant execute on function public.has_permission(text) to anon, authenticated;
grant execute on function public.list_managed_accounts() to authenticated;
grant execute on function public.update_account_permissions(uuid, boolean, jsonb) to authenticated;

-- To promote an account to App Manager (DB-only), run in Supabase SQL Editor:
-- update public.profiles set is_app_manager = true, is_admin = true
-- where id = (select id from auth.users where email = 'you@example.com');
