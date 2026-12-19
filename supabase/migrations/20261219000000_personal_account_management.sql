-- Self-service personal account management RPCs for authenticated users.
-- Idempotent: safe to run on existing databases or after prior migrations.
--
-- SECURITY NOTES:
--   1. `reset_own_progress()` only touches rows belonging to `auth.uid()` and clears
--      XP/streak stats through the internal trigger guard (`visualingo.internal`).
--   2. `delete_own_account()` only deletes `auth.uid()` from `auth.users` (cascading
--      profile & progress rows and nulling `created_by` references) and refuses to
--      delete DB-managed App Manager accounts (`is_app_manager = true`).

create or replace function public.reset_own_progress()
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  delete from public.lesson_progress where user_id = v_uid;
  delete from public.quiz_attempts where user_id = v_uid;
  delete from public.daily_activity where user_id = v_uid;

  perform set_config('visualingo.internal', 'on', true);
  update public.profiles
  set
    xp = 0,
    current_streak = 0,
    longest_streak = 0,
    last_active_date = null
  where id = v_uid
  returning * into v_profile;
  perform set_config('visualingo.internal', 'off', true);

  if not found then
    raise exception 'Profile not found';
  end if;

  return v_profile;
end;
$$;

create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_is_app_manager boolean := false;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select coalesce(p.is_app_manager, false)
  into v_is_app_manager
  from public.profiles p
  where p.id = v_uid;

  if v_is_app_manager then
    raise exception 'App Manager accounts can only be removed directly in the database';
  end if;

  delete from auth.users where id = v_uid;
end;
$$;

grant execute on function public.reset_own_progress() to authenticated;
grant execute on function public.delete_own_account() to authenticated;
