# VisuaLingo — AI Development Progress

> **For incoming AI agents:** Read this file and [`docs/AI_HANDOFF.md`](AI_HANDOFF.md) first, then inspect `git status` and `git log --oneline -n 10` before editing any code. If this file disagrees with the actual codebase, trust the codebase and update this file.

---

## 1. Project Overview

- **Project:** VisuaLingo — Duolingo-style sign language learning app for **American Sign Language (ASL)** and **Filipino Sign Language (FSL)**.
- **Repository:** `HighOnKohi/VisuaLingo` (branch: `main`)
- **Primary Development Objective:** Integrate suitable pre-trained ML models into the existing Expo / React Native + Web architecture to support:
  - **Feature A (Sign Language → English):** Camera-based static and dynamic (1- and 2-hand) gesture recognition mapped to English meanings and controlled language-specific phrases.
  - **Feature B (English → Sign Language):** Beginner-friendly English word and simple phrase lookup displaying authentic ASL or FSL demonstrations, gloss order, grammar notes, and step-by-step replay.
- **Core Technologies:** Expo SDK 58 (`expo` `~58.1.1`), React Native `0.88.1`, React `19.3.0` (React Compiler enabled), Expo Router 58 (`expo-router/js-tabs`), TypeScript `~6.0.3`, `@mediapipe/tasks-vision` `^1.3.0` (loaded lazily in `'use dom'`), Supabase (`@supabase/supabase-js` `^2.120.0`) with offline `AsyncStorage` Guest Mode fallback, Vercel static SPA export, and offline Python 3.13 + scikit-learn + MediaPipe pipeline (`ml/`).

---

## 2. Overall Development Status

- **Current Phase:** Phase 2 — Model Integration (Dynamic & 2-Hand Recognition)
- **Completed Phases:**
  - Phase 1: Repository Analysis & Pre-Trained Model Research
- **Ongoing Phases:**
  - Phase 2: Model Integration (core `seq_v1` TS/Python modules written; scanner integration, collection/video extraction scripts, and tests remaining)
- **Pending Phases:**
  - Phase 3: Sign-to-English Translation
  - Phase 4: English-to-Sign Translation
  - Phase 5: UI Integration
  - Phase 6: Testing & Validation
- **Estimated Completion:** ~25%

---

## 3. Repository Analysis

### Important Directories & Files
- `src/app/` — Expo Router screens (`_layout.tsx`, `(tabs)/index.tsx`, `(tabs)/practice.tsx`, `(tabs)/resources.tsx`, `(tabs)/progress.tsx`, `(tabs)/settings.tsx`, `lesson/[id].tsx`, `quiz/[id].tsx`, `resource/[id].tsx`, `admin/index.tsx`, `auth.tsx`).
- `src/recognition/` — On-device inference:
  - `recognizer.ts` — `landmarksV1()` (63-float vector), `mlpForward()`, starter static heuristic (16+ handshapes: `A, B, D, F, I, L, S, U, V, W, Y, 1–9, i-love-you`), `PredictionSmoother` (6-frame majority vote).
  - `sequence.ts` — *(new, uncommitted)* `seq_v1` dynamic sequence features (12 frames × 67 dims + duration = 805 floats), 2-hand ordering (`orderHands`), `MotionSegmenter`, `createSequenceRecognizer` (confidence + margin thresholds, `_` background filtering).
  - `models.ts` — Static JSON imports for `assets/models/{asl,fsl}.json` and recognizer cache.
  - `HandScannerDom.tsx` — `'use dom'` webcam + MediaPipe `HandLandmarker` (currently `numHands: 1`; needs upgrade to `numHands: 2` + dynamic segmentation).
  - `HandScanner.tsx` — Native `expo-camera` permission gate wrapping `HandScannerDom`.
- `src/content/curriculum.ts` — Single source of truth for 19 lessons (11 ASL, 8 FSL), 4 resource categories, and 2 starter resources (`supabase/seed.sql` generated via `npm run seed:generate`).
- `src/components/` — `ui.tsx` (Duolingo primitives) and `ResourceEmbed.tsx` (YouTube, Vimeo, Drive, video, image, PDF, iframe/WebView).
- `src/lib/` — `supabase.ts`, `api.ts`, `local-store.ts`, `dates.ts`, `embeds.ts`, `quiz-engine.ts`, `types.ts`.
- `assets/models/` — `asl.json` and `fsl.json` (currently empty `visualingo-mlp-v1` placeholders; no trained weights shipped yet).
- `ml/` — Offline Python training pipeline (`visualingo_ml/`, `collect.py`, `extract_from_images.py`, `train.py`, `predict_check.py`, `tests/`). Virtual env exists at `ml/.venv` (Windows `ml/.venv/Scripts/python.exe`, Python 3.13.1, numpy 2.5.5, scikit-learn 1.9.1, pandas, pytest, tqdm).
- `scripts/` — `generate-seed.ts`, `test-core.ts`.

### What Already Works
- Full 5-tab Expo app with offline Guest Mode and Supabase cloud sync (with RLS + role grants fixed in commit `1f99074`).
- Real-time 1-hand MediaPipe `HandLandmarker` skeleton tracking in browser and `@expo/dom-webview`.
- Static handshape recognition via starter heuristic (16+ shapes) and `visualingo-mlp-v1` JSON MLP runtime.
- Post-lesson quizzes with live camera *"Sign it!"* challenges and MC fallback.
- Admin Studio for attaching embeddable resource links and per-sign lesson media.

### What Was Missing
- 2-hand tracking (`numHands: 2`) and dynamic/movement sign recognition.
- Sign-to-English real-time translation with hold stability, duplicate prevention, explicit uncertain-sign messaging, and language-specific phrase mapping.
- English-to-Sign lookup, ASL/FSL grammatical gloss ordering, and step-by-step demonstration playback.
- AI progress and handoff docs (`docs/AI_PROGRESS.md`, `docs/AI_HANDOFF.md`).

---

## 4. Model Research

Full comparison table, sizes, URLs, and licensing notes live in [`docs/MODEL_RESEARCH.md`](MODEL_RESEARCH.md).

- **Selected Pre-Trained Backbone:** **MediaPipe Hand Landmarker** (`hand_landmarker.task`, float16 v1, 7,819,105 bytes measured, Apache-2.0) — extended from `numHands: 1` to `numHands: 2`.
- **Selected Classifiers:**
  - Static: `landmarks_v1` (63 floats) → `visualingo-mlp-v1` JSON MLP + built-in starter heuristic.
  - Dynamic: `seq_v1` (12 frames × 67 dims + duration = 805 floats) → `visualingo-seq-v1` JSON MLP (pure TS `mlpForward`, zero extra WASM runtime) + strict ASL-only starter dynamic heuristic for unambiguous starter gestures until trained models are installed.
- **Recommended Datasets (CC BY 4.0):**
  - ASL: **PopSign ASL v1.0** (250 isolated signs, CC BY 4.0) + webcam collection.
  - FSL: **FSL-105** (105 introductory signs, 2,130 clips, DOI `10.17632/48y2y99mb9`, CC BY 4.0) + webcam collection with Deaf FSL signers.
- **Rejected Models/Datasets:**
  - MediaPipe Gesture Recognizer (8.37 MB, only 7 canned gestures; only `ILoveYou` maps to a real sign).
  - MediaPipe Holistic Landmarker (13.68 MB; deferred until hands-only pipeline is validated due to WebView perf cost).
  - Kaggle ISLR TFLite solutions (unverified weight publication / competition data redistribution terms; requires Holistic + TFLite WASM runtime).
  - WLASL (C-UDA 1.0, non-commercial), MS-ASL (non-commercial research only), ASL Citizen (restricted research license).
- **Verified External ASL Demo Links:** 37 Lifeprint (`lifeprint.com/asl101/pages-signs/...`) URLs verified HTTP 200 with matching titles on 2026-12-06 (external linking only, never re-hosted).

---

## 5. Implementation Progress

### Completed
- Repository inspection and model/dataset licensing research ([`docs/MODEL_RESEARCH.md`](MODEL_RESEARCH.md)).
- Created `docs/AI_PROGRESS.md` and `docs/AI_HANDOFF.md`.
- Core `seq_v1` dynamic feature extraction & `MotionSegmenter` in TypeScript (`src/recognition/sequence.ts`) and Python (`ml/visualingo_ml/sequence.py`).
- Sequence model export/load/install helpers in `ml/visualingo_ml/model_io.py`, dataset I/O in `ml/visualingo_ml/seq_dataset.py`, training + augmentation in `ml/visualingo_ml/seq_training.py`, and CLI `ml/train_sequences.py`.

### In Progress / Pending
- Placeholder `assets/models/{asl,fsl}-seq.json`, `src/recognition/dynamic-starter.ts`, `src/recognition/models.ts` dynamic loader, and `HandScannerDom.tsx` / `HandScanner.tsx` 2-hand + dynamic upgrade.
- Python scripts: `ml/collect_sequences.py`, `ml/extract_sequences_from_videos.py`, `ml/tests/test_sequence.py`.
- Windows + Unix venv detection and `seq_v1` parity tests in `scripts/test-core.ts`.
- Phase 3: `src/content/vocabulary.ts` and `src/translation/sign-to-english.ts`.
- Phase 4: `src/translation/english-to-sign.ts`.
- Phase 5: Bidirectional translator UI (`SignToEnglishView.tsx`, `EnglishToSignView.tsx`, Camera tab integration, Learn shortcut).
- Phase 6: Full automated verification (`typecheck`, `lint`, `test:core`, `pytest`, `build:web`, `expo-doctor`) and doc updates.

### Created / Modified Files (so far)
- Created: `docs/MODEL_RESEARCH.md`, `docs/AI_PROGRESS.md`, `docs/AI_HANDOFF.md`, `src/recognition/sequence.ts`, `ml/visualingo_ml/sequence.py`, `ml/visualingo_ml/seq_dataset.py`, `ml/visualingo_ml/seq_training.py`, `ml/train_sequences.py`.
- Modified: `ml/visualingo_ml/model_io.py`.
- Dependencies: None added to `package.json`. Local `ml/.venv` created with `numpy`, `scikit-learn`, `pandas`, `pytest`, `tqdm`.

---

## 6. Machine Learning Status

- **MediaPipe:** `HandLandmarker` (`@mediapipe/tasks-vision` `^1.3.0`) running in `HandScannerDom.tsx` (still `numHands: 1`; upgrade to `numHands: 2` next).
- **Static Recognition:** Working (starter heuristic + `visualingo-mlp-v1` runtime); placeholder `asl.json` / `fsl.json`.
- **Dynamic Recognition:** Core `seq_v1` math + segmenter implemented in TS & Python; not yet wired into `HandScannerDom.tsx` or tested.
- **ASL vs FSL Separation:** Strictly enforced; separate models (`asl.json`, `asl-seq.json` vs `fsl.json`, `fsl-seq.json`) and separate vocabularies.
- **Actual Measured Accuracy:** No real-world dataset has been trained yet (no fabricated accuracy numbers).

---

## 7. Translation Status

- Sign-to-English engine: Pending (Phase 3).
- English-to-Sign engine: Pending (Phase 4).
- Vocabulary & phrase catalog: Pending (Phase 3/4).

---

## 8. Issues and Blockers

- `scripts/test-core.ts` currently only checks `ml/.venv/bin/python` (Unix); on Windows the venv binary is `ml/.venv/Scripts/python.exe`, so Python↔TS parity was silently skipped on Windows. Will fix in Phase 2.
- `ml/.venv` does not yet have `mediapipe` or `opencv-python` installed (only core numeric/training libs `numpy`, `scikit-learn`, `pandas`, `pytest`, `tqdm` are installed for fast headless tests; webcam/video extraction scripts gracefully import `cv2`/`mediapipe` at runtime).
- Hands-only landmarks cannot observe facial expressions or body-part touch points (forehead/chin/chest); documented as a known limitation until Holistic is evaluated in a future phase.

---

## 9. Testing

- Not yet run on the new dynamic modules (scheduled at end of Phase 2 and Phase 6).

---

## 10. Next Steps (Priority Order)

1. Commit Milestone 1 docs (`docs/MODEL_RESEARCH.md`, `docs/AI_PROGRESS.md`, `docs/AI_HANDOFF.md`).
2. Finish Phase 2: `assets/models/{asl,fsl}-seq.json`, `src/recognition/dynamic-starter.ts`, `src/recognition/models.ts`, `HandScannerDom.tsx` + `HandScanner.tsx` (`numHands: 2` + dynamic pipeline), `ml/collect_sequences.py`, `ml/extract_sequences_from_videos.py`, `ml/tests/test_sequence.py`, and `scripts/test-core.ts` parity tests.
3. Run pytest + `test:core` + `typecheck` + `lint`; commit Milestone 2.
4. Implement Phase 3 & 4: `src/content/vocabulary.ts`, `src/translation/sign-to-english.ts`, `src/translation/english-to-sign.ts`, plus unit tests.
5. Implement Phase 5: `src/components/SignToEnglishView.tsx`, `src/components/EnglishToSignView.tsx`, integrate into `src/app/(tabs)/practice.tsx` and `src/app/(tabs)/index.tsx`.
6. Execute Phase 6 validation (`typecheck`, `lint`, `test:core`, `pytest`, `build:web`, `expo-doctor`), update docs, and commit milestones.

---

## 11. Next AI Agent Instructions

- **Read first:** `docs/AI_PROGRESS.md`, `docs/AI_HANDOFF.md`, `docs/MODEL_RESEARCH.md`, `AGENTS.md`.
- **Invariants to preserve:**
  - `landmarks_v1` and `seq_v1` MUST remain identical between Python (`ml/visualingo_ml/`) and TypeScript (`src/recognition/`).
  - Never statically value-import `@mediapipe/tasks-vision` (keep `import type` + dynamic browser `import()` in `HandScannerDom.tsx`).
  - Always run `HandLandmarker` on the **unmirrored** frame; mirror preview visually only.
  - Keep ASL and FSL strictly separate; never reuse ASL word models or ASL word heuristics for FSL.
  - Preserve offline Guest Mode, existing lessons, quizzes, and Practice mode.
  - Follow React Compiler rules (`experiments.reactCompiler: true`).

---

## 12. Development History

| Date / Session | Summary | Key Decisions & Discoveries | Commits |
| --- | --- | --- | --- |
| 2026-12-06 / Session 1 | Inspected repo, measured MediaPipe `.task` sizes, researched ASL/FSL models & datasets, verified 37 Lifeprint ASL sign URLs, started `seq_v1` TS & Python dynamic modules, created `ml/.venv` on Windows. Interrupted before writing progress docs and wiring scanner. | Selected MediaPipe Hand Landmarker (`numHands: 2`) + `seq_v1`/`visualingo-seq-v1` MLP; PopSign (CC BY 4.0) for ASL & FSL-105 (CC BY 4.0) for FSL; rejected WLASL/MS-ASL/ASL Citizen/Gesture Recognizer. | *(pending)* |
| 2026-12-06 / Session 2 | Recovered interrupted session state, created `docs/AI_PROGRESS.md` & `docs/AI_HANDOFF.md`, resuming Phase 2 → Phase 6. | Fixed plan to include Windows Python venv path detection in `scripts/test-core.ts` and strict ASL-only starter dynamic heuristic. | *(in progress)* |
