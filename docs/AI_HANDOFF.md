# VisuaLingo — AI Handoff

- **Objective:** Stable, fluid, mode-isolated beginner ASL & FSL recognition and bidirectional translation backed by real, permissively licensed on-device ML models (`visualingo-mlp-v1` and `visualingo-gru-v1`).
- **Current Phase:** **Admin Studio Live Custom Sign Trainer (Option A — Zero-Video Landmarks-Only + Supabase Sync)** COMPLETE alongside production **ASL Static Alphabet** and **FSL Dynamic GRU** models.
- **Last Completed Task:**
  - Built serverless **Admin Studio → Train Signs** workflow storing **only anonymized hand-landmark vectors (`landmarks_v1` 63-float / `seq_v1` 12-frame 805-float) + 21-point medoid skeleton demo** in `public.custom_signs` (**zero video stored**):
    - SQL migration: `supabase/migrations/20261207000000_custom_signs.sql` (RLS + explicit `anon`/`authenticated` grants).
    - Core matcher & accuracy checker: `src/recognition/custom-signs.ts` (static cosine+RMS, dynamic Sakoe-Chiba banded DTW + direction & 1H/2H gating, multi-take consistency scorer & outlier detector, medoid 21-point demo builder).
    - Admin Trainer UI: `src/components/AdminSignTrainerDom.tsx` (`'use dom'` manual multi-take webcam recorder with 2s countdown + **Test My Sign** live accuracy mode + local/CORS video clip Start/End trim landmark extractor), `src/components/AdminSignTrainer.tsx`, wired as the **Train Signs** tab in `src/app/admin/index.tsx`.
    - Live rollout & offline cache: synced via `AppContext` + `AsyncStorage` (`visualingo.custom_signs.v1`) directly into `models.ts`, `HandScanner`/`HandScannerDom` (passed across `'use dom'` boundary), `vocabulary.ts`, `english-to-sign.ts`, `sign-demos.ts`, `SignGuideModal.tsx` (`Custom AI` badge), `SignToEnglishView.tsx`, `EnglishToSignView.tsx`, and `practice.tsx`.
  - Earlier milestones intact: `assets/models/asl.json` (98.05% test), `assets/models/fsl-seq.json` (96.60% test, 0% OOV FPR), verified Lifeprint ASL previews (including fixed `videos/hello.mp4`, A–Z letters, numbers 0–10), and offline `SignDemoPlayer`.
- **Current Unfinished Task:** None in code. User must run `supabase/migrations/20261207000000_custom_signs.sql` once in their Supabase SQL Editor so the `custom_signs` table goes live.

## Exact Next Steps
1. **Live webcam / mobile QA:** Run the app (`npx expo start` / Vercel web build) and test ASL Alphabet (24 static letters via `asl.json`), FSL Word/Phrase modes (19 dynamic signs via `fsl-seq.json` GRU), lighting/distance variation, and mode switching.
2. **Optional ASL Dynamic GRU (`assets/models/asl-seq.json`):** Download PopSign ASL v1.0 (CC BY 4.0) shards or Kaggle/GT MediaPipe landmark parquet locally, run `ml/datasets/prepare_popsign.py`, then `ml/train_gru.py --language asl --group-by-source --install`.
3. **Optional FSL Static Alphabet + Numbers (`assets/models/fsl.json`):** Collect FSL manual alphabet samples (`ml/collect.py --language fsl`) and combine with `ml/data/fsl/transactional_fsl_numbers_static.csv` (`98.28%` standalone benchmark).

## Relevant Source Files
- Bundled Models: `assets/models/asl.json` (trained MLP), `assets/models/fsl-seq.json` (trained GRU), `assets/models/fsl.json` (placeholder), `assets/models/asl-seq.json` (placeholder)
- Recognition: `src/recognition/sequence.ts` (`gruForward` + `seq_v1`), `src/recognition/recognizer.ts`, `src/recognition/temporal-engine.ts`, `src/recognition/modes.ts`, `src/recognition/models.ts`, `src/recognition/HandScannerDom.tsx`, `src/recognition/HandScanner.tsx`
- ML & Datasets: `ml/visualingo_ml/{gru_model,model_io,sequence,evaluation,training,seq_training}.py`, `ml/train_gru.py`, `ml/predict_check.py`, `ml/datasets/{prepare_asl_now,prepare_transactional_fsl,prepare_fsl105,prepare_popsign,train_static_eval,train_fsl_dynamic_benchmarks}.py`
- Docs & Tests: `docs/DATASET_SOURCES.md`, `docs/AI_PROGRESS.md`, `docs/ML_PIPELINE.md`, `scripts/test-core.ts`, `scripts/test-recognition-acceptance.ts`, `scripts/bench-models.ts`, `ml/tests/test_gru.py`

## Known Blockers & Warnings
- Raw datasets in `ml/data/` are gitignored and must NEVER be committed.
- Hands-only MediaPipe landmarks cannot observe facial grammar or exact body touch points (chin vs. forehead vs. chest).
- Keep ASL and FSL strictly separated; preserve `landmarks_v1`, `seq_v1`, MLP, and GRU Python↔TS parity; keep `@mediapipe/tasks-vision` as `import type` + native browser dynamic `import()`; follow React Compiler rules; never auto-push to GitHub.

## Required Verification Commands
```powershell
npm run test:core
npm run test:recognition
node --experimental-strip-types scripts/bench-models.ts
ml\.venv\Scripts\python.exe -m pytest ml/tests -q
npm run typecheck
npm run lint
npm run build:web
npx expo-doctor
```
