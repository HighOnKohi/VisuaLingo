# Contributing to VisuaLingo

Thanks for contributing! This guide covers local setup, common editing workflows, and the required checks before opening a pull request.

## Prerequisites

- **Node.js 22+** and **npm**
- **Python 3.10+** (only needed if modifying `ml/` or running cross-language ML parity tests)
- Optional: **Expo Go** (mobile testing) or **Supabase CLI** / a Supabase project (testing auth, cloud sync, and Admin Studio)

## Local Setup

```bash
npm install
npx expo start
```

For the Python ML pipeline:

```bash
cd ml
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
pytest -q
```

## Common Workflows

### 1. Editing Lessons or Default Curriculum

[`src/content/curriculum.ts`](src/content/curriculum.ts) is the single source of truth for both Guest mode and the Supabase seed.

1. Edit `SEED_LESSONS`, `SEED_RESOURCE_CATEGORIES`, or `SEED_RESOURCES` in `src/content/curriculum.ts`.
2. Regenerate `supabase/seed.sql`:
   ```bash
   npm run seed:generate
   ```
3. Commit both `src/content/curriculum.ts` and `supabase/seed.sql`. Never hand-edit `supabase/seed.sql`.

### 2. Adding Expo / React Native Packages

Always use `npx expo install <pkg>` instead of raw `npm install <pkg>` so Expo resolves SDK-58-compatible versions. Run `npx expo-doctor` afterward.

### 3. Modifying Camera Recognition (`landmarks_v1` / `visualingo-mlp-v1`)

Feature extraction and MLP inference exist in both Python (`ml/visualingo_ml/`) and TypeScript (`src/recognition/recognizer.ts`). Any change MUST update both implementations and pass the cross-language parity assertion in `npm run test:core`.

### 4. Changing Database Schema

Add a new timestamped SQL file under `supabase/migrations/` (or update the initial migration before first production rollout) and update [`docs/DATABASE.md`](docs/DATABASE.md) and [`src/lib/types.ts`](src/lib/types.ts) to match.

## Pre-PR Verification Checklist

Run all checks locally before pushing:

```bash
npm run test:core                            # Streak/embed tests + Python<->TS ML parity
ml/.venv/bin/python -m pytest ml/tests -q    # Python ML suite
npm run typecheck                            # Zero TypeScript errors
npm run lint                                 # Zero ESLint errors or warnings
npx expo-doctor                              # All Expo project checks passing
npm run build:web                            # Production web SPA compiles cleanly into dist/
```

## Coding Guidelines

- Keep non-route code (components, hooks, context, lib, recognition) outside `src/app/`.
- Preserve offline Guest mode (`supabase === null`) whenever adding data-fetching features in `src/lib/api.ts`.
- Follow React Compiler rules (`experiments.reactCompiler: true`): do not read/write refs during render and avoid synchronous `setState` in `useEffect`.
- Keep changes compatible across iOS, Android, and Web (test web build via `npm run build:web`).
