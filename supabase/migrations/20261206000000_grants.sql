-- Explicit least-privilege table & function grants for Supabase PostgREST roles.
-- Newer Supabase projects do not always auto-grant privileges on public tables to
-- anon/authenticated, causing 42501 ("permission denied for table ...") before RLS runs.
-- Row Level Security policies in 20261204000000_init.sql continue to enforce row access.

grant usage on schema public to anon, authenticated;

-- Public read-only curriculum & published resources for signed-out visitors
grant select on
  public.lessons,
  public.lesson_items,
  public.quiz_questions,
  public.resource_categories,
  public.resources
to anon;

-- Signed-in users: read/update own profile (privileged columns guarded by protect_profile_columns trigger)
grant select, update on public.profiles to authenticated;

-- Signed-in users: read-only progress tables (writes happen exclusively via record_quiz_attempt RPC)
grant select on
  public.lesson_progress,
  public.quiz_attempts,
  public.daily_activity
to authenticated;

-- Admin-managed tables (RLS restricts INSERT/UPDATE/DELETE to public.is_admin())
grant select, insert, update, delete on
  public.lessons,
  public.lesson_items,
  public.quiz_questions,
  public.resource_categories,
  public.resources
to authenticated;

-- Helper & RPC functions
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.record_quiz_attempt(uuid, integer, integer, date) to authenticated;
