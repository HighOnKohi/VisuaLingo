# VisuaLingo Database & Supabase Reference

All database definitions live in [`supabase/migrations/20261204000000_init.sql`](../supabase/migrations/20261204000000_init.sql), [`supabase/migrations/20261207000000_custom_signs.sql`](../supabase/migrations/20261207000000_custom_signs.sql), and [`supabase/migrations/20261208000000_fsl_only.sql`](../supabase/migrations/20261208000000_fsl_only.sql), and seed data in [`supabase/seed.sql`](../supabase/seed.sql) (auto-generated from [`src/content/curriculum.ts`](../src/content/curriculum.ts) via `npm run seed:generate`).

---

## Entity Relationship Diagram

```mermaid
erDiagram
  "auth.users" ||--|| profiles : "1:1 (trigger)"
  lessons ||--o{ lesson_items : "has signs"
  lessons ||--o{ quiz_questions : "optional custom questions"
  "auth.users" ||--o{ lesson_progress : "tracks"
  lessons ||--o{ lesson_progress : "for"
  "auth.users" ||--o{ quiz_attempts : "logs"
  lessons ||--o{ quiz_attempts : "for"
  "auth.users" ||--o{ daily_activity : "daily XP"
  resource_categories ||--o{ resources : "categorizes"
```

---

## Tables

### 1. `public.profiles`

One row per user (auto-created on signup by `handle_new_user()` trigger).

| Column | Type | Constraints / Default | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | PK, FK → `auth.users(id)` cascade | Matches Supabase Auth UID |
| `display_name` | `text` | nullable | Defaults to signup metadata or email prefix |
| `avatar_url` | `text` | nullable | Optional profile photo URL |
| `is_admin` | `boolean` | not null, default `false` | Protected by trigger; controls Admin Studio & RLS writes |
| `preferred_language` | `text` | `'fsl'`, default `'fsl'` | Filipino Sign Language (FSL) |
| `daily_goal_xp` | `integer` | `> 0`, default `20` | User-editable in Settings |
| `xp` | `integer` | not null, default `0` | Updated only by `record_quiz_attempt()` |
| `current_streak` | `integer` | not null, default `0` | Updated only by `record_quiz_attempt()` |
| `longest_streak` | `integer` | not null, default `0` | Updated only by `record_quiz_attempt()` |
| `last_active_date` | `date` | nullable | User's last active local calendar day |
| `created_at` / `updated_at` | `timestamptz` | default `now()` | Maintained by trigger |

### 2. `public.lessons`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` | PK |
| `slug` | `text` | Unique per `(language, slug)` |
| `language` | `text` | `'fsl'` |
| `category` | `text` | `'alphabet'`, `'numbers'`, `'words'`, `'phrases'` |
| `title`, `description` | `text` | Displayed on Learn path |
| `order_index` | `integer` | Sort order within unit |
| `xp_reward` | `integer` | Default `10` (full reward on first pass) |
| `pass_percent` | `integer` | `0..100`, default `70` |
| `is_published` | `boolean` | Default `true` |

### 3. `public.lesson_items`

Individual signs taught inside a lesson.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` | PK |
| `lesson_id` | `uuid` | FK → `lessons(id)` cascade |
| `sign_label` | `text` | Recognizer class label (e.g. `'A'`, `'5'`, `'i-love-you'`) |
| `meaning` | `text` | Human-readable label (e.g. `'Letter A'`, `'Salamat / Thank you'`) |
| `instructions` | `text` | Textual handshape instructions |
| `media_url` | `text` | Optional YouTube/video/GIF/image link embedded in the lesson card |
| `recognizable` | `boolean` | `true` for static handshapes supported by single-frame camera recognition |
| `order_index` | `integer` | Display order |

### 4. `public.quiz_questions`

Optional admin-authored quiz questions for a lesson (the client `quiz-engine.ts` also auto-generates questions from `lesson_items`).

- `type`: `'multiple_choice'` or `'sign_it'`
- `options`: `jsonb` array of strings (for `multiple_choice`)
- `answer`: exact option text or `sign_label` (for `sign_it`)

### 5. `public.lesson_progress`

Composite PK `(user_id, lesson_id)`. Tracks `status` (`'in_progress'` / `'completed'`), `best_score_percent`, `attempts`, `completed_at`. Written only via `record_quiz_attempt()`.

### 6. `public.quiz_attempts`

Append-only history of quiz runs (`score`, `total`, `passed`, `xp_earned`, `created_at`). Indexed on `(user_id, created_at desc)`.

### 7. `public.daily_activity`

Composite PK `(user_id, activity_date)`. Aggregates daily `xp` and `lessons_completed` per local calendar date to power the 7-day strip and 12-week heatmap.

### 8. `public.resource_categories`

Admin-managed categories for the Resources tab: `name`, `slug` (unique), `description`, `icon` (Ionicons name), `color` (hex), `order_index`.

### 9. `public.resources`

Admin-uploaded embeddable links:

| Column | Type | Notes |
| --- | --- | --- |
| `category_id` | `uuid` | FK → `resource_categories(id)` `on delete set null` |
| `title`, `description`, `url` | `text` | Core metadata |
| `resource_type` | `text` | `'youtube'`, `'video'`, `'image'`, `'article'`, `'pdf'`, `'link'` |
| `thumbnail_url` | `text` | Optional custom or auto-detected YouTube thumbnail |
| `display_mode` | `text` | `'embed'` (in-app iframe/WebView/player) or `'link'` (external browser) |
| `language` | `text` | `'fsl'` or `null` (shown for all learners) |
| `tags` | `text[]` | Freeform search tags |
| `accent_color` | `text` | Custom hex border/badge accent |
| `is_featured` | `boolean` | Pins resource to the Featured section |
| `is_published` | `boolean` | Draft vs visible to learners |
| `order_index` | `integer` | Sort order |

### 10. `public.custom_signs` (Migration `20261207000000_custom_signs.sql`)

Admin-trained custom signs synced live to all clients (**landmarks-only — zero raw video stored**):

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` | PK |
| `language` | `text` | `'fsl'` |
| `slug` | `text` | Unique per `(language, slug)` (e.g. `'coffee'`, `'good-evening'`) |
| `gloss`, `english` | `text` | Display gloss & English translation |
| `category` | `text` | `'greetings'`, `'courtesy'`, `'responses'`, `'people'`, `'needs'`, `'emotions'`, `'general'`, `'alphabet'`, `'numbers'` |
| `motion` | `text` | `'static'` or `'dynamic'` |
| `hands` | `smallint` | `1` or `2` |
| `instructions` | `text` | Learner instructions shown in Sign Guide & EN → Sign |
| `preview_url` | `text` | Optional external tutorial video URL (e.g. YouTube/MP4 link; never uploaded as a file) |
| `demo` | `jsonb` | Single anonymized 21-point medoid skeleton demo (`SignDemoData`, ~4 KB) for `SignDemoPlayer` |
| `prototypes` | `jsonb` | Array of compact feature vectors: 63-float `landmarks_v1` (static) or 805-float `seq_v1` at 12 frames (dynamic) |
| `sample_count` | `integer` | Number of captured takes |
| `consistency_score` | `real` | Multi-take pairwise consistency score (`0..1`) computed during admin capture |
| `is_published` | `boolean` | Draft vs live rollout to all users |
| `created_by` | `uuid` | Nullable FK → `auth.users(id)` `on delete set null` |

---

## Triggers & Helper Functions

- **`public.is_admin()`** (`SECURITY DEFINER`, `STABLE`): Returns `profiles.is_admin` for `auth.uid()`. Using `SECURITY DEFINER` prevents recursive RLS lookups on `profiles`.
- **`public.handle_new_user()`** (`AFTER INSERT ON auth.users`): Automatically inserts a matching `public.profiles` row on registration.
- **`public.protect_profile_columns()`** (`BEFORE UPDATE ON public.profiles`): Prevents authenticated non-admin users from editing `is_admin`, `xp`, `current_streak`, `longest_streak`, or `last_active_date` via the client API. Allows updates when `visualingo.internal = 'on'` (set inside `record_quiz_attempt()`), when `public.is_admin()` is true, or when executed from a privileged SQL Editor / `service_role` session (`auth.uid() is null` or `auth.role() = 'service_role'`).

---

## Atomic Quiz RPC: `public.record_quiz_attempt`

```sql
select * from public.record_quiz_attempt(
  p_lesson_id := '<lesson-uuid>',
  p_score := 5,
  p_total := 6,
  p_local_date := '2026-12-03'
);
```

- **Auth & validation**: Requires `auth.uid() is not null`, `0 <= p_score <= p_total`, `p_total > 0`, and `p_local_date` within ±1 day of Postgres `current_date` (allows client local timezones while preventing backdating/cheating).
- **XP rules**:
  - First passing completion: full `lessons.xp_reward`
  - Subsequent passing practice: `greatest(1, xp_reward / 4)`
  - Failed attempt: `greatest(1, p_score)` encouragement XP
- **Streak rules**:
  - `last_active_date >= p_local_date` → keep `greatest(current_streak, 1)` (preserves streak across same-day replays and westward timezone travel)
  - `last_active_date = p_local_date - 1` → `current_streak + 1`
  - Otherwise → reset to `1`
- Returns the updated `public.profiles` row.

---

## Row Level Security (RLS) Matrix

All 10 tables have RLS enabled.

| Table | `SELECT` | `INSERT / UPDATE / DELETE` |
| --- | --- | --- |
| `profiles` | Own row or admin | Own row (non-privileged columns only) or admin |
| `lessons` | Published rows (public) or all (admin) | Admin only |
| `lesson_items` | Public | Admin only |
| `quiz_questions` | Public | Admin only |
| `lesson_progress` | Own rows or admin | Server-only via `record_quiz_attempt()` |
| `quiz_attempts` | Own rows or admin | Server-only via `record_quiz_attempt()` |
| `daily_activity` | Own rows or admin | Server-only via `record_quiz_attempt()` |
| `resource_categories` | Public | Admin only |
| `resources` | Published rows (public) or all (admin) | Admin only |
| `custom_signs` | Published rows (public) or all (admin) | Admin only |

---

## Promoting an Admin User

Run in the Supabase SQL Editor after signing up in the app:

```sql
update public.profiles
set is_admin = true
where id = (select id from auth.users where email = 'you@example.com');
```
