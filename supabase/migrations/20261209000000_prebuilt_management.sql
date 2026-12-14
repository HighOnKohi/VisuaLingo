-- Enable full management & toggling of pre-built categories, lesson items, and built-in FSL signs.
-- Idempotent: safe to run on existing databases or after prior migrations.

-- 1. Visibility toggle on resource_categories
alter table public.resource_categories
  add column if not exists is_published boolean not null default true;

drop policy if exists "resource_categories: public read" on public.resource_categories;
create policy "resource_categories: public read" on public.resource_categories
  for select using (is_published or public.is_admin());

-- 2. Visibility toggle on lesson_items
alter table public.lesson_items
  add column if not exists is_published boolean not null default true;

drop policy if exists "lesson_items: public read" on public.lesson_items;
create policy "lesson_items: public read" on public.lesson_items
  for select using (is_published or public.is_admin());

-- 3. Per-sign enable/disable & label/media overrides for pre-built FSL signs
create table if not exists public.built_in_sign_settings (
  language text not null default 'fsl' check (language in ('fsl')),
  sign_id text not null,
  is_enabled boolean not null default true,
  filipino_override text,
  english_override text,
  gloss_override text,
  instructions_override text,
  media_url_override text,
  updated_at timestamptz not null default now(),
  primary key (language, sign_id)
);

create index if not exists built_in_sign_settings_enabled_idx
  on public.built_in_sign_settings (language, is_enabled);

alter table public.built_in_sign_settings enable row level security;

drop policy if exists "built_in_sign_settings: public read" on public.built_in_sign_settings;
create policy "built_in_sign_settings: public read" on public.built_in_sign_settings
  for select using (true);

drop policy if exists "built_in_sign_settings: admin write" on public.built_in_sign_settings;
create policy "built_in_sign_settings: admin write" on public.built_in_sign_settings
  for all using (public.is_admin()) with check (public.is_admin());

grant select on public.built_in_sign_settings to anon;
grant select, insert, update, delete on public.built_in_sign_settings to authenticated;
