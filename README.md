<p align="center">
  <img src="assets/images/logo.png" alt="VisuaLingo logo" width="96" />
</p>

# VisuaLingo

A Duolingo-style sign language learning app for **American Sign Language (ASL)** and **Filipino Sign Language (FSL)** — built with **Expo (React Native + Web)**, **Supabase**, **Vercel**, and a **Python + MediaPipe** training pipeline with **on-device / in-browser inference**.

## Highlights

- **Structured Learning Path** — Units for **Alphabet**, **Numbers**, **Words**, and **Phrases** with a Duolingo-inspired winding lesson path, daily XP goal bar, and instant **ASL 🇺🇸 ↔ FSL 🇵🇭** switching in Profile/Settings.
- **On-Device Camera Hand Recognition** — Live camera stream with MediaPipe `HandLandmarker` skeleton overlay, hold-to-confirm target recognition, flip-camera support, and a built-in starter recognizer that works before you train custom models.
- **Post-Lesson Quizzes** — Every lesson ends with an interactive quiz combining multiple-choice questions and live camera *"Sign it!"* challenges (with a one-tap multiple-choice fallback when no camera is available).
- **Streaks & Progress Tracking** — Timezone-aware daily streaks, longest streak, total XP, 7-day streak bar, 12-week activity heatmap, per-unit mastery progress, and quiz attempt history.
- **Admin Studio & Customizable Embedded Resources** — Admins upload resource links (YouTube, Vimeo, Google Drive, videos, images, PDFs, articles) that embed directly in the app and web app, organize them into custom categories with icons and colors, customize cards (accent colors, tags, thumbnails, featured/draft flags, ordering), and attach demo videos to individual lesson signs.
- **Works Immediately Offline** — Runs out of the box in local Guest mode with the bundled curriculum; add Supabase keys when ready for cloud sync, auth, and Admin Studio.

## Documentation

| Guide | What it covers |
| --- | --- |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System architecture, Mermaid diagrams, Expo Router tree, offline vs Supabase data flow, MediaPipe `'use dom'` bridge |
| [`docs/DATABASE.md`](docs/DATABASE.md) | Supabase schema (9 tables), RLS policy matrix, triggers, atomic `record_quiz_attempt()` RPC, seed workflow |
| [`docs/ML_PIPELINE.md`](docs/ML_PIPELINE.md) | `landmarks_v1` feature contract, `visualingo-mlp-v1` JSON format, collecting/training ASL & FSL models in Python |
| [`docs/ADMIN_GUIDE.md`](docs/ADMIN_GUIDE.md) | How admins upload, categorize, customize, preview, and embed resources & lesson demo media |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Setting up Supabase, deploying the web app to Vercel, building iOS/Android with EAS, self-hosting MediaPipe |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Local dev setup, editing curriculum/seeds, testing & code quality checklist |
| [`AGENTS.md`](AGENTS.md) | Authoritative codebase context & invariants for AI coding assistants (`CLAUDE.md` & `.github/copilot-instructions.md` also provided) |

## Quick Start

```bash
git clone https://github.com/HighOnKohi/VisuaLingo.git
cd VisuaLingo
npm install
npx expo start        # press 'w' for web, or scan QR in Expo Go
```

No environment variables are required to explore the app in Guest mode.

### Connect Supabase (Optional for Local, Required for Auth & Admin)

```bash
cp .env.example .env
# Fill in EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY
```

Then run these two files in your Supabase SQL Editor:
1. [`supabase/migrations/20261204000000_init.sql`](supabase/migrations/20261204000000_init.sql)
2. [`supabase/seed.sql`](supabase/seed.sql)

Promote your signed-up account to admin:

```sql
update public.profiles
set is_admin = true
where id = (select id from auth.users where email = 'you@example.com');
```

See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for Vercel and EAS mobile build instructions.

## Train Custom ASL / FSL Camera Models

```bash
cd ml
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# Collect webcam landmarks (ASL or FSL):
python collect.py --language fsl --label A --samples 200

# Or extract landmarks from an image-folder dataset (e.g. Kaggle ASL Alphabet):
python extract_from_images.py --language asl --root /path/to/asl_alphabet_train --max-per-class 300

# Train & install into assets/models/<lang>.json:
python train.py --language asl --install
```

See [`ml/README.md`](ml/README.md) and [`docs/ML_PIPELINE.md`](docs/ML_PIPELINE.md) for details.

## Scripts & Verification

```bash
npm run start          # Start Expo dev server
npm run web            # Start Expo web dev server
npm run build:web      # Production Vercel web bundle (dist/)
npm run typecheck      # TypeScript check (tsc --noEmit)
npm run lint           # Expo ESLint check
npm run test:core      # Core TS tests + Python<->TS ML parity check
npm run seed:generate  # Regenerate supabase/seed.sql from src/content/curriculum.ts
npx expo-doctor        # Check Expo SDK & dependency health
ml/.venv/bin/python -m pytest ml/tests -q   # Python ML pipeline tests
```

## License

See [`LICENSE`](LICENSE).
