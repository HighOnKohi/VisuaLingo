# VisuaLingo — AI Handoff

- **Objective:** Stable, high-FPS, mode-isolated **Filipino Sign Language (FSL)** learning, recognition, and bidirectional translation backed by on-device ML models (`assets/models/fsl.json` and `assets/models/fsl-seq.json`).
- **Current State:**
  - **FSL-only scope:** All multi-language switchers, non-FSL curriculum/vocabulary/resources/models, and third-party external tutorial links have been removed.
  - **Bundled FSL models:**
    - `assets/models/fsl.json` — Trained 24-letter static manual alphabet MLP (`A–Y` excl. `J,Z`, `visualingo-mlp-v1`) + starter shapes (`1–9`, `i-love-you`).
    - `assets/models/fsl-seq.json` — Trained 19-sign FSL dynamic GRU (`visualingo-gru-v1`, FSL-105 + Transactional FSL) + `_none` OOV class.
    - `assets/demos/sign-demos.json` — 57 offline 21-point hand-skeleton demos for FSL (`A–Z`, `0–10`, `i-love-you`, + 19 FSL dynamic signs).
  - **Native Android camera & tracking:** `modules/visualingo-hand-tracker` runs CameraX (720p target, negotiated FPS, hardware preview) + MediaPipe C++ `HandLandmarker` natively for both `HandScanner` (`NativeHandScanner.tsx`) and Admin Sign Trainer (`NativeAdminSignTrainer.tsx`).
  - **Admin Studio Live Custom Sign Trainer:** Landmarks-only zero-video custom FSL sign creation synced via Supabase `public.custom_signs` + offline `AsyncStorage` cache.
  - **Database migrations:** Run `supabase/migrations/20261204000000_init.sql`, `20261206000000_grants.sql`, `20261207000000_custom_signs.sql`, `20261208000000_fsl_only.sql`, and `supabase/seed.sql` in order.

## Relevant Source Files
- Bundled Models & Demos: `assets/models/fsl.json`, `assets/models/fsl-seq.json`, `assets/demos/sign-demos.json`
- Native Android Tracker: `modules/visualingo-hand-tracker/`, `plugins/withAndroidHandTrackerModel.js`, `src/recognition/NativeHandScanner.tsx`, `src/components/NativeAdminSignTrainer.tsx`
- Recognition Engine: `src/recognition/{recognizer,sequence,temporal-engine,modes,models,custom-signs,HandScanner,HandScannerDom}.ts(x)`
- Curriculum & Translation: `src/content/{curriculum,vocabulary,sign-demos}.ts`, `src/translation/{sign-to-english,english-to-sign}.ts`
- ML Pipeline: `ml/visualingo_ml/`, `ml/{collect,collect_sequences,train,train_gru,train_sequences,predict_check}.py`, `ml/datasets/{prepare_fsl105,prepare_transactional_fsl,train_fsl_dynamic_benchmarks,export_sign_demos}.py`

## Critical Invariants
- Keep `landmarks_v1`, `seq_v1`, MLP, and GRU Python ↔ TypeScript parity intact (`npm run test:core`).
- Never hand-edit `supabase/seed.sql`; edit `src/content/curriculum.ts` and run `npm run seed:generate`.
- Keep `@mediapipe/tasks-vision` as `import type` + native browser dynamic `import()` inside `'use dom'` files.
- Follow React Compiler purity rules and CNG (`app.json` + Expo plugins; never edit `android/` by hand).

## Required Verification Commands
```powershell
npm run typecheck
npm run lint
npm run test:core
npm run test:recognition
node --experimental-strip-types scripts/bench-models.ts
ml\.venv\Scripts\python.exe -m pytest ml/tests -q
npm run build:web
```
