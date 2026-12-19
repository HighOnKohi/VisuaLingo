# VisuaLingo — Complete System Documentation

> **Filipino Sign Language (FSL) Learning, On-Device Real-Time Recognition & Instructor Studio Platform**  
> System Summary · Framework & Visual Design · Architecture · Multi-Role Capabilities · Complete Code Reference · ML & Build Pipeline

| Metadata | Value |
| --- | --- |
| **Application Name** | VisuaLingo (`com.visualingo.app` · URL scheme `visualingo://`) |
| **Version** | `1.0.0` (Android `versionCode: 5`, `minSdkVersion: 28`) |
| **Platforms** | Universal Expo / React Native (Android APK, iOS-ready CNG, Web SPA on Vercel) |
| **Sign Language Scope** | **Filipino Sign Language (FSL)** only |
| **Visual Identity** | **Deep Teal & Warm Slate** (`#0F766E` / `#2DD4BF` teal, `#D97706` amber, `#4F46E5` indigo) |
| **AI / ML Execution** | 100% On-Device / In-Browser (MediaPipe Hand Landmarker + MLP / GRU / DTW) |
| **Backend & Offline Mode** | Supabase (PostgreSQL, Auth, RLS, RPCs) with full offline guest-mode fallback |
| **Documentation Format** | Reviewable Markdown (`.md`) — structured for PDF export |
| **Last Updated** | 2026-12-19 |

---

## 1. Executive Summary

### What VisuaLingo Is

**VisuaLingo** is a modern, cross-platform **Filipino Sign Language (FSL)** learning application engineered as a single TypeScript codebase running natively on **Android** (signed release APK via Expo Continuous Native Generation + CameraX + MediaPipe Tasks Vision) and **Web** (single-bundle SPA via Expo Router + Vercel), backed by **Supabase** PostgreSQL with automatic **offline guest mode**, and powered by an offline **Python + MediaPipe + NumPy/PyTorch** training pipeline whose compact JSON neural models execute **100% on-device / in-browser**.

Unlike flashcard-only sign apps or cloud-video APIs that add latency and expose user camera feeds to external servers, VisuaLingo performs real-time 21-point hand landmark detection, static handshape classification, dynamic temporal sequence segmentation, and mode-isolated FSL-to-Filipino/English translation directly on the learner's device — zero video leaves the user's phone or browser.

### Core Problem Solved

Learners of Filipino Sign Language face three persistent barriers:
1. **No instant feedback:** Static charts and videos cannot tell a learner whether their handshape or movement trajectory is correct.
2. **Brittle static/dynamic confusion:** Naive real-time classifiers emit random single letters (`A`, `S`, `B`) while a signer performs a movement-based word or phrase (`KUMUSTA`, `SALAMAT`, `OO`).
3. **Closed, rigid vocabularies:** Adding new regional or classroom signs typically requires retraining a server model and redeploying the entire mobile app.

VisuaLingo solves all three across **four role-scoped experiences**:

| Role / Experience | Target Users | Core Responsibilities & Access |
| --- | --- | --- |
| **Guest / Offline Learner** | First-time learners, offline users, classrooms without internet | Browse bundled FSL lessons (Alphabet, Numbers, Words, Phrases), inspect animated **illustrated hand-overlay previews**, practice with the **on-device camera recognizer** (`Mixed / Static / Dynamic`), use Lookup (`FIL/EN → FSL`), take quizzes, view local resources, and store XP/streaks/history locally in `AsyncStorage`. |
| **Signed-In Learner** | Registered FSL students & self-learners | Everything above plus **cloud progress syncing** across Android and Web via Supabase RPCs, display-name editing (initials avatar), **password change** (with strength meter & reauthentication OTP support), **email change**, active **device session management**, self-service cloud progress reset, and permanent **account deletion**. |
| **Staff / Instructor Admin** | Educators, curriculum editors, sign trainers | Access **Admin Studio** (`/admin`) scoped strictly by **5 granular per-account permissions** (`manage_resources`, `manage_categories`, `manage_lessons`, `manage_builtin_signs`, `manage_custom_signs`): CRUD & bulk-toggle resources, categories, lessons/media, pre-built FSL signs, and **record/train/publish custom AI signs** using anonymized landmarks only (zero raw video stored). |
| **App Manager Control Plane** | Platform operator (`is_app_manager`, DB-only) | Full unrestricted Admin Studio access plus the hidden **Accounts** tab (`list_managed_accounts()` & `update_account_permissions()`) to grant/revoke admin status and customize per-account permissions. `is_app_manager` can **only** be assigned or deleted directly in the database and is excluded from all in-app account lists and self-deletion RPCs. |

### Key Architectural Differentiators

- **On-Device Dual-Platform Inference:** Native Android uses CameraX + MediaPipe C++ `LIVE_STREAM` with `Delegate.GPU` shader disk caching and automatic CPU fallback; Web uses an **adaptive classic Web Worker tracker** (`WebGL2 GPU` with background auto-promotion to a parallel `WASM XNNPACK ×2..3` pool when ANGLE D3D11 stalls 2-hand frames).
- **Exact Python ↔ TypeScript ML Parity:** Both `landmarks_v1` (63-float static vector) and `seq_v1` / `sequence_v1_timed` (12/16 × 67 + 1 dynamic sequence vector) plus MLP (`visualingo-mlp-v1`) and GRU (`visualingo-gru-v1`) forward passes are verified against Python directly on every `npm run test:core` run.
- **Illustrated Preview vs. Skeletal Capture Separation:** Learner demonstrations (`SignDemoPlayer`) render a crisp, solid, **anatomical illustrated hand overlay** (warm primary hand vs. cool slate support hand, wrist cuffs, tapered fingers, nail highlights, and directional motion paths), while live camera capture and recognition overlays intentionally remain ultra-fast **skeletal 21-point overlays** so frame rates stay high and hand landmarks stay uncluttered.
- **Zero-Video Custom Sign Rollouts:** Admin-trained signs save only compact anonymized `landmarks_v1` / `seq_v1` feature prototypes and a ~4 KB medoid hand demo — matched on-device in `< 0.5 ms` via cosine/RMS or Sakoe-Chiba banded DTW without ever uploading or storing webcam video.

---

## 2. Framework, Technology Stack & Visual Design System

### 2.1 Verified Dependency & Runtime Stack

Every version below is read directly from `package.json`, `app.json`, and `modules/visualingo-hand-tracker/android/build.gradle`:

| Layer | Technology / Package | Version | Purpose |
| --- | --- | --- | --- |
| **App Framework** | Expo SDK / React Native | `~58.1.1` / `0.88.1` | Universal cross-platform runtime (Android release APK via CNG & Web single-bundle SPA) |
| **UI Runtime & Compiler** | React (`experiments.reactCompiler: true`) | `19.3.0` | Automatic fine-grained memoization via React 19 Compiler (zero `.current` during render) |
| **Routing** | Expo Router (`typedRoutes: true`) | `~58.0.34` | File-based navigation (`expo-router/js-tabs` 5-tab bar + modal/stack screens + SPA rewrites) |
| **Native Android Vision** | `modules/visualingo-hand-tracker` + CameraX + MediaPipe | CameraX `1.6.0` / `tasks-vision:1.3.0` | Custom Expo Kotlin module: `LIVE_STREAM` GPU/CPU tracking, `DoubleArray` JSI events, `HandOverlayView` |
| **Web Vision Engine** | `@mediapipe/tasks-vision` (dynamic ESM import) | `^1.3.0` | Classic Web Worker `HandLandmarker` (`WebGL2 GPU` + adaptive `WASM XNNPACK ×2..3` pool) |
| **Camera & DOM Bridge** | `expo-camera` / `react-native-webview` | `~58.0.14` / `14.0.1` | Permission gating, camera fallback, and `'use dom'` bridge compatibility |
| **Motion & Gestures** | `react-native-reanimated` / `gesture-handler` / `worklets` | `4.7.1` / `~3.3.0` / `0.13.0` | Smooth UI-thread interactions and native gesture handling |
| **Media & Assets** | `expo-image`, `expo-linear-gradient`, `expo-symbols`, `@expo/vector-icons` | `~58.0.19` / `~58.0.4` / `^15.0.2` | Safe cached image thumbnails/embeds, Ionicons vector glyphs, gradients |
| **Auth, DB & Sync** | `@supabase/supabase-js` | `^2.120.0` | Email/password auth, `token_hash` verification, reauthentication OTP, PostgreSQL RPCs, RLS |
| **Local Persistence** | `@react-native-async-storage/async-storage` | `2.2.0` | Guest mode XP/streak/history, theme/camera/perf prefs, offline custom & built-in sign caches |
| **Platform Utilities** | `expo-haptics`, `expo-linking`, `expo-web-browser`, `expo-device`, `expo-constants` | SDK 58 | Tactile match feedback, `visualingo://` deep links, external resource links, device metadata |
| **Safe Area & Screens** | `react-native-safe-area-context` / `react-native-screens` | `~5.11.1` / `~4.30.1` | Edge-to-edge notch/navigation inset handling across Android, iOS, and Web |
| **Bundled AI Models** | `fsl.json` (`visualingo-mlp-v1`) & `fsl-seq.json` (`visualingo-gru-v1`) | `146,892 B` / `250,010 B` | On-device static alphabet MLP (24 labels, 3 layers) + dynamic GRU (20 labels, 12 frames, `H=64`) |
| **Bundled Sign Demos** | `assets/demos/sign-demos.json` | v2 (`105,065 B`) | 57 normalized 21-point FSL static & dynamic demonstration landmark sequences |
| **Language & Lint** | TypeScript / ESLint (`eslint-config-expo`) | `~6.0.3` / `~9.0.0` / `~58.0.4` | Strict type checking & React 19 Compiler lint enforcement |
| **Android Build Config** | `minSdkVersion: 28`, `cmakeVersion: 3.31.6`, JDK `17–21` | `versionCode: 5` | Hardware-accelerated WebGL/OpenCL native config via Expo plugins (`plugins/`) |
| **Web Hosting** | Vercel SPA (`web.output: "single"` in `app.json`) | `dist/` export | Clean client-side SPA routing for `/practice`, `/account`, `/admin`, `/auth-callback`, `/reset-password` |
| **Offline ML Pipeline** | Python (`ml/.venv`) + MediaPipe + NumPy + scikit-learn + PyTorch + pytest | Offline CLI | Data collection, image/sequence extraction, dataset quality auditing, MLP/GRU training & JSON export |

### 2.2 Visual Design System & UX Principles

VisuaLingo replaces gamified cartoon tropes (winding circular paths, 3D bottom-bordered buttons, neon green chrome) with a calm, legible **Deep Teal & Warm Slate** academic identity defined in `src/constants/theme.ts`:

| Semantic Token | Light Mode (`Colors.light`) | Dark Mode (`Colors.dark`) | Primary Usage |
| --- | --- | --- | --- |
| **Primary / Tint** | `#0F766E` (Deep Teal) | `#2DD4BF` (Teal Mint) | Primary CTAs, active tabs, mastery bars, verified highlights |
| **Secondary / Info** | `#0369A1` (Steel Cyan) | `#38BDF8` (Sky Cyan) | Links, informational badges, edit actions, Numbers unit |
| **Indigo / Role Accent** | `#4338CA` | `#A5B4FC` | Words unit, Admin/App Manager role badges, custom AI tags |
| **Warning / Phrases** | `#B45309` | `#FBBF24` | Streaks, Phrases unit, unsaved/hidden status, motion trail end marker |
| **Danger** | `#B91C1C` | `#F87171` | Destructive actions, errors, Account Deletion danger zone |
| **Background** | `#F6F7F5` (Warm Neutral) | `#0E1318` (Warm Slate) | Screen canvas background |
| **Card Surface** | `#FFFFFF` | `#151C23` | Primary content containers & cards |
| **Elevated Surface** | `#F0F3F1` | `#1B242E` | Editor sheets, stat strips, secondary panels |
| **Border / Muted** | `#E2E7E5` / `#ECF0EE` | `#24303B` / `#1C2630` | Hairline 1px borders, segmented tracks, search inputs |
| **Primary / Secondary Ink** | `#111827` / `#52606D` | `#F3F6F8` / `#94A3B8` | High-contrast body copy & secondary metadata (`tabular-nums` on metrics) |

Key UX & Craft Standards enforced across the app:
1. **Illustrated Hand-Overlay Previews (Preview-Only):** `SignDemoPlayer` renders an anatomical hand silhouette with `PRIMARY_HAND_PALETTE` (warm cream-sand `#F4D7C0 → #E0B596` with Deep Teal cuff `#0F766E`/`#2DD4BF`) and `SECONDARY_HAND_PALETTE` (cool slate-porcelain `#D3DCE6 → #A6B6C7` with slate cuff `#334155`/`#94A3B8`). Live capture/recognition overlays stay strictly skeletal for clarity and performance.
2. **Operate-Mode Admin Studio Workspace:** Adapts responsively at `920px` — Desktop (`>= 920px`) renders a fixed `236px` left navigation rail and 2-column Master-Detail Lessons split; Mobile/Tablet (`< 920px`) renders a single-row scrollable horizontal pill strip and 2-tier non-crowded list rows.
3. **Mobile Flexbox Overflow Hygiene:** Every flexible row container applies `minWidth: 0`, `flexShrink: 1`, `maxWidth: '100%'`, and `flexWrap: 'wrap'` (with `flexBasis` on multi-button footers), verified in headless Chrome down to **`360×780`** with zero horizontal overflow (`scrollWidth === innerWidth`) and unclipped `64px + bottomPad` bottom tab bar labels.
4. **System / Light / Dark Theme Support:** Controlled via `Settings → Appearance & Diagnostics`, persisted in `AsyncStorage`, and synchronized with Expo Navigation `ThemeProvider` and root `StatusBar`.
5. **Cross-Platform Safe Confirmations:** Destructive actions use native `Alert.alert` on iOS/Android and `window.confirm` on Web.
6. **React 19 Compiler Compliance:** Draft states use `draft ?? serverValue` instead of synchronous `setState()` inside `useEffect`; refs are never read/written during render; `@mediapipe/tasks-vision` is loaded lazily via native browser `import()` to keep Metro bundles clean.

### 2.3 Repository Architecture Map

```text
VisuaLingo/
  src/
    app/
      _layout.tsx                     # Root Stack + SafeAreaProvider + AppProvider + ThemeProvider
      (tabs)/
        _layout.tsx                   # 5-tab bottom bar (Learn, Camera, Resources, Progress, Profile) + hidden admin route
        index.tsx                     # Learn Dashboard (progress hero, Continue card, unit filters, lesson cards)
        practice.tsx                  # Camera Workspace (Recognize | Lookup | Practice + Mixed/Static/Dynamic)
        resources.tsx                 # Searchable, categorized FSL Resource Library
        progress.tsx                  # Learning Analytics (quiz avg, active days, 7-day dots, 12-week heatmap)
        settings.tsx                  # Profile & Settings (initials avatar, role, Manage account, XP goal, theme, perf toggle)
        admin.tsx                     # Responsive Admin Studio (Resources, Categories, Lessons, Built-in, Signs, Accounts)
      lesson/[id].tsx                 # Interactive sign walkthrough + hand-overlay preview + optional camera practice
      quiz/[id].tsx                   # Post-lesson quiz (MC + live "Sign it!" camera challenge + MC fallback)
      resource/[id].tsx               # In-app embedded resource viewer (YouTube, Vimeo, Drive, video, image, PDF, iframe)
      account.tsx                     # Personal Account Management (profile, password, email, sessions, reset, delete)
      auth.tsx                        # Sign-in, Sign-up (verification notice) & Forgot Password modal (eye toggle)
      auth-callback.tsx               # Domain-branded token_hash verification & email_change handler
      reset-password.tsx              # Cross-device recovery token verification & password reset form
    components/
      ui.tsx                          # Core primitives (ChunkyButton, Card, StatusBadge, ModeSelector, TopStatsBar, etc.)
      hand-overlay-geometry.ts        # Shared 21-point anatomical hand geometry & motion trail math
      HandOverlayStage.tsx            # Pure RN <View> 2-pass silhouette hand renderer (Android/iOS previews)
      HandOverlayStage.web.tsx        # Inline SVG gradient illustrated hand renderer (Web previews)
      SignDemoPlayer.tsx              # Offline animated hand-overlay demo player (Play/Pause, 0.5x Slow, legend)
      SignPreview.tsx                 # Unified Hand Preview <-> Video Tutorial toggle widget
      SignToEnglishView.tsx           # Live Sign -> FIL/EN translator workspace
      EnglishToSignView.tsx           # FIL/EN -> FSL lookup & step-by-step sequence player
      SignGuideModal.tsx              # Searchable catalog modal of recognizable signs with demos
      RecognitionPerfPanel.tsx        # Toggleable developer FPS, latency, buffer & delegate monitor
      ResourceEmbed.tsx               # Universal cross-platform media embedder
      AdminPrimitives.tsx             # Operate-mode Admin UI primitives (Banner, SearchBar, SegmentedFilter, Sheet)
      AdminBulkBar.tsx                # Multi-select trigger, bulk bar & accessible checkbox
      AdminBuiltInSigns.tsx           # Toggle & override built-in FSL signs
      AdminSignTrainer.tsx            # Custom sign library + 3-step live landmark capture & consistency trainer
      AdminSignTrainerDom.tsx         # Web/DOM camera landmark collector (unmirrored inference, skeletal overlay)
      NativeAdminSignTrainer.tsx      # Native Android CameraX + MediaPipe custom sign collector
      AdminAccountManager.tsx         # App Manager account list & granular permission matrix editor
    content/
      curriculum.ts                   # Single source of truth for FSL lessons, items & starter resources
      vocabulary.ts                   # Complete FSL vocabulary, aliases, glosses & phrase definitions
      sign-demos.ts                   # Lookup & catalog builder over assets/demos/sign-demos.json + custom signs
    context/
      AppContext.tsx                  # Global state: auth, profile, permissions, lessons, progress, resources, signs
    lib/
      supabase.ts                     # Supabase client factory (null triggers automatic offline guest mode)
      api.ts                          # Dual-mode data layer (Supabase queries/RPCs + offline bundled fallback)
      account.ts                      # Pure personal account validation, password strength & auth error helpers
      permissions.ts                  # Parity mirror of SQL has_permission() / is_app_manager() role helpers
      dates.ts                        # Timezone-safe YYYY-MM-DD local calendar & streak math
      embeds.ts                       # URL safety, YouTube/Vimeo/Drive/video detection & native baseUrl HTML embed builder
      local-store.ts                  # AsyncStorage persistence for guest progress, settings & sign caches
      quiz-engine.ts                  # Hybrid quiz builder (admin questions + MC + camera "Sign it!" + MC fallback)
      types.ts                        # Shared domain TypeScript interfaces mirroring PostgreSQL tables
    recognition/
      recognizer.ts                   # landmarksV1(), mlpForward(), starter heuristics, margin scoring
      sequence.ts                     # orderHands(), frameVectorV1(), sequenceV1Timed(), MotionSegmenter, gruForward()
      modes.ts                        # Primary (mixed/static/dynamic) & category (alphabet/word/phrase) isolation
      temporal-engine.ts              # 8-state arbitration engine + WeightedPredictionSmoother + entry grace
      models.ts                       # Bundled fsl.json & fsl-seq.json loader + custom sign router
      custom-signs.ts                 # Few-shot cosine/RMS & Sakoe-Chiba banded DTW matcher + medoid demo builder
      built-in-signs.ts               # Runtime enable/disable & label/media override registry
      web-gpu-tracker.ts              # Adaptive Web Worker MediaPipe tracker (WebGL2 GPU -> WASM XNNPACK pool)
      HandScanner.tsx                 # Platform permission gate routing to NativeHandScanner or HandScannerDom
      HandScannerDom.tsx              # Web/DOM MediaPipe scanner + requestVideoFrameCallback + skeletal canvas
      NativeHandScanner.tsx           # Android native CameraX + MediaPipe wrapper + live telemetry bridge
    translation/
      sign-to-english.ts              # Mode-isolated SignTranslationSession & prefix-aware phrase decoder
      english-to-sign.ts              # Contraction-aware FIL/EN -> FSL phrase & fingerspell mapper
  modules/visualingo-hand-tracker/    # Custom Expo native Android Kotlin module (CameraX 1.6.0 + MediaPipe 1.3.0)
  plugins/                            # Expo CNG config plugins (signing, DOM camera, native model & GPU manifest)
  assets/models/                      # fsl.json (MLP), fsl-seq.json (GRU)
  assets/demos/                       # sign-demos.json (57 bundled FSL 21-point demonstrations)
  ml/                                 # Python ML package (features, sequence, gru_model, quality, train, inspect)
  supabase/migrations/                # 7 idempotent SQL migrations (20261204 -> 20261219)
  supabase/email-templates/           # 7 standalone HTML templates for Supabase Auth emails
  scripts/                            # generate-seed.ts, test-core.ts, test-recognition-acceptance.ts, sign-apk.mjs, java-env.mjs
```

---

## 3. System Architecture, Data Flow & Security Model

### 3.1 Layered Architecture & Offline-First Boundary

VisuaLingo separates presentation, domain logic, on-device computer vision, and cloud persistence so the entire core learning and recognition loop operates cleanly with or without Supabase:

```mermaid
flowchart TD
    subgraph L1["Layer 1 · Presentation & Navigation (src/app/, src/components/)"]
        Screens["5 Tabs + Lesson + Quiz + Resource + Account + Admin"]
        Previews["Illustrated Hand Overlay (SignDemoPlayer / HandOverlayStage)"]
        Perf["Dev Perf Monitor (RecognitionPerfPanel)"]
    end

    subgraph L2["Layer 2 · Global State & Domain Services (src/context/, src/lib/, src/translation/)"]
        Ctx["AppContext (Auth, Profile, Perms, Sync, Offline Fallback)"]
        Api["api.ts (Dual-Mode Supabase / Offline Curriculum)"]
        Trans["SignTranslationSession & translateEnglishToSign()"]
    end

    subgraph L3["Layer 3 · On-Device Vision & ML Engine (src/recognition/, modules/)"]
        WebTracker["Web: WebGpuHandTracker (Worker WebGL2 / WASM x3 Pool)"]
        AndroidTracker["Android: HandTrackerView.kt (CameraX + MediaPipe GPU/CPU)"]
        Engine["TemporalRecognitionEngine (8-State Mixed/Static/Dynamic)"]
        Models["MLP (fsl.json) + GRU (fsl-seq.json) + Custom DTW + Heuristics"]
    end

    subgraph L4["Layer 4 · Persistence & Security (AsyncStorage + Supabase)"]
        Local["AsyncStorage (Guest XP, Streaks, Settings, Sign Caches)"]
        SB["Supabase PostgreSQL (RLS, Triggers, SECURITY DEFINER RPCs)"]
    end

    Screens --> Ctx
    Screens --> Previews
    Screens --> Perf
    Ctx --> Api
    Ctx --> Local
    Api -->|"Configured"| SB
    Api -->|"Unset / Guest"| Local
    WebTracker --> Engine
    AndroidTracker --> Engine
    Engine --> Models
    Engine --> Trans
    Trans --> Screens
```

### 3.2 Navigation, Auth & Permission Routing Flow

```mermaid
flowchart TD
    Launch["App Launch (RootLayout -> AppProvider)"] --> Boot["Load AsyncStorage settings + cached signs"]
    Boot --> CheckSB{"Supabase configured?"}
    CheckSB -->|"No"| Guest["Offline Guest Mode (Bundled FSL curriculum)"]
    CheckSB -->|"Yes"| Session{"Active Session?"}
    Session -->|"No"| GuestOrAuth["Guest Mode (Tabs) or /auth modal"]
    Session -->|"Yes"| Profile["Fetch profiles row + resolvePermissions()"]

    Guest --> Tabs["(tabs) 5-Tab Bar"]
    GuestOrAuth --> Tabs
    Profile --> Tabs

    Tabs --> Learn["Learn (index.tsx)"]
    Tabs --> Camera["Camera (practice.tsx)"]
    Tabs --> Resources["Resources (resources.tsx)"]
    Tabs --> Progress["Progress (progress.tsx)"]
    Tabs --> Settings["Profile (settings.tsx)"]

    Learn --> Lesson["/lesson/[id]"]
    Lesson --> Quiz["/quiz/[id]"]
    Resources --> ResDetail["/resource/[id]"]
    Settings --> Account["/account (Personal Account Management)"]
    Settings -->|"hasAnyAdminAccess()"| Admin["/admin (Admin Studio)"]

    Admin --> TabCheck{"getAllowedAdminTabs(profile)"}
    TabCheck -->|"manage_resources"| ARes["Resources"]
    TabCheck -->|"manage_categories"| ACat["Categories"]
    TabCheck -->|"manage_lessons"| ALes["Lessons"]
    TabCheck -->|"manage_builtin_signs"| ABuilt["Built-in Signs"]
    TabCheck -->|"manage_custom_signs"| ASigns["Custom Signs"]
    TabCheck -->|"is_app_manager (DB-only)"| AAccts["Accounts & Permissions"]

    AuthLinks["Email Deep Links"] --> CB["/auth-callback (token_hash verifyOtp)"]
    AuthLinks --> RP["/reset-password (recovery verifyOtp)"]
```

### 3.3 End-to-End Real-Time Recognition & Arbitration Pipeline

```mermaid
sequenceDiagram
    participant Cam as "Camera Stream (Unmirrored Frame)"
    participant MP as "MediaPipe HandLandmarker (Web Worker / Android GPU)"
    participant Eng as "TemporalRecognitionEngine (8 States)"
    participant Cls as "Static MLP / Custom Cosine · Dynamic GRU / DTW"
    participant Dec as "SignTranslationSession / Quiz Hold"

    Cam->>MP: "Frame + monotonic captureTs (Web rVFC / CameraX KEEP_ONLY_LATEST)"
    MP-->>Eng: "21x3 unmirrored landmarks + raw handedness ('Left'/'Right')"
    Eng->>Eng: "orderHands() + EMA smoothLandmarks() + hand-entry grace (280ms)"
    alt "Steady hand in HAND_DETECTED (static / mixed / alphabet / word)"
        Eng->>Cls: "landmarksV1() -> 63 floats"
        Cls-->>Eng: "Top-1 label + confidence + top-1/top-2 margin"
        Eng->>Eng: "WeightedPredictionSmoother(6) (+15% hysteresis)"
        Eng-->>Dec: "holdProgress (0..1) -> emit 'static' event on hold completion"
    else "Deliberate movement in dynamic / mixed / word / phrase"
        Eng->>Eng: "COLLECTING_SEQUENCE (bridges dropouts <= 220ms)"
        Eng->>Cls: "sequenceV1Timed() -> timestamp-resampled trajectory"
        Cls-->>Eng: "GRU softmax / DTW score + hand-count gate"
        Eng-->>Dec: "emit 'dynamic' event (0 stray letters) + cooldown"
    end
```

### 3.4 Database Schema, Migrations & Privacy/Security Safeguards

VisuaLingo's Supabase PostgreSQL schema spans **7 idempotent migrations** (`supabase/migrations/`):

| Migration File | Key Changes |
| --- | --- |
| `20261204000000_init.sql` | Core tables (`profiles`, `lessons`, `lesson_items`, `quiz_questions`, `lesson_progress`, `quiz_attempts`, `daily_activity`, `resource_categories`, `resources`), `handle_new_user()` trigger, `protect_profile_columns()` trigger, `record_quiz_attempt()` atomic RPC, initial RLS & grants. |
| `20261206000000_grants.sql` | Explicit role privileges for newer Supabase projects without default schema grants. |
| `20261207000000_custom_signs.sql` | `custom_signs` table (landmarks-only feature vectors + anonymized medoid demo, zero video storage) with RLS & grants. |
| `20261208000000_fsl_only.sql` | Scopes database constraints and content strictly to `'fsl'` (removes ASL rows/references). |
| `20261209000000_prebuilt_management.sql` | Adds `is_published` toggles on `resource_categories` & `lesson_items`, plus `built_in_sign_settings` table for toggling and overriding pre-built FSL signs. |
| `20261210000000_app_manager_permissions.sql` | Adds DB-only `is_app_manager` + JSONB `permissions` on `profiles`, `has_permission()`, hardened `protect_profile_columns()`, granular RLS policies across all content tables, and `list_managed_accounts()` / `update_account_permissions()` RPCs. |
| `20261219000000_personal_account_management.sql` | Adds self-service `SECURITY DEFINER` RPCs `reset_own_progress()` and `delete_own_account()` (blocking deletion of `is_app_manager = true` accounts). |

#### Complete Table & RLS Policy Matrix

| Table | Public / `anon` Read | Authenticated User Write | Admin / Permission Guard |
| --- | --- | --- | --- |
| `profiles` | None | Own row update only (protected columns stripped by trigger) | `profiles: read own or manager` hides App Manager rows |
| `lessons` / `lesson_items` / `quiz_questions` | Published rows only | None | `public.has_permission('manage_lessons')` |
| `lesson_progress` / `quiz_attempts` / `daily_activity` | None | Write **only** via `record_quiz_attempt()` or `reset_own_progress()` RPCs | Read own (`user_id = auth.uid()`) or admin |
| `resource_categories` | Published rows only | None | `public.has_permission('manage_categories')` |
| `resources` | Published rows only | None | `public.has_permission('manage_resources')` |
| `built_in_sign_settings` | Public read (all rows) | None | `public.has_permission('manage_builtin_signs')` |
| `custom_signs` | Published rows only | None | `public.has_permission('manage_custom_signs')` |

#### Core Security & Privacy Safeguards
- **Protected Stat & Privilege Columns:** Clients can never directly mutate `xp`, `current_streak`, `longest_streak`, `last_active_date`, `is_admin`, `is_app_manager`, or `permissions`. The `protect_profile_columns()` `BEFORE UPDATE` trigger restores old values unless executed inside an internal `SECURITY DEFINER` RPC (`visualingo.internal = 'on'`) or by a superuser/`service_role` session.
- **Hidden DB-Only App Manager:** `is_app_manager` cannot be set through any client API or RPC; App Manager rows are excluded from `list_managed_accounts()`, hidden by `profiles` RLS, and protected from `delete_own_account()`.
- **Domain-Branded `token_hash` Auth Emails:** All 7 templates in `supabase/email-templates/` (Confirm Signup, Change Email, Reset Password, Password Changed, Magic Link, Invite User, Reauthentication) link directly to `/auth-callback` or `/reset-password` using `token_hash` + `verifyOtp()` so reset links work cleanly across mobile APKs and browsers without exposing `*.supabase.co` URLs or failing PKCE verifier checks.
- **Zero-Video Landmark Privacy:** Live recognition frames stay in volatile device memory, and Admin Studio's custom sign trainer stores only 21-point normalized landmark vectors (`~4 KB` demo + numeric prototypes).

---

## 4. Complete System Functionalities & Capabilities

### 4.1 Structured FSL Curriculum, Interactive Lessons & Multimodal Quizzes
- **Single-Source-of-Truth Curriculum (`src/content/curriculum.ts`):** Organized across **Alphabet**, **Numbers**, **Words**, and **Phrases** units, compiled deterministically to `supabase/seed.sql` via `npm run seed:generate`.
- **Learn Dashboard (`src/app/(tabs)/index.tsx`):** Shows personalized daily XP progress bar, **Continue Learning / Recommended next** card, unit category filter pills, structured lesson cards with mastery badges and sign counts, and recent quiz activity.
- **Interactive Lessons (`src/app/lesson/[id].tsx`):** Displays step progress, illustrated **Hand Preview** (with optional Video Tutorial tab when media is attached), handshape & execution instructions, optional expandable **Practice with camera** scanner, quick-jump sign pills, and `Previous / Next Sign / Start Assessment` navigation.
- **Hybrid Post-Lesson Quizzes (`src/app/quiz/[id].tsx` + `src/lib/quiz-engine.ts`):** Mixes admin-authored questions, auto-generated multiple-choice meaning/how-to items, and live camera **"Sign it!"** challenges (~40% when camera is enabled and the sign is recognizable), each carrying an automatic multiple-choice fallback if the learner skips the camera.

### 4.2 Real-Time On-Device Sign Recognition (`Mixed / Static / Dynamic`), Translation & Lookup
- **Three Primary Workspace Modes (`src/recognition/modes.ts`):**
  - **`Mixed` (Default):** Automatically arbitrates between steady handshapes (`580 ms` hold) and movement-based dynamic signs without emitting stray letters during motion.
  - **`Static`:** Recognizes held letters `A–Y`, numbers, and static words while ignoring movement sequences (`bufferFrames = 0`, higher shift tolerance).
  - **`Dynamic`:** Tracks temporal movement sequences (`sequenceV1Timed` → GRU/DTW) and suppresses single-frame static poses.
- **Recognize Tab (`SignToEnglishView.tsx`):** Real-time camera stage, floating caption bar, status badge (`Ready`, `Motion active`, `No hand`, `Paused`), undo/clear recognition history, confidence percentage readout, gloss chips, grammar notes, and prefix-aware incomplete-phrase guidance.
- **Lookup Tab (`EnglishToSignView.tsx`):** Contraction-aware Filipino/English → FSL phrase & word translator with suggested example chips, multi-step sign sequence player (`Prev / Replay all / Next` + auto-play), fingerspelling fallback for single/unknown names, and one-tap **Practice on camera**.
- **Practice Tab (`practice.tsx`):** Free recognition or target-sign hold-to-confirm practice across all recognizable built-in and custom signs with live illustrated target preview, recent recognition history chips, and the searchable **Sign Guide Modal**.
- **Developer Performance Monitor (`RecognitionPerfPanel.tsx`):** Hidden by default; toggled under `Profile → Performance Monitor`. Surfaces live `Camera FPS`, `Infer FPS`, `Avg Infer (ms)`, `Latency (ms)`, `Dropped frames`, `Buffer frames`, `Motion speed`, `Confidence`, active delegate (`GPU`, `WASM XNNPACK ×3`, `CPU`), and engine state.

### 4.3 Illustrated Hand-Overlay Sign Demonstration System
- **Preview-Only Anatomical Upgrade:** Replaces stick-figure demonstrations in `SignDemoPlayer` with solid 2-pass silhouette hands (Web inline SVG gradient rendering in `HandOverlayStage.web.tsx`; pure React Native `<View>` capsule union in `HandOverlayStage.tsx` — **zero new native dependencies**).
- **Clear Anatomical Detail:** Sequence-stable `handScale` (75th percentile across frames), curved palm with thumb-index purlicue web, Deep Teal / Slate wrist cuffs, back-to-front finger layering (`pinky → ring → middle → index → thumb`), tapered phalanges, joint creases, fingertip nail highlights, and palmar crease.
- **Two-Hand Contrast & Motion Trails:** Distinct warm cream-sand (Primary) vs. cool slate-porcelain (Support) palettes plus smooth dashed quadratic trajectories (`#14B8A6` start dot to `#F59E0B` directional arrow chevron) for dynamic signs (`J`, `Z`, `KUMUSTA`, `SALAMAT`, etc.).
- **Playback Controls:** `Play / Pause`, `1× / 0.5× Slow` toggle, loop progress bar, end-of-loop pose pause (`450 ms`), auto-pause when screen blurs or app backgrounds (`useIsFocused` + `AppState`).
- **Capture/Recognition Separation:** Live camera scanners (`HandScannerDom`, `NativeHandScanner`, `HandOverlayView.kt`, `AdminSignTrainerDom`, `NativeAdminSignTrainer`) retain fast thin skeletal overlays.

### 4.4 Curated Resource Library & Universal Media Embedder
- **Resource Library (`src/app/(tabs)/resources.tsx`):** Live search, category filter pills, featured section, thumbnails, language & delivery badges (`In-app` vs `External link`), pull-to-refresh, and contextual `Manage` shortcut for permitted admins.
- **Universal Embedder (`src/components/ResourceEmbed.tsx` + `src/lib/embeds.ts`):** Validates `http:`/`https:` URLs safely and resolves YouTube (`youtube-nocookie.com/embed/...` with automatic `youtube.com` fallback on Error 152/153), Vimeo (`player.vimeo.com`), Google Drive (`/file/d/`, `/open?id=`, `/uc?id=` → `/preview`), direct videos (`.mp4/.webm/.mov/.m4v/.m3u8/.ogv`), images, PDFs, and web articles. On native Android/iOS, video embeds wrap the player in full-bleed HTML with `baseUrl: 'https://com.visualingo.app/'` and `strict-origin-when-cross-origin` referrer policy (preventing YouTube Error 153), enable `androidLayerType="hardware"`, `allowsProtectedMedia`, `mediaPlaybackRequiresUserAction={false}`, `mixedContentMode="compatibility"`, `thirdPartyCookiesEnabled`, and `opacity: 0.99`, and surface inline Retry / Open externally recovery overlays.

### 4.5 Learning Analytics, Streak Engine & Progress Tracking
- **Progress Screen (`src/app/(tabs)/progress.tsx`):** Overall curriculum mastery progress bar, 2×2 metric grid (`Quiz Average`, `Active Days`, `Today's Goal`, `Total XP`), 7-day consistency dot strip, 12-week activity heatmap, per-unit mastery breakdown, and recent quiz attempt log.
- **Timezone-Safe Calendar Streaks (`src/lib/dates.ts`):** Computes local `YYYY-MM-DD` dates consistently across server and guest mode so UTC midnight never breaks a learner's active streak.

### 4.6 Personal Account Management, Authentication & Offline Guest Mode
- **Auth & Recovery Flows:** Sign-in, Sign-up (with display name metadata and upfront email verification notice reminding learners to check inbox/spam), Forgot Password modal (`/auth`), accessible **show/hide password eye toggles** across Sign-In, Sign-Up, and Reset Password inputs, domain-branded `token_hash` verification (`/auth-callback`), and cross-device password recovery (`/reset-password`).
- **Self-Service Account Settings (`/account` via `Profile → Manage account`):**
  1. **Account Overview:** Deep Teal initials avatar, display name, email, role badge, email verification badge, XP / best streak / member-since strip, and pending email-change banner.
  2. **Profile Details:** Edit display name (1–60 chars) with auth metadata sync.
  3. **Change Password:** Eye/eye-off visibility toggles, current-password re-verification, 4-segment password strength meter (`Too short → Strong`), automatic 6-digit **Reauthentication OTP** flow when Supabase requires it, and one-tap **Forgot current password? Email a reset link** fallback.
  4. **Change Email Address:** Current-password confirmation + domain-branded confirmation redirect (`/auth-callback` / `visualingo://auth-callback`).
  5. **Sessions & Sign Out:** Sign out **other devices** (`scope: 'others'`), **this device** (`scope: 'local'`), or **everywhere** (`scope: 'global'`, confirmed).
  6. **Data & Account Removal:** Reset synced cloud learning progress (`reset_own_progress()`) and collapsible permanent **Delete account** flow requiring current password + typing `DELETE` + confirmation dialog (`delete_own_account()`, refusing DB-only App Manager accounts).

### 4.7 Admin Studio & App Manager Control Plane
- **6 Permission-Gated Workspaces (`src/app/(tabs)/admin.tsx`):**
  1. **Resources:** Stat strip, search, `All / Visible / Hidden` segmented filter, collapsible editor sheet with auto URL type detection & live embed preview, featured star toggle, visibility switch, bulk select/toggle, and **Restore starter resources**.
  2. **Categories:** CRUD, icon & color swatch picker, visibility toggle, bulk select/toggle, and restore defaults.
  3. **Lessons:** Responsive 2-column Master-Detail split (`>= 920px`), lesson metadata CRUD, and per-sign item CRUD (label, meaning, instructions, demo media URL, `recognizable` toggle, visibility toggle, bulk select).
  4. **Built-in Signs (`AdminBuiltInSigns.tsx`):** Search, status filters, single & bulk enable/disable toggles, and override editor for Filipino/English labels, glosses, instructions, and demo URLs.
  5. **Custom Signs (`AdminSignTrainer.tsx`):** `Library / Train Sign` switcher + 3-step guided trainer (`1. Info → 2. Record → 3. Review & Publish`), webcam/video landmark extraction (`AdminSignTrainerDom` / `NativeAdminSignTrainer`), multi-take consistency scoring, live hand-overlay preview of the saved medoid demo, and instant Supabase rollout to all learners.
  6. **Accounts (`AdminAccountManager.tsx`, DB-only App Manager):** Search non-manager accounts, quick role presets (`Learner`, `Content editor`, `Sign trainer`, `Full admin`), 2-column granular permission switches, unsaved-changes badge, and `update_account_permissions()` RPC save.

### 4.8 Offline Python ML Training Pipeline, Quality Auditor & Android Build/Signing Pipeline
- **Data Collection & Quality (`ml/`):** `collect.py` (with `--signer`, `--min-delta`, undo `u`), `collect_sequences.py`, `extract_from_images.py`, `inspect_dataset.py` + `visualingo_ml/quality.py` (flags NaNs/zeros, near-duplicate consecutive poses, class imbalance, low-motion clips, duration outliers, and single-signer leakage).
- **Training & Export (`ml/`):** `train.py` (MLP `visualingo-mlp-v1`), `gru_model.py` (PyTorch GRU `visualingo-gru-v1`), `predict_check.py` parity verifier, and `pytest` suite (`17/17` tests).
- **Automated Android Release Signing (`scripts/java-env.mjs` + `scripts/sign-apk.mjs`):** Automatically resolves an Android-compatible JDK `17–21` (rejecting incompatible global JDKs like JDK 25), loads gitignored `credentials/visualingo-release.jks` & `keystore.properties`, runs Gradle `assembleRelease`, supports `--arch` ABI filtering, applies `zipalign` + `apksigner` v1/v2/v3 signing when needed, and prints certificate verification output.

---

## 5. Detailed Code Function Explanations & Verbatim Snippets

Every snippet below is extracted verbatim from the current local VisuaLingo workspace with exact verified line numbers.

### 5.1 Root Navigation Stack & Providers (`RootLayout`, `RootNavigator`)
File: `src/app/_layout.tsx` (L13–L71)

```tsx
function RootNavigator() {
  const { ready } = useApp();
  const scheme = useResolvedColorScheme();
  const theme = Colors[scheme];

  const navTheme = useMemo(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: theme.tint,
        background: theme.background,
        card: theme.card,
        text: theme.text,
        border: theme.border,
        notification: theme.accentOrange,
      },
    };
  }, [scheme, theme]);

  useEffect(() => {
    if (ready) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [ready]);

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: theme.background },
          headerTintColor: theme.text,
          headerTitleStyle: { fontWeight: '700' },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: theme.background },
        }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="lesson/[id]" options={{ title: 'Lesson', headerBackTitle: 'Learn' }} />
        <Stack.Screen name="quiz/[id]" options={{ title: 'Assessment', headerBackTitle: 'Back' }} />
        <Stack.Screen name="resource/[id]" options={{ title: 'Resource', headerBackTitle: 'Resources' }} />
        <Stack.Screen name="auth" options={{ title: 'Account', presentation: 'modal' }} />
        <Stack.Screen name="account" options={{ title: 'Account Settings', headerBackTitle: 'Profile' }} />
        <Stack.Screen name="auth-callback" options={{ title: 'Verification', headerShown: false }} />
        <Stack.Screen name="reset-password" options={{ title: 'Reset Password' }} />
      </Stack>
    </ThemeProvider>
  );
}
```

- **What it does:** Wraps the entire app in `SafeAreaProvider`, `AppProvider`, and React Navigation `ThemeProvider`, holds the splash screen until local/cloud boot finishes, and registers every modal/stack route.
- **How it works:** Derives `navTheme` directly from `Colors[scheme]` (`Deep Teal & Warm Slate`), hides the splash screen inside `useEffect` once `ready` flips `true`, and declares clean header styling across all sub-routes including `/account`, `/auth-callback`, and `/reset-password`.
- **Why it's designed this way:** Keeps guest and authenticated learners on a unified stack with zero flicker during boot and ensures System/Light/Dark theme changes propagate consistently to headers and modals.

### 5.2 Dual-Mode Offline / Supabase Data Layer (`fetchLessons`, `recordQuiz`, `resetOwnProgress`, `deleteOwnAccount`)
File: `src/lib/api.ts` (L126–L147, L216–L248, L752–L765)

```ts
export async function fetchLessons(language: SignLanguage, includeUnpublished = false): Promise<Lesson[]> {
  if (!supabase) {
    return OFFLINE_LESSONS.filter(
      (l) => l.language === language && (includeUnpublished || l.is_published),
    );
  }
  let query = supabase
    .from('lessons')
    .select('*, items:lesson_items(*), quiz_questions(*)')
    .eq('language', language)
    .order('order_index');
  if (!includeUnpublished) query = query.eq('is_published', true);
  const { data, error } = await query;
  if (error) throw error;
  return (data as Lesson[]).map((row) => {
    const sorted = sortLesson(row);
    if (!includeUnpublished) {
      return { ...sorted, items: sorted.items.filter((it) => it.is_published !== false) };
    }
    return sorted;
  });
}
```

```ts
export async function resetOwnProgress(): Promise<Profile> {
  const { data, error } = await requireSupabase().rpc('reset_own_progress');
  if (error) {
    throw migrationHintError(error, 'progress reset', PERSONAL_ACCOUNT_MIGRATION);
  }
  return data as Profile;
}

export async function deleteOwnAccount(): Promise<void> {
  const { error } = await requireSupabase().rpc('delete_own_account');
  if (error) {
    throw migrationHintError(error, 'account deletion', PERSONAL_ACCOUNT_MIGRATION);
  }
}
```

- **What it does:** Serves bundled FSL lessons, categories, and resources automatically when `supabase` is `null` (guest/offline mode), and routes privileged progress/account mutations exclusively through `SECURITY DEFINER` RPCs when connected.
- **How it works:** `fetchLessons` filters out unpublished lessons and lesson items unless the caller holds `manage_lessons`. `resetOwnProgress` and `deleteOwnAccount` wrap RPC failures with `migrationHintError()` so missing SQL migrations surface actionable setup instructions instead of raw PostgREST codes.
- **Why it's designed this way:** Guarantees offline guest mode stays 100% functional while keeping all protected stat writes and account deletions server-enforced.

### 5.3 Static Feature Extraction & MLP Forward Pass (`landmarksV1`, `mlpForward`)
File: `src/recognition/recognizer.ts` (L42–L85)

```ts
export function landmarksV1(points: Landmark[], handedness: string): number[] {
  const flip = handedness === 'Left' ? -1 : 1;
  const pts = points.map((p) => [p.x * flip, p.y, p.z]);
  const [wx, wy, wz] = pts[0];
  const rel = pts.map(([x, y, z]) => [x - wx, y - wy, z - wz]);
  let s = 0;
  for (const [x, y, z] of rel) s = Math.max(s, Math.sqrt(x * x + y * y + z * z));
  const out: number[] = [];
  for (const [x, y, z] of rel) {
    out.push(s > 0 ? x / s : x, s > 0 ? y / s : y, s > 0 ? z / s : z);
  }
  return out;
}

export function mlpForward(model: MlpModel, x: number[]): number[] {
  let a = x;
  for (const layer of model.layers) {
    const out = layer.bias.slice();
    for (let i = 0; i < a.length; i++) {
      const ai = a[i];
      if (ai === 0) continue;
      const row = layer.weights[i];
      for (let j = 0; j < out.length; j++) out[j] += ai * row[j];
    }
    if (layer.activation === 'relu') {
      for (let j = 0; j < out.length; j++) if (out[j] < 0) out[j] = 0;
    } else {
      const max = Math.max(...out);
      let sum = 0;
      for (let j = 0; j < out.length; j++) {
        out[j] = Math.exp(out[j] - max);
        sum += out[j];
      }
      for (let j = 0; j < out.length; j++) out[j] /= sum;
    }
    a = out;
  }
  return a;
}
```

- **What it does:** Converts raw unmirrored 21-point MediaPipe landmarks into a translation-, scale-, and handedness-invariant 63-float vector and executes the bundled `visualingo-mlp-v1` neural classifier in pure TypeScript.
- **How it works:** Mirrors `'Left'` hands on the X axis so left- and right-handed signers map onto identical canonical coordinates, subtracts the wrist (`pts[0]`), divides by max Euclidean radius `s`, then runs dense ReLU hidden layers followed by numerically stabilized softmax (`Math.exp(v - max)`).
- **Why it's designed this way:** Runs in microseconds with zero ML runtime dependencies and matches Python `ml/visualingo_ml/features.py` bit-for-bit across parity tests.

### 5.4 Python Parity Feature Contract (`landmarks_v1`)
File: `ml/visualingo_ml/features.py` (L42–L52)

```python
def landmarks_v1(landmarks, handedness: str) -> np.ndarray:
    """Compute the 63-float ``landmarks_v1`` feature vector."""
    pts = _to_array(landmarks).copy()
    if handedness == "Left":
        pts[:, 0] = -pts[:, 0]
    pts = pts - pts[0]
    s = float(np.max(np.sqrt(np.sum(pts * pts, axis=1))))
    if s > 0:
        pts = pts / s
    return pts.reshape(-1).astype(np.float32)
```

- **What it does:** Python training-time twin of TypeScript `landmarksV1()`.
- **How it works:** Applies identical left-hand X flip, wrist subtraction, and max-radius normalization using NumPy float64 intermediates cast to float32.
- **Why it's designed this way:** Eliminates training/inference skew. `scripts/test-core.ts` invokes Python directly and asserts exact numerical parity.

### 5.5 Hand Ordering & Timestamp-Aware Dynamic Resampling (`orderHands`, `sequenceV1Timed`)
File: `src/recognition/sequence.ts` (L72–L91, L170–L248)

```ts
export function orderHands(hands: HandObservation[]): { a: HandObservation | null; b: HandObservation | null; mirror: boolean } {
  const valid = hands.filter((h) => h.landmarks?.length === 21);
  if (valid.length === 0) return { a: null, b: null, mirror: false };
  if (valid.length === 1) return { a: valid[0], b: null, mirror: valid[0].handedness === 'Left' };
  const [h0, h1] = valid;
  let a = h0;
  let b = h1;
  const r0 = h0.handedness === 'Right';
  const r1 = h1.handedness === 'Right';
  if (r0 === r1) {
    if (handScale(h1.landmarks) > handScale(h0.landmarks)) {
      a = h1;
      b = h0;
    }
  } else if (r1) {
    a = h1;
    b = h0;
  }
  return { a, b, mirror: false };
}
```

```ts
  const totalSpan = tLast - t0;
  const out: number[] = [];
  let cursor = 0;
  for (let k = 0; k < targetFrames; k++) {
    const targetT = t0 + (k * totalSpan) / (targetFrames - 1);
    while (cursor < n - 2 && ts[cursor + 1] < targetT) {
      cursor += 1;
    }
    const i0 = cursor;
    const i1 = Math.min(n - 1, cursor + 1);
    const segDt = ts[i1] - ts[i0];
    const w = segDt > 1e-6 ? Math.max(0, Math.min(1, (targetT - ts[i0]) / segDt)) : 0;
    const f0 = norm[i0];
    const f1 = norm[i1];
    for (let d = 0; d < FRAME_DIM; d++) out.push(f0[d] * (1 - w) + f1[d] * w);
  }
  out.push(Math.min(Math.max(durationMs, 0), MAX_DURATION_MS) / MAX_DURATION_MS);
  return out;
```

- **What it does:** Consistently assigns primary/secondary hand slots (mirroring single left hands) and resamples variable-rate dynamic gesture frames by real elapsed milliseconds rather than frame index.
- **How it works:** Centers wrist trajectories on the primary hand's mean position, scales by mean hand radius (preserving motion shape and two-hand relative geometry), then linearly interpolates `targetFrames` evenly spaced timestamps between `t0` and `tLast`, appending clipped normalized duration.
- **Why it's designed this way:** Dropped frames or FPS dips on mobile/web never warp gesture speed or stretch pauses into distorted dynamic vectors.

### 5.6 Pure-TypeScript GRU Sequence Forward Pass (`gruForward`)
File: `src/recognition/sequence.ts` (L625–L680)

```ts
export function gruForward(model: GruModel, seq: number[]): number[] {
  const D = model.input_size;
  const H = model.hidden_size;
  const H2 = H * 2;
  const H3 = H * 3;
  const steps = Math.floor((seq.length - 1) / D);
  if (steps < 2 || steps * D + 1 !== seq.length) {
    throw new Error(`Invalid seq_v1 length ${seq.length} for GRU input_size=${D}`);
  }
  const dur = seq[seq.length - 1];
  const { w_ih, w_hh, b_ih, b_hh } = model.gru;

  const h = new Float64Array(H);
  const hSum = new Float64Array(H);
  const hMax = new Float64Array(H);
  hMax.fill(-Infinity);
  const gIh = new Float64Array(H3);
  const gHh = new Float64Array(H3);

  for (let t = 0; t < steps; t++) {
    const offset = t * D;
    for (let j = 0; j < H3; j++) {
      gIh[j] = b_ih[j];
      gHh[j] = b_hh[j];
    }
    for (let i = 0; i < D; i++) {
      const xi = seq[offset + i];
      if (xi === 0) continue;
      const row = w_ih[i];
      for (let j = 0; j < H3; j++) gIh[j] += xi * row[j];
    }
    for (let i = 0; i < H; i++) {
      const hi = h[i];
      if (hi === 0) continue;
      const row = w_hh[i];
      for (let j = 0; j < H3; j++) gHh[j] += hi * row[j];
    }
    for (let j = 0; j < H; j++) {
      const r = sigmoid(gIh[j] + gHh[j]);
      const z = sigmoid(gIh[H + j] + gHh[H + j]);
      const n = Math.tanh(gIh[H2 + j] + r * gHh[H2 + j]);
      const hj = (1 - z) * n + z * h[j];
      h[j] = hj;
      hSum[j] += hj;
      if (hj > hMax[j]) hMax[j] = hj;
    }
  }

  const pooled = new Array<number>(3 * H + 1);
  for (let j = 0; j < H; j++) {
    pooled[j] = h[j];
    pooled[H + j] = hSum[j] / steps;
    pooled[H2 + j] = hMax[j];
  }
  pooled[H3] = dur;
```

- **What it does:** Executes the trained PyTorch `nn.GRU` dynamic FSL classifier (`assets/models/fsl-seq.json`, 20 labels, 12 frames, `H=64`) entirely in JavaScript with zero WASM/ONNX/TFLite runtime bloat.
- **How it works:** Allocates reusable `Float64Array` gate buffers (`r, z, n` in PyTorch gate order), skips zero inputs (important for single-hand frames where the 34-float second-hand block is all zeros), pools `[last, mean, max, duration]`, and feeds the classification MLP head.
- **Why it's designed this way:** Benchmarks at **`0.034 ms/frame`** engine throughput while matching PyTorch outputs identically.

### 5.7 Margin-Weighted Prediction Smoothing (`WeightedPredictionSmoother`)
File: `src/recognition/temporal-engine.ts` (L114–L172)

```ts
export class WeightedPredictionSmoother {
  private window: { label: string | null; weight: number; rawConf: number }[] = [];
  private size: number;
  private current: string | null = null;

  constructor(size = 6) {
    this.size = size;
  }

  push(
    label: string | null,
    confidence: number,
    margin = 1,
  ): { label: string | null; confidence: number } {
    const marginScale = 0.72 + 0.28 * Math.min(1, Math.max(0, margin) * 3);
    const weight = label ? Math.max(0.1, confidence) * marginScale : 0.32;
    this.window.push({ label, weight, rawConf: label ? confidence : 0 });
    if (this.window.length > this.size) this.window.shift();

    const scores = new Map<string, { total: number; confSum: number; count: number }>();
    let totalWeight = 0;
    for (const entry of this.window) {
      totalWeight += entry.weight;
      if (!entry.label) continue;
      const prev = scores.get(entry.label) ?? { total: 0, confSum: 0, count: 0 };
      prev.total += entry.weight;
      prev.confSum += entry.rawConf;
      prev.count += 1;
      scores.set(entry.label, prev);
    }

    let bestLabel: string | null = null;
    let bestScore = 0;
    let bestCount = 0;
    scores.forEach((v, k) => {
      // Hysteresis bonus (+15%) for the active label stabilizes boundary frames.
      const adj = k === this.current ? v.total * 1.15 : v.total;
      if (adj > bestScore) {
        bestScore = adj;
        bestLabel = k;
        bestCount = v.count;
      }
    });

    const minFrames = Math.max(2, Math.ceil(this.size * 0.45));
    if (bestLabel && bestCount >= minFrames && bestScore / (totalWeight || 1) >= 0.48) {
      this.current = bestLabel;
      const raw = scores.get(bestLabel)!;
      return { label: bestLabel, confidence: Math.min(1, raw.confSum / raw.count) };
    }
    this.current = null;
    return { label: null, confidence: 0 };
  }
```

- **What it does:** Stabilizes frame-by-frame static predictions without adding sluggish hold lag.
- **How it works:** Weights each observation by `confidence × marginScale` (down-weighting ambiguous ties where top-1 and top-2 probabilities are close), applies a `+15%` hysteresis bonus to the current winner, and requires at least `minFrames` occurrences and `48%` weighted vote share before emitting.
- **Why it's designed this way:** Eliminates rapid flickering between visually similar FSL letters (`M`/`N`, `A`/`S`, `U`/`V`) while letting deliberate sign changes switch swiftly.

### 5.8 Adaptive Web Worker MediaPipe Tracker (`WebGpuHandTracker` — Chronological Pool Dispatch)
File: `src/recognition/web-gpu-tracker.ts` (L830–L868)

```ts
        if (!bitmap || disposed || slot.disposed) {
          bitmap?.close();
          slot.busy = false;
          return null;
        }

        const seq = ++reqSeq;
        const captureTs = nextMonotonicTs(timestampMs ?? performance.now());
        const res = await slot.detect(seq, bitmap, captureTs);
        bitmap = null;
        if (!res) return null;

        observeSample(res.inferMs, res.observations.length);

        // Enforce strict chronological output across parallel workers.
        if (res.id <= lastDeliveredSeq) {
          return null;
        }
        lastDeliveredSeq = res.id;
        return {
          observations: res.observations,
          inferMs: res.inferMs,
          captureTs: res.captureTs,
          seq: res.id,
        };
      } catch {
        bitmap?.close();
        if (!slot.disposed) slot.busy = false;
        return null;
      }
    },
```

- **What it does:** Executes MediaPipe `HandLandmarker` off the browser main thread with adaptive fallback from `WebGL2 GPU (Worker)` to a parallel `WASM XNNPACK ×2..3` worker pool when ANGLE D3D11 stalls 2-hand frames.
- **How it works:** Transfers `ImageBitmap` zero-copy to worker slots, tags each request with a monotonically increasing `seq` and `captureTs`, feeds rolling latency metrics to `observeSample()`, and drops any out-of-order late response (`res.id <= lastDeliveredSeq`).
- **Why it's designed this way:** Lifted real Chrome 2-hand inference from **`< 9 FPS` (`7.8 fps`) to `25.0 Infer FPS`** (`26.4 FPS` 1-hand, `144 FPS` UI) while keeping temporal timestamps strictly chronological.

### 5.9 Native Android GPU-Cached MediaPipe Initializer (`createLandmarker`)
File: `modules/visualingo-hand-tracker/android/src/main/java/com/visualingo/handtracker/HandTrackerView.kt` (L342–L385)

```kotlin
  private fun createLandmarker(numHands: Int, tryGpu: Boolean): Pair<HandLandmarker, String>? {
    val delegates = if (tryGpu) {
      listOf(Delegate.GPU to "GPU", Delegate.CPU to "CPU")
    } else {
      listOf(Delegate.CPU to "CPU")
    }

    var firstErr: Throwable? = null
    for ((delegate, label) in delegates) {
      try {
        val baseOptionsBuilder = BaseOptions.builder()
          .setModelAssetPath(MODEL_ASSET_PATH)
          .setDelegate(delegate)
        if (delegate == Delegate.GPU) {
          val gpuCacheDir = File(context.applicationContext.codeCacheDir, "mp_gpu_cache").apply {
            mkdirs()
          }
          val gpuOptions = BaseOptions.DelegateOptions.GpuOptions.builder()
            .setCachedKernelPath(gpuCacheDir.absolutePath)
            .setSerializedModelDir(gpuCacheDir.absolutePath)
            .setModelToken("visualingo_hand_landmarker_v1_h$numHands")
            .build()
          baseOptionsBuilder.setDelegateOptions(gpuOptions)
        }
        val baseOptions = baseOptionsBuilder.build()

        val options = HandLandmarker.HandLandmarkerOptions.builder()
          .setBaseOptions(baseOptions)
          .setRunningMode(RunningMode.LIVE_STREAM)
          .setNumHands(numHands)
          .setMinHandDetectionConfidence(0.50f)
          .setMinHandPresenceConfidence(0.40f)
          .setMinTrackingConfidence(0.35f)
          .setResultListener { result, inputImage ->
            onLandmarkerResult(result, inputImage)
          }
          .setErrorListener { err ->
            onLandmarkerError(err)
          }
          .build()

        val instance = HandLandmarker.createFromOptions(context.applicationContext, options)
        val resolvedLabel = if (tryGpu && delegate != Delegate.GPU) "CPU (GPU err)" else label
        Log.i(TAG, "Initialized native HandLandmarker (delegate=$resolvedLabel, numHands=$numHands)")
```

- **What it does:** Initializes MediaPipe's native Android C++ `HandLandmarker` in asynchronous `LIVE_STREAM` mode with GPU shader caching and resilient CPU fallback.
- **How it works:** Configures `GpuOptions` to cache compiled OpenCL/GLES kernels in `codeCacheDir/mp_gpu_cache` keyed by hand count (`h1` / `h2`), tunes detection/presence/tracking thresholds (`0.50 / 0.40 / 0.35`) to reduce expensive ROI redetections on 2-hand signs, and falls back to `Delegate.CPU` transparently if a device lacks supported GPU libraries.
- **Why it's designed this way:** Cuts cold-start shader compilation stalls on repeat launches and delivers smooth native Android recognition without WebView overhead.

### 5.10 Few-Shot Custom Sign Matcher with Banded DTW (`staticSimilarity`, `dynamicSimilarity`)
File: `src/recognition/custom-signs.ts` (L258–L269, L310–L360)

```ts
export function staticSimilarity(a: number[], b: number[]): number {
  if (a.length !== CUSTOM_STATIC_DIM || b.length !== CUSTOM_STATIC_DIM) return 0;
  const cos = Math.max(0, cosineSlice(a, 0, b, 0, CUSTOM_STATIC_DIM));
  let sq = 0;
  for (let i = 0; i < CUSTOM_STATIC_DIM; i++) {
    const d = a[i] - b[i];
    sq += d * d;
  }
  const rms = Math.sqrt(sq / CUSTOM_STATIC_DIM);
  const distSim = Math.exp(-rms * 3.0);
  return Math.max(0, Math.min(1, 0.65 * cos + 0.35 * distSim));
}
```

```ts
  // Hand-count compatibility gate: prevent 1-hand and 2-hand signs from colliding
  const fracA = twoHandFraction(seqA, stepsA);
  const fracB = twoHandFraction(seqB, stepsB);
  const handDiff = Math.abs(fracA - fracB);
  if (handDiff > 0.65) return 0;
  const handFactor = handDiff > 0.35 ? 0.78 : 1;

  // Sakoe-Chiba banded DTW (cost = 1 - framePairSimilarity)
  const band = Math.max(DTW_BAND, Math.abs(stepsA - stepsB));
  const INF = 1e9;
  const dpCost: number[][] = Array.from({ length: stepsA }, () => new Array<number>(stepsB).fill(INF));
  const dpLen: number[][] = Array.from({ length: stepsA }, () => new Array<number>(stepsB).fill(1));
```

- **What it does:** Scores admin-trained custom signs on-device against 1–5 recorded landmark prototypes with zero retraining or app redeployment.
- **How it works:** Static signs blend cosine direction (`65%`) with exponential RMS distance (`35%`). Dynamic signs gate out 1-hand vs. 2-hand mismatches (`handDiff > 0.65 → 0`) and align trajectories with Sakoe-Chiba banded Dynamic Time Warping (`DTW_BAND = 2`).
- **Why it's designed this way:** Lets educators add custom classroom vocabulary instantly in Admin Studio while tolerating natural signing speed variation and preserving user privacy (zero video stored).

### 5.11 Mode-Isolated Translation Decoder (`translateSignSequence`)
File: `src/translation/sign-to-english.ts` (L107–L140)

```ts
export function translateSignSequence(
  language: SignLanguage,
  tokens: RecognizedToken[],
  mode: TranslatorMode = 'phrase',
): TranslationOutput {
  if (tokens.length === 0) {
    return { kind: 'empty', filipino: '', english: '' };
  }

  const ids = tokens.map((t) => t.id);
  const filOf = (tok: RecognizedToken) =>
    tok.filipino ?? findVocabById(language, tok.id)?.filipino ?? tok.english;

  // --- Alphabet Mode or pure fingerspelling in Mixed/Static mode ---
  if (mode === 'alphabet' || ((mode === 'static' || mode === 'mixed') && ids.every(isAlphabetLabel))) {
    const letters = ids.filter(isAlphabetLabel);
    if (letters.length === 0) return { kind: 'empty', filipino: '', english: '' };
    const spelled = letters.join('');
    return {
      kind: 'fingerspell',
      filipino: spelled,
      english: spelled,
      grammarNote:
        letters.length === 1
          ? `Fingerspelled letter ${letters[0]}.`
          : 'Fingerspelled letters combined into text.',
    };
  }
```

- **What it does:** Converts committed recognition tokens into readable Filipino/English output without letting stray letters hijack words or forcing incomplete phrases into guesses.
- **How it works:** Combines pure fingerspelling streams in `alphabet`/`static`/`mixed` modes, resolves curated FSL phrase matches and prefix expectations in `phrase` mode, and attaches concise bilingual glosses and grammar notes.
- **Why it's designed this way:** Ensures deterministic, trustworthy translation behavior aligned with the active recognition mode.

### 5.12 Illustrated Hand-Overlay Geometry Engine (`computeHandScale`, `taperedCapsuleSvgPath`)
File: `src/components/hand-overlay-geometry.ts` (L243–L302)

```ts
export function computeHandScale(frames: SignDemoFrame[], which: 'a' | 'b'): number {
  const scales: number[] = [];
  for (const frame of frames) {
    const pts = which === 'a' ? frame.a : frame.b;
    if (!pts || pts.length < 18) continue;
    const d = (i: number, j: number) =>
      Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
    const palmLen = Math.max(d(0, 5), d(0, 9), d(0, 13), d(0, 17));
    const knuckle = d(5, 17);
    const s = Math.max(palmLen, knuckle * 1.2);
    if (Number.isFinite(s) && s > 0) scales.push(s);
  }
  if (scales.length === 0) return 0.34;
  scales.sort((a, b) => a - b);
  const idx =
    scales.length <= 2
      ? Math.floor(scales.length / 2)
      : Math.min(scales.length - 1, Math.floor(scales.length * 0.75));
  return clamp(scales[idx], 0.085, 0.62);
}

export function taperedCapsuleSvgPath(p1: Vec2, p2: Vec2, r1Input: number, r2Input: number): string {
  const r1 = Math.max(0.5, r1Input);
  const r2 = Math.max(0.5, r2Input);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const d = Math.hypot(dx, dy);

  if (d <= Math.abs(r1 - r2) + 0.05) {
    const c = r1 >= r2 ? p1 : p2;
    const r = Math.max(r1, r2);
    return `M ${fmt(c.x - r)} ${fmt(c.y)} A ${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(c.x + r)} ${fmt(c.y)} A ${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(c.x - r)} ${fmt(c.y)} Z`;
  }
```

- **What it does:** Powers the anatomical illustrated hand overlay shared between Web SVG (`HandOverlayStage.web.tsx`) and Native RN `<View>` (`HandOverlayStage.tsx`) demonstration previews.
- **How it works:** Takes the 75th-percentile palm scale across all frames so rotating side-profile signs (`C`, `O`, `family`) never collapse finger thickness, and renders exact tangent-circle tapered phalanges with a closed-circle fallback when foreshortened joints overlap (`d <= |r1 - r2|`).
- **Why it's designed this way:** Replaces thin stick-figure previews with unmistakably human, readable hands across all 57 bundled FSL demos with **zero new native dependencies** (no `react-native-svg` rebuild required).

### 5.13 Timezone-Safe Calendar Streak Engine (`nextStreak`, `effectiveStreak`)
File: `src/lib/dates.ts` (L26–L38)

```ts
export function nextStreak(current: number, lastActive: string | null, today: string): number {
  if (!lastActive) return 1;
  const gap = daysBetween(lastActive, today);
  if (gap <= 0) return Math.max(current, 1);
  if (gap === 1) return current + 1;
  return 1;
}

export function effectiveStreak(current: number, lastActive: string | null, today = toLocalDateString()): number {
  if (!lastActive) return 0;
  return daysBetween(lastActive, today) <= 1 ? current : 0;
}
```

- **What it does:** Calculates and displays learner streaks strictly in the user's local calendar day (`YYYY-MM-DD`).
- **How it works:** Uses local year/month/day arithmetic without UTC string slicing so completing a quiz on consecutive local days always increments the streak, and skipping a full calendar day resets `effectiveStreak()` to `0`.
- **Why it's designed this way:** Mirrors the server `record_quiz_attempt()` streak math identically between guest mode and synced Supabase accounts.

### 5.14 Safe URL Validator & Universal Media Embedder (`isSafeHttpUrl`, `resolveEmbed`)
File: `src/lib/embeds.ts` (L56–L84)

```ts
export function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function resolveEmbed(url: string, hint?: ResourceType): ParsedEmbed {
  const yt = extractYouTubeId(url);
  if (yt) {
    return {
      kind: 'youtube',
      embedUrl: `https://www.youtube-nocookie.com/embed/${yt}?rel=0&playsinline=1`,
      thumbnailUrl: `https://img.youtube.com/vi/${yt}/hqdefault.jpg`,
    };
  }
```

- **What it does:** Blocks unsafe URI schemes (`javascript:`, `data:`, `file:`) across resource links and embeds while upgrading YouTube URLs to privacy-enhanced `youtube-nocookie.com` embeds with inline playback and thumbnails.
- **How it works:** Parses URLs strictly via `new URL()`, checking `http:`/`https:` before extracting YouTube/Vimeo/Drive IDs or extension hints (`.mp4`, `.pdf`, `.png`).
- **Why it's designed this way:** Prevents XSS/open-redirect URLs in admin-curated links and embedded media frames.

### 5.15 Granular Role & Permission Resolver (`resolvePermissions`, `getAllowedAdminTabs`)
File: `src/lib/permissions.ts` (L128–L187)

```ts
export function resolvePermissions(
  profile: PermissionProfileLike | null | undefined,
): AccountPermissions {
  if (!profile) return { ...EMPTY_PERMISSIONS };
  if (profile.is_app_manager) return { ...ALL_PERMISSIONS };

  const raw = profile.permissions;
  const legacyAdmin = Boolean(profile.is_admin);

  return {
    manage_resources:
      raw && typeof raw.manage_resources === 'boolean' ? raw.manage_resources : legacyAdmin,
    manage_categories:
      raw && typeof raw.manage_categories === 'boolean' ? raw.manage_categories : legacyAdmin,
    manage_lessons:
      raw && typeof raw.manage_lessons === 'boolean' ? raw.manage_lessons : legacyAdmin,
    manage_builtin_signs:
      raw && typeof raw.manage_builtin_signs === 'boolean'
        ? raw.manage_builtin_signs
        : legacyAdmin,
    manage_custom_signs:
      raw && typeof raw.manage_custom_signs === 'boolean' ? raw.manage_custom_signs : legacyAdmin,
  };
}
```

- **What it does:** Mirrors PostgreSQL `public.has_permission()` on the client to drive Admin Studio tab visibility and role labels (`App Manager`, `Admin`, `Staff`, `Learner`).
- **How it works:** Grants full permissions to `is_app_manager`, respects explicit boolean overrides inside `profile.permissions`, and falls back cleanly to legacy `profile.is_admin` for unset keys.
- **Why it's designed this way:** Provides instant UX filtering while Supabase RLS enforces the exact same rule authoritatively on the server.

### 5.16 Personal Account Validation & Password Strength Meter (`validatePasswordChange`, `evaluatePasswordStrength`)
File: `src/lib/account.ts` (L56–L124)

```ts
export function validatePasswordChange(input: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  requireCurrent?: boolean;
}): { ok: true } | { ok: false; error: string } {
  const requireCurrent = input.requireCurrent !== false;
  if (requireCurrent && !input.currentPassword) {
    return { ok: false, error: 'Enter your current password.' };
  }
  if (input.newPassword.length < 6) {
    return { ok: false, error: 'New password must be at least 6 characters.' };
  }
  if (input.newPassword.length > 128) {
    return { ok: false, error: 'New password must be 128 characters or fewer.' };
  }
  if (requireCurrent && input.newPassword === input.currentPassword) {
    return { ok: false, error: 'New password must be different from your current password.' };
  }
  if (input.newPassword !== input.confirmPassword) {
    return { ok: false, error: 'New passwords do not match.' };
  }
  return { ok: true };
}
```

- **What it does:** Validates personal account password updates, email changes, and display names purely before issuing Supabase Auth requests.
- **How it works:** Checks current-password presence, enforces `6–128` char bounds, blocks reusing the current password, confirms exact match, and pairs with `evaluatePasswordStrength()` (`0–4` score from length, mixed case, digits, symbols).
- **Why it's designed this way:** Keeps `/account` validation instant, accessible, and directly unit-testable in Node (`scripts/test-core.ts`).

### 5.17 Hardened Profile Trigger & Self-Service Account RPCs (`protect_profile_columns`, `reset_own_progress`, `delete_own_account`)
Files: `supabase/migrations/20261210000000_app_manager_permissions.sql` (L65–L98) and `supabase/migrations/20261219000000_personal_account_management.sql` (L11–L70)

```sql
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
```

- **What it does:** Lets authenticated users safely reset their own learning history or permanently delete their account without weakening column-level triggers or exposing the `service_role` key to clients.
- **How it works:** Pins `search_path`, scopes every mutation strictly to `auth.uid()`, flips the transaction-local `visualingo.internal` flag only for the profile stat reset, and blocks self-deletion of DB-only `is_app_manager` accounts before cascading `auth.users` removal.
- **Why it's designed this way:** Eliminates the need for a separate Node/serverless delete endpoint while maintaining strict least-privilege PostgreSQL security.

### 5.18 Automated Android JDK Resolution & Release APK Pipeline (`resolveJavaHome`)
File: `scripts/java-env.mjs` (L137–L180)

```js
export function resolveJavaHome({ requireAndroidCompatible = false } = {}) {
  const rawEnv = process.env.JAVA_HOME?.trim() || '';
  const envHome = normalizeJavaHome(rawEnv);

  if (envHome) {
    const envMajor = readJdkMajorVersion(envHome);
    if (!requireAndroidCompatible || isAndroidCompatibleJdk(envMajor)) {
      const overridden = envHome !== rawEnv;
      return {
        javaHome: envHome,
        major: envMajor,
        overridden,
        reason: overridden ? 'stripped trailing bin/invalid formatting from JAVA_HOME' : null,
      };
    }
  }

  const candidates = collectCandidateJavaHomes()
    .map((javaHome) => ({
      javaHome,
      major: readJdkMajorVersion(javaHome),
    }))
    .filter((item) => !requireAndroidCompatible || isAndroidCompatibleJdk(item.major))
    .sort((a, b) => scoreJavaCandidate(b.javaHome, b.major) - scoreJavaCandidate(a.javaHome, a.major));
```

- **What it does:** Guarantees reproducible signed Android Gradle release builds even when a developer's global `JAVA_HOME` points to an unsupported JDK (e.g., JDK 25).
- **How it works:** Strips accidental `\bin` suffixes, validates JDK major versions against `17–21`, scores Android Studio JBR / Adoptium / Microsoft JDK installations, prepends the selected JDK to `PATH`, injects gitignored `credentials/` signing variables, invokes `gradlew assembleRelease`, and verifies the APK via `apksigner verify`.
- **Why it's designed this way:** Prevents cryptic Gradle/AGP bytecode failures across Windows, macOS, and Linux developer workstations.

---

## 6. Verification Summary, Performance Benchmarks & Release APK Artifact

### 6.1 Automated Test & Audit Results

| Verification Check | Result | Observed Details |
| --- | --- | --- |
| `npm run typecheck` | **PASS (exit 0)** | `tsc --noEmit` — 0 TypeScript errors across all app, recognition, preview, account, and admin modules |
| `npm run lint` | **PASS (exit 0)** | `expo lint` (React Compiler enabled) — 0 errors, 0 warnings |
| `npm run test:core` | **PASS (exit 0)** | Streak math, embeds, `landmarks_v1`, `seq_v1`, `sequence_v1_timed`, MLP & GRU Python ↔ TS parity, modes, built-in sign toggles, App Manager permissions, all **57 bundled FSL hand-overlay demos**, and `src/lib/account.ts` helpers |
| `npm run test:recognition` | **PASS (15/15)** | Scenarios 1–15 passed (`0.0%` false-positive rate, Mixed arbitration, Static shift tolerance, Dynamic static suppression, live mode switch buffer reset, entry grace, mirror invariance); **`0.034 ms/frame (~29,668 fps ceiling)`** over 1,000 dual-hand frames |
| `ml pytest` (`ml/tests`) | **PASS (17/17)** | Python feature, sequence, GRU, quality auditor, and synthetic pipeline tests passed (`68.23s`; no Python files edited after) |
| `npm run build:web` | **PASS (exit 0)** | `expo export -p web` — `1048` modules exported cleanly to `dist/` (including `/account`) |
| **Live Chrome E2E Web Tracker Benchmark** | **PASS (exit 0)** | Adaptive `WebGL2 GPU (Worker)` → `WASM XNNPACK ×3` pool: **`25.0 Infer FPS`** (2-hand moving) / **`26.4 Infer FPS`** (1-hand static), `144 FPS` UI (`maxRafGap=14ms`) vs. `< 9 FPS` (`7.8 fps`) baseline |
| **Headless Chrome Layout & Visual Audit** | **PASS (exit 0)** | Verified `1280×800`, `390×844`, and `360×780` across `/`, `/practice` (`Recognize`, `Lookup`, `Practice Workspace`), `/resources`, `/progress`, `/settings`, `/account`, `/admin`, Lessons (`H, J, L, O, S`), and Sign Guide 2-hand overlays (`scrollWidth === innerWidth`, `overflowingControls: []`, all 5 tab labels unclipped, `0` console/runtime errors) |
| `npx expo-doctor` | **19/20 passed** | 1 pre-existing warning check for minor/patch SDK 58 version drift (left untouched to avoid unrequested dependency churn) |

### 6.2 Signed Android Release APK Artifact

| Artifact Property | Verified Value |
| --- | --- |
| **Output Path** | `android/app/build/outputs/apk/release/app-release.apk` |
| **Build Command** | `npm run android:release` (Gradle `assembleRelease` · universal multi-ABI) |
| **JDK Resolved** | JDK `21` (`C:\Program Files\Android\Android Studio\jbr`, overriding global JDK `25`) |
| **SDK / Toolchain** | `minSdkVersion: 28` · `targetSdkVersion: 36` · `compileSdk: 37` · `buildTools: 37.0.0` · `NDK: 27.1.12297006` · `Kotlin: 2.2.10` |
| **File Size** | **`217,362,971` bytes (`207.29 MB`)** — universal multi-ABI APK (use `npm run android:release:arm64` for a smaller single-ABI phone build) |
| **Build Timestamp** | `2026-12-19 09:51:30 +08:00` (`BUILD SUCCESSFUL in 5m 12s`) — includes latest avatar-removal, auth password toggle, sign-up verification notice, and Android embedded video fixes |
| **Signing Keystore** | `credentials/visualingo-release.jks` (alias `visualingo-release`, gitignored) |
| **`apksigner verify`** | **PASS (`Verifies`)** — APK Signature Scheme v2: **`true`** (v1/v3/v3.1/v3.2/v4: `false`) |

### 6.3 Required Supabase Setup Checklist for Production

1. Apply all migrations in order in **Supabase Dashboard → SQL Editor** (especially `20261210000000_app_manager_permissions.sql` and `20261219000000_personal_account_management.sql` for granular admin permissions, `reset_own_progress()`, and `delete_own_account()`).
2. Promote your operator account to App Manager directly in SQL (never via client API):
   ```sql
   update public.profiles
   set is_app_manager = true, is_admin = true
   where id = (select id from auth.users where email = 'you@example.com');
   ```
3. Configure **Authentication → URL Configuration** (`Site URL` + redirect URLs for `/auth-callback`, `/reset-password`, `visualingo://auth-callback`, `visualingo://reset-password`) and paste the 7 templates from [`supabase/email-templates/`](../supabase/email-templates/).
4. Back up the gitignored `credentials/` folder offline so future APK updates preserve the same signing certificate.
