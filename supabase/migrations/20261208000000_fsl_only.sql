-- Migrate VisuaLingo to Filipino Sign Language (FSL) only.
-- Idempotent: safe to run on existing databases or after initial migrations.

-- 1. Migrate any existing user profiles from ASL to FSL and update default.
update public.profiles
set preferred_language = 'fsl'
where preferred_language <> 'fsl';

alter table public.profiles
  alter column preferred_language set default 'fsl';

alter table public.profiles
  drop constraint if exists profiles_preferred_language_check;

alter table public.profiles
  add constraint profiles_preferred_language_check
  check (preferred_language in ('fsl'));

-- 2. Remove deprecated ASL lessons (cascades to lesson_items and quiz_questions).
delete from public.lessons
where language <> 'fsl';

alter table public.lessons
  drop constraint if exists lessons_language_check;

alter table public.lessons
  add constraint lessons_language_check
  check (language in ('fsl'));

-- 3. Remove deprecated ASL-only resources and constrain future rows to FSL (or NULL = all).
delete from public.resources
where language is not null and language <> 'fsl';

alter table public.resources
  drop constraint if exists resources_language_check;

alter table public.resources
  add constraint resources_language_check
  check (language is null or language in ('fsl'));

-- 4. Remove deprecated ASL custom signs if custom_signs table exists.
do $$
begin
  if to_regclass('public.custom_signs') is not null then
    delete from public.custom_signs where language <> 'fsl';
    alter table public.custom_signs
      drop constraint if exists custom_signs_language_check;
    alter table public.custom_signs
      add constraint custom_signs_language_check
      check (language in ('fsl'));
  end if;
end $$;
