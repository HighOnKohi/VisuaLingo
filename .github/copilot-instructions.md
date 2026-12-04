# GitHub Copilot Instructions — VisuaLingo

Follow the project architecture, Expo SDK 58 conventions, and invariants documented in [`AGENTS.md`](../AGENTS.md).

Key rules to always observe:
- Use `expo-router/js-tabs` (not deprecated `Tabs` from `expo-router`) and keep non-route code outside `src/app/`.
- Never statically value-import `@mediapipe/tasks-vision` in Metro-bundled files; load it lazily in `src/recognition/HandScannerDom.tsx` via browser dynamic `import()`.
- Keep `src/recognition/recognizer.ts` (`landmarksV1`, `mlpForward`) bit-compatible with `ml/visualingo_ml/features.py` and `ml/visualingo_ml/model_io.py`. Verify with `npm run test:core`.
- Keep offline guest mode working when Supabase environment variables are absent.
- After modifying `src/content/curriculum.ts`, regenerate `supabase/seed.sql` with `npm run seed:generate`.
- Run `npm run typecheck`, `npm run lint`, `npm run test:core`, and `npm run build:web` before finalizing changes.
