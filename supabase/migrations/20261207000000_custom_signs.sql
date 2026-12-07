-- VisuaLingo Custom Admin-Trained Signs (landmarks-only, zero video storage)
-- Stores compact MediaPipe landmark feature prototypes + anonymized 21-point
-- hand-skeleton demos trained by admins via webcam or trimmed video clips.
-- All users automatically sync published signs on launch with offline cache fallback.

create table if not exists public.custom_signs (
  id uuid primary key default gen_random_uuid(),
  language text not null check (language in ('asl', 'fsl')),
  slug text not null,
  gloss text not null,
  english text not null,
  category text not null default 'general' check (
    category in ('greetings', 'courtesy', 'responses', 'people', 'needs', 'emotions', 'general', 'alphabet', 'numbers')
  ),
  motion text not null check (motion in ('static', 'dynamic')),
  hands smallint not null default 1 check (hands in (1, 2)),
  instructions text,
  preview_url text,                           -- optional external video/YouTube link (no raw video stored)
  demo jsonb,                                 -- compact anonymized 21-point hand skeleton demo (SignDemoData)
  prototypes jsonb not null default '[]'::jsonb, -- array of landmarks_v1 (63) or seq_v1 (12x67+1) float arrays
  sample_count integer not null default 0 check (sample_count >= 0),
  consistency_score real,                     -- 0..1 multi-take consistency check across admin recordings
  is_published boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (language, slug)
);

create index if not exists custom_signs_lang_pub_idx
  on public.custom_signs (language, is_published, updated_at desc);

-- Row Level Security
alter table public.custom_signs enable row level security;

drop policy if exists "custom_signs: public read" on public.custom_signs;
create policy "custom_signs: public read" on public.custom_signs
  for select using (is_published or public.is_admin());

drop policy if exists "custom_signs: admin write" on public.custom_signs;
create policy "custom_signs: admin write" on public.custom_signs
  for all using (public.is_admin()) with check (public.is_admin());

-- Explicit role privileges (required on newer Supabase projects without default grants)
grant select on public.custom_signs to anon;
grant select, insert, update, delete on public.custom_signs to authenticated;
