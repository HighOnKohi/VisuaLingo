# AGENTS.md — VisuaLingo Project Context

VisuaLingo is a Duolingo-style sign language learning application supporting **American Sign Language (ASL)** and **Filipino Sign Language (FSL)** (user-selectable in Profile/Settings). It runs as a universal **Expo / React Native** mobile app (iOS & Android) plus a **Web SPA deployed to Vercel**, backed by **Supabase** (with an automatic offline guest-mode fallback), and an offline **Python + MediaPipe** ML training pipeline whose models run **on-device / in-browser**.

Prioritize mobile-first patterns, performance, and cross-platform compatibility (iOS, Android, Web).

---

## Expo Has Changed — Do Not Trust Your Training Data

Expo ships breaking changes every SDK release. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json` (currently **SDK 58**).
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v58.0.0/`
3. For anything else, fetch `https://docs.expo.dev/llms.txt` — an index of all Expo docs with corrections to common LLM misconceptions. Never guess APIs from memory.

### SDK 58 Specifics Already Used in This Repo

- Use `import { Tabs } from 'expo-router/js-tabs'` (the bare `Tabs` export from `expo-router` is deprecated in SDK 58).
- Expo DOM components (`'use dom'`) use `@expo/dom-webview` by default in SDK 56+.
- `web.output` is set to `"single"` in `app.json` so `npx expo export -p web` produces a clean SPA in `dist/` compatible with `vercel.json` rewrites.
- React Compiler (`experiments.reactCompiler: true`) is enabled: never read/write `.current` on refs during render and avoid synchronous `setState()` inside `useEffect` bodies.

---

## Repository Map

```text
src/
  app/
    _layout.tsx              # Root Stack wrapped in SafeAreaProvider + AppProvider + ThemeProvider
    (tabs)/
      _layout.tsx            # 5-tab bar (Learn, Camera, Resources, Progress, Profile)
      index.tsx              # Learn path: Alphabet, Numbers, Words, Phrases units + daily XP card
      practice.tsx           # Live camera hand-sign playground (free mode + target hold-to-confirm)
      resources.tsx          # Searchable, categorized library of admin-uploaded links/embeds
      progress.tsx           # Streaks, 7-day bar, 12-week heatmap, unit mastery, quiz history
      settings.tsx           # ASL/FSL switcher, daily XP goal, camera toggle, Auth, Admin entry
    lesson/[id].tsx          # Interactive sign walkthrough + embedded media + optional camera practice
    quiz/[id].tsx            # Post-lesson quiz (multiple choice + camera "Sign it!" + MC fallback)
    resource/[id].tsx        # Full in-app embedded resource viewer
    admin/index.tsx          # Admin Studio (Resources CRUD + preview, Categories CRUD, Lesson Media)
    auth.tsx                 # Supabase email/password sign-in & sign-up modal
  components/
    ui.tsx                   # Duolingo-style UI primitives (ChunkyButton, Card, ProgressBar, Chip, TopStatsBar)
    ResourceEmbed.tsx        # Universal embedder (YouTube, Vimeo, Drive, video, image, PDF, iframe/WebView)
  content/
    curriculum.ts            # Single source of truth for ASL & FSL lessons + default resource categories
  context/
    AppContext.tsx           # Global state: auth session, profile, language, lessons, progress, resources
  lib/
    supabase.ts              # Supabase client (null when env vars unset -> triggers offline guest mode)
    api.ts                   # Data access layer (Supabase queries/RPCs/admin mutations + offline fallback)
    local-store.ts           # AsyncStorage persistence for guest mode & local preferences
    dates.ts                 # Timezone-safe YYYY-MM-DD local calendar & streak math
    embeds.ts                # URL validation, type auto-detection, YouTube/Vimeo/Drive embed resolution
    quiz-engine.ts           # Quiz generator mixing admin questions, MC, and camera challenges
    types.ts                 # Shared domain TypeScript interfaces mirroring Supabase tables
  recognition/
    recognizer.ts            # landmarksV1(), mlpForward(), starter heuristic classifier, PredictionSmoother
    models.ts                # Static import & cache for assets/models/{asl,fsl}.json
    HandScannerDom.tsx       # 'use dom' camera + MediaPipe HandLandmarker + skeleton overlay + hold bar
    HandScanner.tsx          # Native camera permission gate wrapping HandScannerDom
assets/models/
  asl.json, fsl.json         # Installed visualingo-mlp-v1 JSON models (placeholders until trained)
ml/
  visualingo_ml/             # Python package: features, landmarker, dataset, training, model_io
  collect.py                 # Webcam landmark collector (mirrored preview, unmirrored features)
  extract_from_images.py     # Image-folder dataset -> landmarks CSV extractor
  train.py                   # Trains sklearn MLPClassifier, exports visualingo-mlp-v1 JSON (+ --install)
  predict_check.py           # Pure-numpy parity checker against CSV
  tests/                     # Pytest suite (features + synthetic end-to-end pipeline)
scripts/
  generate-seed.ts           # Generates supabase/seed.sql from src/content/curriculum.ts
  test-core.ts               # Node tests: streaks, embeds, and Python<->TS feature/MLP parity
supabase/
  migrations/20261204000000_init.sql  # Full schema, triggers, RLS, atomic record_quiz_attempt() RPC
  seed.sql                   # Auto-generated idempotent seed SQL (do not edit by hand)
docs/
  ARCHITECTURE.md            # System architecture, diagrams, data flows
  DATABASE.md                # Schema, RLS policy matrix, triggers, RPC contract
  ML_PIPELINE.md             # Feature/model contracts, data collection, training workflow
  DEPLOYMENT.md              # Supabase, Vercel web, EAS mobile builds
  ADMIN_GUIDE.md             # Instructor guide to Admin Studio
```

---

## Critical Invariants (Do Not Break)

1. **Python ↔ TypeScript ML Parity (`landmarks_v1` & `visualingo-mlp-v1`)**:
   - `ml/visualingo_ml/features.py` (`landmarks_v1`) and `src/recognition/recognizer.ts` (`landmarksV1`) MUST produce identical 63-float vectors from unmirrored 21-landmark MediaPipe outputs + raw handedness (`'Left'`/`'Right'`).
   - Mirror the camera preview visually with CSS/OpenCV only; ALWAYS run landmark detection on the **unmirrored** frame.
   - `ml/visualingo_ml/model_io.py` and `src/recognition/recognizer.ts` (`mlpForward`) must stay in sync. Verify with `npm run test:core` (which executes Python and compares outputs directly).
2. **Metro & MediaPipe Bundling**:
   - Do NOT statically value-import `@mediapipe/tasks-vision` in code bundled by Metro (`vision_bundle.*` contains `import(t.toString())` which Metro rejects). Keep it as `import type` and load the ESM bundle lazily in `HandScannerDom.tsx` via native browser dynamic `import()`.
3. **Curriculum Single Source of Truth**:
   - Edit `src/content/curriculum.ts`, then run `npm run seed:generate` to regenerate `supabase/seed.sql`. Never hand-edit `supabase/seed.sql`.
4. **Offline Guest Mode Must Keep Working**:
   - When `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` are unset, `supabase` is `null` and the entire Learn / Camera / Resources / Progress / Quiz loop must work using bundled curriculum and `local-store.ts`.
5. **Security & RLS**:
   - Client code never writes `xp`, `current_streak`, `longest_streak`, `last_active_date`, or `is_admin` directly; progress writes go exclusively through the `SECURITY DEFINER` RPC `public.record_quiz_attempt(...)` and are guarded by the `protect_profile_columns` trigger.
   - All admin mutations rely on Supabase RLS (`public.is_admin()`). Client checks (`isAdmin`) are UX only.
6. **CNG Rule**:
   - `ios/` and `android/` are gitignored and generated via Continuous Native Generation. Never create or edit them by hand — configure native behavior in `app.json` and Expo config plugins.

---

## Commands & Verification

Always run verification before declaring any task done:

```bash
npx expo install <package>                   # Install SDK-compatible Expo/RN packages
npm run typecheck                            # npx tsc --noEmit
npm run lint                                 # npx expo lint
npm run test:core                            # TS unit tests + Python<->TS ML parity
ml/.venv/bin/python -m pytest ml/tests -q    # Python ML pipeline tests
npm run build:web                            # Verify Vercel production web bundle (dist/)
npx expo-doctor                              # Diagnose Expo config & dependency health
npm run seed:generate                        # Regenerate supabase/seed.sql from curriculum.ts
```

For deeper details, see [README.md](README.md) and the guides in [`docs/`](docs/ARCHITECTURE.md).
