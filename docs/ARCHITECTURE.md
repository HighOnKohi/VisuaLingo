# VisuaLingo Architecture

VisuaLingo is a cross-platform sign language learning app built on a single **Expo (React Native + Web)** codebase, a **Supabase** backend, and **on-device / in-browser** hand gesture recognition trained offline in **Python**.

---

## System Overview

```mermaid
flowchart TB
  subgraph Client["VisuaLingo App (iOS · Android · Vercel Web SPA)"]
    UI["Expo Router UI (Learn, Camera, Resources, Progress, Profile, Admin)"]
    CTX["AppContext (Auth, FSL State, Lessons, Progress, Resources)"]
    API["Data Layer (src/lib/api.ts)"]
    LOCAL["Guest Store (AsyncStorage)"]
    DOM["HandScannerDom ('use dom')"]
    MP["MediaPipe HandLandmarker (WASM/WebGL)"]
    MLP["On-Device Classifier (landmarksV1 + MLP / Starter Heuristic)"]
    EMBED["ResourceEmbed (iframe on Web · WebView on Native · expo-image)"]
  end

  subgraph Backend["Supabase"]
    AUTH["Supabase Auth"]
    DB["PostgreSQL + RLS"]
    RPC["record_quiz_attempt() RPC"]
  end

  subgraph OfflineML["Offline Python Pipeline (ml/)"]
    COLLECT["collect.py / extract_from_images.py"]
    TRAIN["train.py (scikit-learn MLPClassifier)"]
    JSON["assets/models/fsl.json & fsl-seq.json"]
  end

  UI --> CTX --> API
  API -- "Supabase configured" --> DB
  API -- "Quiz submit (signed in)" --> RPC --> DB
  API -- "Guest / offline" --> LOCAL
  CTX --> AUTH

  UI --> DOM --> MP --> MLP
  JSON -. "bundled at build time" .-> MLP
  COLLECT --> TRAIN --> JSON

  UI --> EMBED
```

---

## Navigation & Routing (`src/app/`)

VisuaLingo uses **Expo Router** with typed routes (`experiments.typedRoutes: true`). The root navigator in `src/app/_layout.tsx` wraps the app in `SafeAreaProvider → AppProvider → ThemeProvider → Stack`:

| Route | File | Purpose |
| --- | --- | --- |
| `/(tabs)` | `src/app/(tabs)/index.tsx` | **Learn**: Duolingo-style units (`Alphabet`, `Numbers`, `Words`, `Phrases`), daily XP progress, category filters, winding lesson nodes |
| `/(tabs)/practice` | `src/app/(tabs)/practice.tsx` | **Camera**: Live hand gesture playground (free detection + target hold-to-confirm practice) |
| `/(tabs)/resources` | `src/app/(tabs)/resources.tsx` | **Resources**: Searchable, category-filtered library of admin-curated links/embeds |
| `/(tabs)/progress` | `src/app/(tabs)/progress.tsx` | **Progress**: Current & longest streak, 7-day strip, 12-week heatmap, unit mastery bars, recent quiz scores |
| `/(tabs)/settings` | `src/app/(tabs)/settings.tsx` | **Profile**: FSL status, daily XP goal, camera quizzes toggle, Supabase Auth, Admin Studio link |
| `/lesson/[id]` | `src/app/lesson/[id].tsx` | Interactive sign card walkthrough with embedded demo media and optional live camera practice |
| `/quiz/[id]` | `src/app/quiz/[id].tsx` | Post-lesson quiz mixing multiple choice and live camera *"Sign it!"* challenges + score/XP/streak summary |
| `/resource/[id]` | `src/app/resource/[id].tsx` | Full embedded viewer for a single resource with metadata and external-browser fallback |
| `/auth` | `src/app/auth.tsx` | Modal email/password Sign In & Sign Up screen |
| `/admin` | `src/app/admin/index.tsx` | **Admin Studio**: Resources CRUD + live embed preview, Categories CRUD, and Lesson Media editor |

> **SDK 58 note**: Tab navigation uses `import { Tabs } from 'expo-router/js-tabs'` so the bottom bar renders consistently across iOS, Android, and Web without relying on deprecated imports.

---

## Dual-Mode Data Architecture (Supabase + Offline Guest Fallback)

`src/lib/supabase.ts` checks `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`:

- **Cloud mode** (env vars set):
  - Lessons, resources, and categories load from PostgreSQL via `src/lib/api.ts`.
  - Signed-in users sync `preferred_language` (`'fsl'`) and `daily_goal_xp` to `public.profiles`.
  - Completing a quiz calls the atomic Postgres RPC `public.record_quiz_attempt(p_lesson_id, p_score, p_total, p_local_date)`, which records the attempt, updates `lesson_progress` and `daily_activity`, awards XP, and calculates the streak inside one transaction.
- **Guest / Offline mode** (env vars unset OR signed out):
  - If Supabase is unconfigured, lessons and starter resources come directly from `src/content/curriculum.ts` (the exact same source used to generate `supabase/seed.sql`).
  - Progress, attempts, daily activity, XP, and streaks persist in `AsyncStorage` (`src/lib/local-store.ts`), mirroring the exact XP and streak formulas of `record_quiz_attempt()`.

```mermaid
sequenceDiagram
  participant User
  participant QuizScreen as quiz/[id].tsx
  participant AppCtx as AppContext
  participant API as src/lib/api.ts
  participant Store as Supabase RPC / LocalStore

  User->>QuizScreen: Finish quiz (score, total)
  QuizScreen->>AppCtx: completeQuiz(lesson, score, total)
  AppCtx->>API: recordQuiz(userId, lesson, score, total, goal)
  API->>Store: record_quiz_attempt(lesson, score, total, localDate)
  Store-->>API: updated Stats + xpEarned + streakExtended
  API-->>AppCtx: QuizResult
  AppCtx->>API: fetchProgress(userId, goal)
  AppCtx-->>QuizScreen: Update global XP/streak + show completion screen
```

---

## On-Device Hand Gesture Recognition (`src/recognition/`)

Instead of streaming camera frames to a Python server, all inference happens locally on the user's device:

1. **`HandScanner.tsx`** — On iOS/Android, requests OS camera permission via `expo-camera` (`useCameraPermissions()`) before mounting the scanner. On Web, browser `getUserMedia` handles permissions directly.
2. **`HandScannerDom.tsx` (`'use dom'`)** — An Expo DOM component (renders directly in the DOM on Web, and inside `@expo/dom-webview` on iOS/Android):
   - Opens `navigator.mediaDevices.getUserMedia({ video: { facingMode } })`.
   - Lazily loads `@mediapipe/tasks-vision` ESM (`vision_bundle.mjs`) via native browser `import()` (avoiding Metro's static-import restriction on MediaPipe's internal dynamic loader).
   - Runs `HandLandmarker.detectForVideo(video, now)` on the **unmirrored** video element (CSS `scaleX(-1)` mirrors only the visual `<video>` and `<canvas>` when using the front camera).
   - Draws the 21 hand landmarks & skeleton connections onto the overlay `<canvas>`.
   - Calls `landmarksV1(hand, handedness)` → `recognizer.predict(features, allowedLabels)` → `PredictionSmoother` (6-frame majority vote).
   - When `targetLabel` is set (in Lessons, Quizzes, or Camera Practice target mode), tracks a continuous 750 ms hold bar and fires `onMatch(label)` once confirmed.
3. **`models.ts` + `recognizer.ts`**:
   - Statically imports `assets/models/fsl.json` (24-letter static alphabet MLP) and `assets/models/fsl-seq.json` (19-sign FSL dynamic GRU) so Metro bundles them directly into the app (no large JSON serialized across the native WebView bridge).
   - If a model file contains trained layers (`format === 'visualingo-mlp-v1'` and non-empty `labels`/`layers`), runs `mlpForward()`, while preserving built-in starter shapes (`1`–`9`, `i-love-you`).
   - Otherwise automatically falls back to the built-in **starter heuristic classifier** (16+ common static handshapes such as `A`, `B`, `D`, `F`, `I`, `L`, `S`, `U`, `V`, `W`, `Y`, `1`–`9`, `i-love-you`).

---

## Universal Resource Embedding (`src/components/ResourceEmbed.tsx` + `src/lib/embeds.ts`)

Admin-uploaded links are normalized and rendered directly inside the app:

- **URL validation**: `isSafeHttpUrl()` rejects non-`http(s):` schemes (`javascript:`, `data:`, etc.).
- **Smart detection**: `detectResourceType()` auto-identifies YouTube (including Shorts/youtu.be + auto `hqdefault.jpg` thumbnail), Vimeo, Google Drive (`/view` → `/preview`), direct images, direct videos, and PDFs.
- **Cross-platform rendering**:
  - Images → `expo-image`
  - Direct videos → `<video controls>` on Web, lightweight HTML5 `<video>` inside `react-native-webview` on Native
  - YouTube / Vimeo / Drive / PDFs / Articles → `<iframe>` on Web, `WebView` on Native
  - Every embedded view includes an **"Open externally"** button (`expo-web-browser` / `Linking`) as a clean fallback if a third-party site sends `X-Frame-Options: DENY`.

---

## Filipino Sign Language (FSL) Scope

- VisuaLingo is focused exclusively on **Filipino Sign Language (FSL)**.
- All lessons (`src/content/curriculum.ts`), vocabulary & phrase grammar (`src/content/vocabulary.ts`), hand-skeleton demos (`assets/demos/sign-demos.json`), static alphabet recognition (`assets/models/fsl.json`), dynamic sign recognition (`assets/models/fsl-seq.json`), and Admin-trained custom signs target `'fsl'`.
