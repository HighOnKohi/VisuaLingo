# VisuaLingo — AI Handoff

- **Objective:** Stable, fluid, mode-isolated beginner ASL & FSL recognition and bidirectional translation backed by real, permissively licensed on-device ML models (`visualingo-mlp-v1` and `visualingo-gru-v1`).
- **Current Phase:** Internet-sourced dataset acquisition, `visualingo-gru-v1` implementation, and production **ASL Static Alphabet** + **FSL Dynamic GRU** model training & integration **COMPLETE**.
- **Last Completed Task:**
  - Verified licenses & acquired open datasets (`docs/DATASET_SOURCES.md`): **FSL-105** (CC BY 4.0, 409 clips), **Transactional FSL** (CC BY 4.0, 681 word sequences + 386 number recordings), **ASL-Now** (MIT, 1,874 recordings across 24 static letters), and **PopSign ASL v1.0** sample shard (CC BY 4.0). Rejected MS-ASL and ASL Citizen due to non-commercial / no-redistribution terms.
  - Built reusable preprocessors (`ml/datasets/prepare_{asl_now,transactional_fsl,fsl105,popsign}.py`) and PyTorch 1-layer **`visualingo-gru-v1`** (`ml/visualingo_ml/gru_model.py`, `ml/train_gru.py`) with pure-TypeScript `gruForward()` parity in `src/recognition/sequence.ts`.
  - Trained, benchmarked (GRU vs. MLP across `K=12, 16, 24`), and bundled:
    - `assets/models/asl.json` (`146.3 KiB`, 24 static ASL letters `A–Y` excl. `J,Z`, **`98.05%`** held-out test accuracy / `0.9829` macro F1, `0.016 ms/frame` in TS).
    - `assets/models/fsl-seq.json` (`244.2 KiB`, `visualingo-gru-v1` `H=64`, `K=12`, 19 dynamic FSL signs + `_none`, **`96.60%`** combined held-out test accuracy, `95.18%` on official FSL-105 `test.csv`, `98.44%` on Transactional FSL test, `4/4` on both 1-hand & 2-hand `thank-you`, **`0/26 (0.00%)`** runtime-gated OOV FPR, `0.415 ms/seq` in TS).
  - Fixed subtle/forward/finger motion detection (`frameSpeed` + `segmentMotionStats` now include depth/scale & fingertip velocity; fixed `practice.tsx` dynamic readout wipe; added ASL `thank-you` starter rule) and shipped an in-app **Sign Guide** (`SignGuideModal.tsx`) + offline 21-point animated hand-skeleton player (`SignDemoPlayer.tsx` + `assets/demos/sign-demos.json`, `87.5 KiB`) across **Sign → EN**, **EN → Sign**, and **Practice**.
  - Updated `src/recognition/recognizer.ts` (preserves non-letter starter labels `1–9` and `i-love-you` alongside trained static letter models) and `src/content/vocabulary.ts` (all 19 FSL dynamic signs mapped to authentic glosses & English).
- **Current Unfinished Task:** None in code. Optional next milestones are downloading full PopSign ASL v1.0 (CC BY 4.0) locally to train `assets/models/asl-seq.json` and performing live webcam / mobile camera QA.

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
