<a id="readme-top"></a>

[![Contributors][contributors-shield]][contributors-url]
[![Forks][forks-shield]][forks-url]
[![Stargazers][stars-shield]][stars-url]
[![Issues][issues-shield]][issues-url]
[![MIT License][license-shield]][license-url]

<br />
<div align="center">
  <a href="https://github.com/HighOnKohi/VisuaLingo">
    <img src="assets/images/logo.png" alt="VisuaLingo Logo" width="88" height="88" />
  </a>

  <h3 align="center">VisuaLingo</h3>

  <p align="center">
    <strong>Duolingo-Style Filipino Sign Language (FSL) Learning Application</strong>
    <br />
    Learn Filipino Sign Language (FSL) with structured units, on-device MediaPipe hand recognition, interactive quizzes, daily streaks, and an Admin Studio for embeddable learning resources and custom signs.
    <br />
    <a href="docs/ARCHITECTURE.md"><strong>Explore the docs »</strong></a>
    <br />
    <br />
    <a href="#getting-started">Quick Start</a>
    ·
    <a href="https://github.com/HighOnKohi/VisuaLingo/issues/new?labels=bug">Report Bug</a>
    ·
    <a href="https://github.com/HighOnKohi/VisuaLingo/issues/new?labels=enhancement">Request Feature</a>
  </p>
</div>

<details>
  <summary>Table of Contents</summary>
  <ol>
    <li>
      <a href="#about-the-project">About The Project</a>
      <ul>
        <li><a href="#key-capabilities">Key Capabilities</a></li>
        <li><a href="#built-with">Built With</a></li>
      </ul>
    </li>
    <li><a href="#project-structure">Project Structure</a></li>
    <li>
      <a href="#getting-started">Getting Started</a>
      <ul>
        <li><a href="#prerequisites">Prerequisites</a></li>
        <li><a href="#installation">Installation</a></li>
        <li><a href="#environment-variables">Environment Variables</a></li>
        <li><a href="#database-migrations">Database Migrations</a></li>
      </ul>
    </li>
    <li>
      <a href="#usage">Usage</a>
      <ul>
        <li><a href="#app-screens">App Screens</a></li>
        <li><a href="#scripts">Scripts</a></li>
        <li><a href="#training-custom-ml-models">Training Custom ML Models</a></li>
        <li><a href="#documentation">Documentation</a></li>
      </ul>
    </li>
    <li><a href="#roadmap">Roadmap</a></li>
    <li><a href="#contributing">Contributing</a></li>
    <li><a href="#license">License</a></li>
    <li><a href="#contact">Contact</a></li>
    <li><a href="#acknowledgments">Acknowledgments</a></li>
  </ol>
</details>

---

## About The Project

VisuaLingo makes learning **Filipino Sign Language (FSL)** interactive and accessible through bite-sized units (**Alphabet**, **Numbers**, **Words**, **Phrases**), real-time camera hand-sign practice, post-lesson quizzes, daily streak tracking, and an instructor-curated library of embedded sign language media.

The repository ships a unified **Expo / React Native** codebase targeting **Web SPA (Vercel)**, **Android**, and **iOS**, backed by **Supabase** (PostgreSQL, Auth, Row Level Security, atomic RPCs) with an automatic **offline Guest Mode** fallback, plus an offline **Python + MediaPipe + scikit-learn** ML training pipeline whose compact JSON models run **100% on-device / in-browser**.

### Key Capabilities

#### Learner Experience (Android, iOS, Web)
- **Structured FSL learning path:** Duolingo-inspired winding lesson path organized across **Alphabet**, **Numbers**, **Words**, and **Phrases** units with category filters, daily XP progress bar, and animated 21-point hand skeleton demonstrations.
- **Interactive sign walkthroughs:** Step-by-step handshape instruction cards (`/lesson/[id]`) with embedded demo media (YouTube, direct videos, GIFs, images) and optional live camera practice right inside the lesson.
- **On-device camera hand recognition:** Live camera stream (`HandScanner` + `'use dom'` `HandScannerDom`) powered by MediaPipe `HandLandmarker` 21-point skeleton overlay, front/back camera flip, 6-frame majority-vote smoothing (`PredictionSmoother`), 750 ms hold-to-confirm target recognition, and a built-in geometric starter recognizer covering 16+ static handshapes (`A`, `B`, `D`, `F`, `I`, `L`, `S`, `U`, `V`, `W`, `Y`, `1`–`9`, `i-love-you`) before custom models are trained.
- **Post-lesson quizzes with graceful camera fallback:** Every lesson concludes with an interactive quiz (`/quiz/[id]`, `quiz-engine.ts`) blending multiple-choice questions and live camera *"Sign it!"* challenges—with a one-tap multiple-choice fallback when no camera is available or for motion signs (`recognizable: false` such as `J`, `Z`, and multi-step phrases).
- **Streaks, XP & progress analytics:** Timezone-safe (`YYYY-MM-DD`, `dates.ts`) daily streaks, longest streak, total XP, 7-day activity bar, 12-week activity heatmap, per-unit mastery progress bars, and recent quiz attempt history.
- **Universal embedded resource library:** Searchable, category-filtered library (`/(tabs)/resources` & `/resource/[id]`) displaying YouTube, Vimeo, Google Drive, direct video, image, PDF, and article links natively via `ResourceEmbed` with an **"Open externally"** fallback (`expo-web-browser`).
- **Works immediately offline (Guest Mode):** Runs out of the box with zero backend keys using the bundled curriculum (`src/content/curriculum.ts`) and `AsyncStorage` (`local-store.ts`), seamlessly switching to Supabase cloud sync when configured.

#### Admin Studio & Content Management
- **RLS-enforced instructor workspace:** Accessible via **Profile → Open Admin Studio** or **Resources → Manage** for accounts with `profiles.is_admin = true`, enforced server-side by PostgreSQL Row Level Security (`public.is_admin()`).
- **Smart resource ingestion & live embed preview:** Paste any validated `http(s):` URL and let `embeds.ts` auto-detect YouTube (privacy-enhanced `youtube-nocookie.com` embed + auto `hqdefault.jpg` thumbnail), Vimeo, Google Drive (`/view` → `/preview`), direct videos, images, and PDFs—complete with an in-form live embed preview before saving.
- **Custom categories & rich card customization:** Manage resource categories with custom names, slugs, Ionicons icons, and hex colors; customize resource cards with accent colors, tags, thumbnails, display mode (**Embed** vs. **External Link**), sort order, and featured/draft toggles.
- **Lesson sign media editor:** Attach demo media links (YouTube clips, videos, GIFs, or diagrams) to individual FSL lesson signs, refine written handshape instructions, and toggle camera recognizability.

#### Offline Python ML Pipeline & Security
- **Privacy-first, zero-server inference:** Camera frames never leave the device. Python (`ml/`) is used solely offline to collect webcam landmarks (`collect.py` / `collect_sequences.py`) or extract image/video datasets (`extract_from_images.py` / `extract_sequences_from_videos.py`), train compact static MLP (`train.py`) and dynamic GRU (`train_gru.py`) classifiers, and bundle them into `assets/models/fsl.json` and `assets/models/fsl-seq.json`.
- **Verified Python ↔ TypeScript parity:** Identical 63-float `landmarks_v1` vectors (handedness-mirrored, wrist-centered, scale-normalized from unmirrored camera frames) and `mlpForward()` inference across `ml/visualingo_ml/` and `src/recognition/recognizer.ts`, verified automatically by `npm run test:core`.
- **Tamper-resistant Supabase backend:** All 9 PostgreSQL tables enforce RLS; privileged profile columns (`is_admin`, `xp`, `current_streak`, `longest_streak`, `last_active_date`) are protected by the `protect_profile_columns` trigger, and all quiz scoring and streak math execute atomically inside the `SECURITY DEFINER` RPC `public.record_quiz_attempt()`.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

### Built With

* [![Expo][Expo-badge]][Expo-url]
* [![React Native][ReactNative-badge]][ReactNative-url]
* [![TypeScript][TypeScript-badge]][TypeScript-url]
* [![Supabase][Supabase-badge]][Supabase-url]
* [![MediaPipe][MediaPipe-badge]][MediaPipe-url]
* [![Python][Python-badge]][Python-url]
* [![scikit-learn][ScikitLearn-badge]][ScikitLearn-url]
* [![Vercel][Vercel-badge]][Vercel-url]

| Layer | Technology |
| --- | --- |
| Client framework | Expo SDK 58, React Native 0.88, React 19.3 (React Compiler), Expo Router 58 (`expo-router/js-tabs`, typed routes) |
| Language & styling | TypeScript 6 (`strict: true`), Duolingo-inspired adaptive light/dark theme (`src/constants/theme.ts`), `expo-glass-effect`, `expo-linear-gradient` |
| Camera, media & UI modules | `expo-camera`, `react-native-webview` / `@expo/dom-webview` (`'use dom'`), `expo-image`, `expo-haptics`, `expo-web-browser`, `@expo/vector-icons/Ionicons` |
| On-device ML inference | `@mediapipe/tasks-vision` (`HandLandmarker` WASM/WebGL), custom TypeScript `landmarksV1` + `mlpForward()` (`visualingo-mlp-v1`) + starter heuristic classifier |
| Offline ML training | Python 3.10+, MediaPipe Tasks (`hand_landmarker.task`), OpenCV, NumPy, pandas, scikit-learn (`MLPClassifier`), pytest |
| Backend & persistence | Supabase (PostgreSQL, Auth, Row Level Security, atomic `record_quiz_attempt()` RPC) + `AsyncStorage` offline Guest Mode fallback |
| Web hosting & mobile builds | Vercel static SPA export (`web.output: "single"` → `dist/` + `vercel.json` rewrites) & Expo EAS / CNG (`app.json`) |

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## Project Structure

```text
.
├── src/
│   ├── app/                     # Expo Router screens (typed routes)
│   │   ├── _layout.tsx          # SafeAreaProvider, AppProvider, ThemeProvider, root Stack
│   │   ├── auth.tsx             # Supabase email/password sign-in & sign-up modal
│   │   ├── (tabs)/              # 5-tab bar: index (Learn), practice (Camera), resources, progress, settings (Profile)
│   │   ├── lesson/[id].tsx      # Interactive sign walkthrough + embedded demo media + camera practice
│   │   ├── quiz/[id].tsx        # Post-lesson quiz (multiple choice + camera "Sign it!" + MC fallback)
│   │   ├── resource/[id].tsx    # Full in-app embedded resource viewer + external browser fallback
│   │   └── admin/index.tsx      # Admin Studio (Resources CRUD + preview, Categories CRUD, Lesson Media)
│   ├── components/              # Duolingo-style UI primitives (ui.tsx) & universal embedder (ResourceEmbed.tsx)
│   ├── constants/               # Design tokens & adaptive light/dark palette (theme.ts)
│   ├── content/                 # Single source of truth for FSL curriculum + default resources (curriculum.ts)
│   ├── context/                 # Global AppContext (auth, profile, language, lessons, progress, resources)
│   ├── hooks/                   # Theme hook (use-theme.ts)
│   ├── lib/                     # Data access & domain logic (supabase.ts, api.ts, local-store.ts, dates.ts, embeds.ts, quiz-engine.ts, types.ts)
│   └── recognition/             # On-device ML: HandScanner.tsx, NativeHandScanner.tsx, HandScannerDom.tsx, models.ts, recognizer.ts
├── assets/
│   ├── images/                  # App icon, adaptive Android icons, splash screen, favicon, in-app logo.png
│   └── models/                  # Bundled FSL static alphabet MLP (fsl.json) & dynamic GRU (fsl-seq.json) models
├── ml/                          # Offline Python + MediaPipe training pipeline
│   ├── visualingo_ml/           # features.py, landmarker.py, dataset.py, training.py, model_io.py
│   ├── collect.py               # Webcam landmark collector (mirrored preview, unmirrored features)
│   ├── extract_from_images.py   # Image-folder dataset -> landmarks CSV extractor
│   ├── train.py                 # Trains scikit-learn MLPClassifier & exports visualingo-mlp-v1 JSON (+ --install)
│   ├── predict_check.py         # Pure-NumPy forward pass verifier against CSV
│   └── tests/                   # Pytest suite (landmarks_v1 feature tests + synthetic end-to-end pipeline)
├── scripts/                     # Seed generator (generate-seed.ts) & core + Python<->TS ML parity tests (test-core.ts)
├── supabase/
│   ├── migrations/              # Initial SQL schema, triggers, RLS policies, atomic record_quiz_attempt() RPC
│   └── seed.sql                 # Auto-generated idempotent seed SQL (generated from src/content/curriculum.ts)
└── docs/                        # Deep-dive documentation (ARCHITECTURE, DATABASE, ML_PIPELINE, ADMIN_GUIDE, DEPLOYMENT)
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## Getting Started

### Prerequisites

- **Node.js 22+** and **npm**
- **Optional:**
  - A **Supabase** project ([supabase.com](https://supabase.com)) for authentication, cloud progress sync, and Admin Studio *(not required to run in offline Guest Mode)*
  - **Python 3.10+** for collecting sign landmarks, training custom FSL models in `ml/`, or running Python ↔ TypeScript parity tests
  - **Expo Go** or an **EAS development build** for testing camera recognition on physical iOS/Android devices
  - A **Vercel** account for deploying the HTTPS web SPA

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/HighOnKohi/VisuaLingo.git
   cd VisuaLingo
   ```
2. **Install dependencies**
   ```bash
   npm ci
   ```
3. ***(Optional)* Copy environment template** (skip this step to explore immediately in offline Guest Mode)
   ```bash
   cp .env.example .env
   ```
4. ***(Optional)* Apply database migration and seed** in the Supabase SQL Editor and promote your admin account (details below).
5. **Start the local development server**
   ```bash
   npm run web         # Start Expo Web dev server
   npm start           # Start Expo dev server (Android / iOS / Web)
   ```

### Environment Variables

Populate `.env` (for local runs) and **Vercel → Project Settings → Environment Variables** (or EAS env vars for mobile builds):

**Supabase (optional — leave unset to run in offline Guest Mode):**
- `EXPO_PUBLIC_SUPABASE_URL` — Supabase project URL
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` — Supabase anon/publishable key

**Optional MediaPipe self-hosting overrides (defaults to jsDelivr & Google Cloud Storage CDNs):**
- `EXPO_PUBLIC_MEDIAPIPE_BUNDLE_URL` — Custom path or URL to `vision_bundle.mjs` (e.g. `/mediapipe/vision_bundle.mjs`)
- `EXPO_PUBLIC_MEDIAPIPE_WASM_URL` — Custom path or URL to the MediaPipe WASM directory (e.g. `/mediapipe/wasm`)
- `EXPO_PUBLIC_HAND_LANDMARKER_MODEL_URL` — Custom path or URL to `hand_landmarker.task` (e.g. `/mediapipe/hand_landmarker.task`)

### Database Migrations

Run these SQL files in order in the **Supabase SQL Editor**:
1. `supabase/migrations/20261204000000_init.sql` — creates all 9 tables, triggers (`handle_new_user`, `protect_profile_columns`), `is_admin()`, RLS policies, role grants, and the atomic `record_quiz_attempt()` RPC
2. `supabase/migrations/20261206000000_grants.sql` — idempotent least-privilege `GRANT`s for `anon` and `authenticated` roles *(safe to re-run on existing projects)*
3. `supabase/migrations/20261207000000_custom_signs.sql` — creates the landmarks-only `public.custom_signs` table and RLS policies
4. `supabase/migrations/20261208000000_fsl_only.sql` — migrates existing rows/constraints to FSL-only
5. `supabase/seed.sql` — idempotently seeds FSL lessons and default resource categories *(regenerated from `src/content/curriculum.ts` via `npm run seed:generate`)*

To promote a signed-up account to administrator (unlocking **Admin Studio**):
```sql
update public.profiles
set is_admin = true
where id = (select id from auth.users where email = 'you@example.com');
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## Usage

### App Screens

| Screen / Workspace | Route | Capabilities |
| --- | --- | --- |
| **Learn** | `/(tabs)` | Winding Duolingo-style unit path (`Alphabet`, `Numbers`, `Words`, `Phrases`), daily XP progress bar, category filters, and FSL curriculum progress |
| **Camera Practice** | `/(tabs)/practice` | Live MediaPipe hand-landmark skeleton overlay with Sign → EN, EN → Sign, and target hold-to-confirm practice |
| **Lessons & Quizzes** | `/lesson/[id]`, `/quiz/[id]` | Interactive sign instruction cards with embedded demo media, live camera practice, and mixed multiple-choice + *"Sign it!"* quizzes |
| **Resources** | `/(tabs)/resources`, `/resource/[id]` | Searchable, category-filtered library of embedded YouTube, Vimeo, Drive, video, image, PDF, and article resources |
| **Progress** | `/(tabs)/progress` | Current & longest streak, total XP, 7-day strip, 12-week activity heatmap, per-unit mastery bars, and quiz attempt history |
| **Profile & Settings** | `/(tabs)/settings`, `/auth` | Active FSL status, daily XP goal, camera quiz toggle, Supabase Auth modal, and Admin Studio entry |
| **Admin Studio** | `/admin` (`is_admin = true`) | Resources CRUD with live embed preview, custom Categories CRUD, and per-sign Lesson Media editor |

### Scripts

| Command | Description |
| --- | --- |
| `npm start` | Start Expo dev server |
| `npm run web` | Start Expo Web dev server |
| `npm run android` / `npm run ios` | Launch local native dev build on Android or iOS |
| `npm run build:web` | Export production Vercel static SPA web bundle to `dist/` |
| `npm run typecheck` | Run TypeScript strict typecheck (`tsc --noEmit`) |
| `npm run lint` | Run ESLint (`expo lint`, including React Compiler rules) |
| `npm run test:core` | Run Node core tests (streaks, embeds, and Python ↔ TypeScript ML parity) |
| `npm run seed:generate` | Regenerate `supabase/seed.sql` from `src/content/curriculum.ts` |
| `npx expo-doctor` | Run Expo SDK & dependency health diagnostics |
| `ml/.venv/bin/python -m pytest ml/tests -q` | Run Python ML pipeline unit & synthetic end-to-end tests |

### Training Custom ML Models

VisuaLingo ships with pre-trained FSL alphabet (`assets/models/fsl.json`) and FSL dynamic (`assets/models/fsl-seq.json`) models plus a built-in geometric starter recognizer. To train and install updated FSL models with full Python ↔ TypeScript parity:

```bash
# 1. Set up the offline Python environment
cd ml
python3 -m venv .venv
source .venv/bin/activate        # Windows PowerShell: .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
pytest -q

# 2. Collect webcam landmarks (FSL; press SPACE to record, Q/ESC to quit)
python collect.py --language fsl --label A --samples 200

#    Or extract landmarks from an image-folder dataset
python extract_from_images.py --language fsl --root /path/to/fsl_alphabet --max-per-class 300

# 3. Train, export, and install into assets/models/fsl.json
python train.py --language fsl --install

# 4. Verify pure-NumPy & cross-language Python <-> TypeScript parity
python predict_check.py --model models/fsl.json
cd ..
npm run test:core
```

See [`ml/README.md`](ml/README.md) and [`docs/ML_PIPELINE.md`](docs/ML_PIPELINE.md) for all CLI flags and the `landmarks_v1` / `visualingo-mlp-v1` contracts.

### Documentation

- [Architecture Guide](docs/ARCHITECTURE.md) — system diagrams, Expo Router tree, offline vs. Supabase data flow, and MediaPipe `'use dom'` bridge
- [Database & Supabase Reference](docs/DATABASE.md) — 9-table ER diagram, RLS policy matrix, triggers, atomic `record_quiz_attempt()` RPC, and seed workflow
- [ML Pipeline Guide](docs/ML_PIPELINE.md) — `landmarks_v1` feature contract, `visualingo-mlp-v1` JSON format, data collection, and model training workflow
- [Admin Studio Guide](docs/ADMIN_GUIDE.md) — uploading, categorizing, customizing, previewing, and embedding resources and lesson demo media
- [Deployment Guide](docs/DEPLOYMENT.md) — Supabase setup, Vercel web SPA deployment, EAS iOS/Android builds, and optional MediaPipe self-hosting
- [ML Package README](ml/README.md) — Python environment setup, dataset tips, and full CLI options for `ml/`
- [Contributing Guide](CONTRIBUTING.md) — local setup, editing curriculum/seeds, and pre-PR verification checklist
- [AI Assistant Context](AGENTS.md) — authoritative codebase invariants for coding assistants (`CLAUDE.md` & `.github/copilot-instructions.md` also provided)

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## Roadmap

- [x] Structured FSL curriculum across Alphabet, Numbers, Words, and Phrases with single-source seed generation (`src/content/curriculum.ts` → `supabase/seed.sql`)
- [x] Real-time on-device MediaPipe `HandLandmarker` camera scanner (native Android CameraX + MediaPipe C++ and web/iOS `'use dom'`) with skeleton overlay, hold-to-confirm matching, and trained FSL models
- [x] Post-lesson quizzes mixing multiple choice and live camera *"Sign it!"* challenges with graceful multiple-choice fallback
- [x] Timezone-safe daily streaks, 7-day activity strip, 12-week heatmap, unit mastery tracking, and offline Guest Mode via `AsyncStorage`
- [x] Admin Studio with RLS-protected Resources CRUD, live embed previews, custom Categories, per-sign Lesson Media editing, and live Admin Sign Trainer
- [x] Offline Python + MediaPipe + scikit-learn/PyTorch training pipeline (`ml/`) with automated Python ↔ TypeScript parity tests (`npm run test:core`)
- [x] Pre-trained FSL static alphabet (`assets/models/fsl.json`) and FSL dynamic GRU (`assets/models/fsl-seq.json`) models installed
- [ ] App Store & Google Play production distribution via Expo EAS

See the [open issues](https://github.com/HighOnKohi/VisuaLingo/issues) for a full list of proposed features and known issues.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## Contributing

Contributions are welcome and help make Filipino Sign Language (FSL) learning more accessible. Please follow the guidelines in [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`AGENTS.md`](AGENTS.md) (run `npm run typecheck`, `npm run lint`, and `npm run test:core` before opening a PR).

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
3. Commit your Changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the Branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

### Top Contributors

<a href="https://github.com/HighOnKohi/VisuaLingo/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=HighOnKohi/VisuaLingo" alt="contrib.rocks image" />
</a>

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## License

Distributed under the MIT License. See [`LICENSE`](LICENSE) for more information.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## Contact

- Project Repository: [https://github.com/HighOnKohi/VisuaLingo](https://github.com/HighOnKohi/VisuaLingo)
- Bug Reports & Feature Requests: [GitHub Issues](https://github.com/HighOnKohi/VisuaLingo/issues)

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## Acknowledgments

- [Expo](https://expo.dev/) & [Expo Router](https://docs.expo.dev/router/introduction/)
- [Supabase](https://supabase.com/)
- [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)
- [scikit-learn](https://scikit-learn.org/)
- [Vercel](https://vercel.com/)
- [Img Shields](https://shields.io/)
- [Best-README-Template](https://github.com/othneildrew/Best-README-Template) by Othneil Drew

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- Markdown link definitions -->
[contributors-shield]: https://img.shields.io/github/contributors/HighOnKohi/VisuaLingo.svg?style=for-the-badge
[contributors-url]: https://github.com/HighOnKohi/VisuaLingo/graphs/contributors
[forks-shield]: https://img.shields.io/github/forks/HighOnKohi/VisuaLingo.svg?style=for-the-badge
[forks-url]: https://github.com/HighOnKohi/VisuaLingo/network/members
[stars-shield]: https://img.shields.io/github/stars/HighOnKohi/VisuaLingo.svg?style=for-the-badge
[stars-url]: https://github.com/HighOnKohi/VisuaLingo/stargazers
[issues-shield]: https://img.shields.io/github/issues/HighOnKohi/VisuaLingo.svg?style=for-the-badge
[issues-url]: https://github.com/HighOnKohi/VisuaLingo/issues
[license-shield]: https://img.shields.io/github/license/HighOnKohi/VisuaLingo.svg?style=for-the-badge
[license-url]: https://github.com/HighOnKohi/VisuaLingo/blob/main/LICENSE
[Expo-badge]: https://img.shields.io/badge/Expo-000020?style=for-the-badge&logo=expo&logoColor=white
[Expo-url]: https://expo.dev/
[ReactNative-badge]: https://img.shields.io/badge/React_Native-20232A?style=for-the-badge&logo=react&logoColor=61DAFB
[ReactNative-url]: https://reactnative.dev/
[TypeScript-badge]: https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white
[TypeScript-url]: https://www.typescriptlang.org/
[Supabase-badge]: https://img.shields.io/badge/Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white
[Supabase-url]: https://supabase.com/
[MediaPipe-badge]: https://img.shields.io/badge/MediaPipe-0097A7?style=for-the-badge&logo=mediapipe&logoColor=white
[MediaPipe-url]: https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker
[Python-badge]: https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white
[Python-url]: https://www.python.org/
[ScikitLearn-badge]: https://img.shields.io/badge/scikit--learn-F7931E?style=for-the-badge&logo=scikitlearn&logoColor=white
[ScikitLearn-url]: https://scikit-learn.org/
[Vercel-badge]: https://img.shields.io/badge/Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white
[Vercel-url]: https://vercel.com/
