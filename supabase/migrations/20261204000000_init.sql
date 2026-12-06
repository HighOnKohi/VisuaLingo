-- VisuaLingo initial schema
-- Sign languages supported: 'asl' (American Sign Language), 'fsl' (Filipino Sign Language)

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  avatar_url text,
  is_admin boolean not null default false,
  preferred_language text not null default 'asl' check (preferred_language in ('asl', 'fsl')),
  daily_goal_xp integer not null default 20 check (daily_goal_xp > 0),
  xp integer not null default 0,
  current_streak integer not null default 0,
  longest_streak integer not null default 0,
  last_active_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Helper used by RLS policies. SECURITY DEFINER avoids recursive RLS on profiles.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

-- Create a profile row automatically when a user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Prevent non-admins from escalating privileges or editing their own stats directly.
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_setting('visualingo.internal', true) = 'on'
     or auth.uid() is null
     or auth.role() = 'service_role'
     or public.is_admin() then
    new.updated_at := now();
    return new;
  end if;
  new.is_admin := old.is_admin;
  new.xp := old.xp;
  new.current_streak := old.current_streak;
  new.longest_streak := old.longest_streak;
  new.last_active_date := old.last_active_date;
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_protect_columns
  before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- ---------------------------------------------------------------------------
-- Curriculum
-- ---------------------------------------------------------------------------
create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  language text not null check (language in ('asl', 'fsl')),
  category text not null check (category in ('alphabet', 'numbers', 'words', 'phrases')),
  title text not null,
  description text,
  order_index integer not null default 0,
  xp_reward integer not null default 10,
  pass_percent integer not null default 70 check (pass_percent between 0 and 100),
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  unique (language, slug)
);

create table public.lesson_items (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  sign_label text not null,             -- label emitted by the recognizer, e.g. 'A', '5', 'hello'
  meaning text not null,                -- what the sign means, e.g. 'Letter A', 'Thank you'
  instructions text,                    -- how to form the sign
  media_url text,                       -- image / gif / video / YouTube link demonstrating the sign
  recognizable boolean not null default false, -- can the camera model recognize it (static handshapes)
  order_index integer not null default 0,
  created_at timestamptz not null default now()
);

create index lesson_items_lesson_idx on public.lesson_items (lesson_id, order_index);

-- Optional admin-authored quiz questions (the app also auto-generates questions from lesson items).
create table public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  type text not null check (type in ('multiple_choice', 'sign_it')),
  prompt text not null,
  media_url text,
  options jsonb not null default '[]'::jsonb,  -- array of strings for multiple_choice
  answer text not null,                        -- correct option, or sign_label for sign_it
  order_index integer not null default 0,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Progress, quizzes, streaks
-- ---------------------------------------------------------------------------
create table public.lesson_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  best_score_percent integer not null default 0,
  attempts integer not null default 0,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, lesson_id)
);

create table public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  score integer not null,
  total integer not null,
  passed boolean not null,
  xp_earned integer not null default 0,
  created_at timestamptz not null default now()
);

create index quiz_attempts_user_idx on public.quiz_attempts (user_id, created_at desc);

-- One row per user per (local) day with activity; powers the streak calendar.
create table public.daily_activity (
  user_id uuid not null references auth.users (id) on delete cascade,
  activity_date date not null,
  xp integer not null default 0,
  lessons_completed integer not null default 0,
  primary key (user_id, activity_date)
);

-- ---------------------------------------------------------------------------
-- Admin-managed resources
-- ---------------------------------------------------------------------------
create table public.resource_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  icon text default 'folder',          -- icon name (Ionicons)
  color text default '#58CC02',
  order_index integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.resources (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.resource_categories (id) on delete set null,
  title text not null,
  description text,
  url text not null,
  resource_type text not null default 'link'
    check (resource_type in ('youtube', 'video', 'image', 'article', 'pdf', 'link')),
  thumbnail_url text,
  display_mode text not null default 'embed' check (display_mode in ('embed', 'link')),
  language text check (language in ('asl', 'fsl')),   -- null = applies to all languages
  tags text[] not null default '{}',
  accent_color text,
  is_featured boolean not null default false,
  is_published boolean not null default true,
  order_index integer not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index resources_category_idx on public.resources (category_id, order_index);

-- ---------------------------------------------------------------------------
-- RPC: record a quiz result, update progress, XP and streak atomically.
-- p_local_date lets the client pass its own calendar day (timezone-correct streaks).
-- ---------------------------------------------------------------------------
create or replace function public.record_quiz_attempt(
  p_lesson_id uuid,
  p_score integer,
  p_total integer,
  p_local_date date default current_date
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_lesson public.lessons;
  v_percent integer;
  v_passed boolean;
  v_first_pass boolean;
  v_xp integer;
  v_profile public.profiles;
  v_new_streak integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if p_total <= 0 or p_score < 0 or p_score > p_total then
    raise exception 'Invalid score';
  end if;
  if p_local_date > current_date + 1 or p_local_date < current_date - 1 then
    raise exception 'Invalid local date';
  end if;

  select * into v_lesson from public.lessons where id = p_lesson_id;
  if not found then
    raise exception 'Lesson not found';
  end if;

  v_percent := round(100.0 * p_score / p_total);
  v_passed := v_percent >= v_lesson.pass_percent;

  select not exists (
    select 1 from public.lesson_progress
    where user_id = v_uid and lesson_id = p_lesson_id and status = 'completed'
  ) into v_first_pass;
  v_first_pass := v_first_pass and v_passed;

  -- Full reward on first pass, small practice reward otherwise.
  v_xp := case
    when v_first_pass then v_lesson.xp_reward
    when v_passed then greatest(1, v_lesson.xp_reward / 4)
    else greatest(1, p_score)
  end;

  insert into public.quiz_attempts (user_id, lesson_id, score, total, passed, xp_earned)
  values (v_uid, p_lesson_id, p_score, p_total, v_passed, v_xp);

  insert into public.lesson_progress as lp (user_id, lesson_id, status, best_score_percent, attempts, completed_at)
  values (v_uid, p_lesson_id, case when v_passed then 'completed' else 'in_progress' end,
          v_percent, 1, case when v_passed then now() end)
  on conflict (user_id, lesson_id) do update set
    status = case when lp.status = 'completed' or v_passed then 'completed' else 'in_progress' end,
    best_score_percent = greatest(lp.best_score_percent, v_percent),
    attempts = lp.attempts + 1,
    completed_at = coalesce(lp.completed_at, case when v_passed then now() end),
    updated_at = now();

  insert into public.daily_activity as da (user_id, activity_date, xp, lessons_completed)
  values (v_uid, p_local_date, v_xp, case when v_passed then 1 else 0 end)
  on conflict (user_id, activity_date) do update set
    xp = da.xp + excluded.xp,
    lessons_completed = da.lessons_completed + excluded.lessons_completed;

  select * into v_profile from public.profiles where id = v_uid for update;

  v_new_streak := case
    when v_profile.last_active_date >= p_local_date then greatest(v_profile.current_streak, 1)
    when v_profile.last_active_date = p_local_date - 1 then v_profile.current_streak + 1
    else 1
  end;

  perform set_config('visualingo.internal', 'on', true);
  update public.profiles set
    xp = xp + v_xp,
    current_streak = v_new_streak,
    longest_streak = greatest(longest_streak, v_new_streak),
    last_active_date = greatest(coalesce(last_active_date, p_local_date), p_local_date)
  where id = v_uid
  returning * into v_profile;
  perform set_config('visualingo.internal', 'off', true);

  return v_profile;
end;
$$;

grant execute on function public.record_quiz_attempt(uuid, integer, integer, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.lessons enable row level security;
alter table public.lesson_items enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.lesson_progress enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.daily_activity enable row level security;
alter table public.resource_categories enable row level security;
alter table public.resources enable row level security;

-- Profiles
create policy "profiles: read own or admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy "profiles: update own or admin" on public.profiles
  for update using (id = auth.uid() or public.is_admin());

-- Curriculum: everyone (incl. anonymous) reads published content; admins manage.
create policy "lessons: public read" on public.lessons
  for select using (is_published or public.is_admin());
create policy "lessons: admin write" on public.lessons
  for all using (public.is_admin()) with check (public.is_admin());

create policy "lesson_items: public read" on public.lesson_items
  for select using (true);
create policy "lesson_items: admin write" on public.lesson_items
  for all using (public.is_admin()) with check (public.is_admin());

create policy "quiz_questions: public read" on public.quiz_questions
  for select using (true);
create policy "quiz_questions: admin write" on public.quiz_questions
  for all using (public.is_admin()) with check (public.is_admin());

-- Progress: users read their own rows; writes happen via record_quiz_attempt().
create policy "lesson_progress: read own" on public.lesson_progress
  for select using (user_id = auth.uid() or public.is_admin());
create policy "quiz_attempts: read own" on public.quiz_attempts
  for select using (user_id = auth.uid() or public.is_admin());
create policy "daily_activity: read own" on public.daily_activity
  for select using (user_id = auth.uid() or public.is_admin());

-- Resources
create policy "resource_categories: public read" on public.resource_categories
  for select using (true);
create policy "resource_categories: admin write" on public.resource_categories
  for all using (public.is_admin()) with check (public.is_admin());

create policy "resources: public read" on public.resources
  for select using (is_published or public.is_admin());
create policy "resources: admin write" on public.resources
  for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- Role privileges (required on newer Supabase projects without default grants)
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

grant select on
  public.lessons,
  public.lesson_items,
  public.quiz_questions,
  public.resource_categories,
  public.resources
to anon;

grant select, update on public.profiles to authenticated;

grant select on
  public.lesson_progress,
  public.quiz_attempts,
  public.daily_activity
to authenticated;

grant select, insert, update, delete on
  public.lessons,
  public.lesson_items,
  public.quiz_questions,
  public.resource_categories,
  public.resources
to authenticated;

grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.record_quiz_attempt(uuid, integer, integer, date) to authenticated;
