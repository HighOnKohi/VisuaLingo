# VisuaLingo — AI Development Progress

> **For incoming AI agents:** Read this file and [`docs/AI_HANDOFF.md`](AI_HANDOFF.md) first, then inspect `git status` and `git log --oneline -n 10` before editing any code. If this file disagrees with the actual codebase, trust the codebase and update this file.

---

## 1. Project Overview

- **Project:** VisuaLingo — Duolingo-style sign language learning & beginner translation app for **American Sign Language (ASL)** and **Filipino Sign Language (FSL)**.
- **Repository:** `HighOnKohi/VisuaLingo` (branch: `main`)
- **Primary Development Objective:** Integrate suitable pre-trained ML models into the existing Expo / React Native + Web architecture to support:
  - **Feature A (Sign Language → English):** Camera-based 1- and 2-hand static and dynamic gesture recognition mapped to English meanings and controlled language-specific phrases.
  - **Feature B (English → Sign Language):** Beginner-friendly English word and simple phrase lookup displaying verified ASL or FSL demonstrations, gloss order, grammar notes, and step-by-step replay.
- **Core Technologies:** Expo SDK 58 (`expo` `~58.1.1`), React Native `0.88.1`, React `19.3.0` (React Compiler enabled), Expo Router 58 (`expo-router/js-tabs`), TypeScript `~6.0.3`, `@mediapipe/tasks-vision` `^1.3.0` (lazy browser ESM dynamic `import()` in `'use dom'`), Supabase (`@supabase/supabase-js` `^2.120.0`) + offline `AsyncStorage` Guest Mode fallback, Vercel static SPA export, and offline Python 3.13 + scikit-learn + MediaPipe pipeline (`ml/`).

---

## 2. Overall Development Status

- **Current Phase:** Recognition Architecture Refactoring & Acceptance Verification **COMPLETE** (`6ad7ac0`); ready for real-world dataset training (PopSign ASL v1.0 / FSL-105 / multi-signer webcam data) and live hardware QA.
- **Completed Phases:**
  - Phase 1: Repository Analysis & Pre-Trained Model Research (`0247260`)
  - Phase 2: Model Integration — 2-hand MediaPipe HandLandmarker + `seq_v1` / `visualingo-seq-v1` dynamic recognition + ASL starter dynamic classifier + Python training/extraction scripts (`c18cca7`)
  - Phase 3: Sign-to-English Translation Engine (`97ac383`)
  - Phase 4: English-to-Sign Translation Engine (`97ac383`)
  - Phase 5: UI Integration — `SignToEnglishView`, `EnglishToSignView`, Camera tab 3-mode switcher, Learn screen quick-launch (`5ebc245`)
  - Phase 6: Automated Testing, Python ↔ TS Parity, Web Build & Expo Doctor Validation (`5ebc245`, `8853a9b`)
  - Lifeprint Direct Video / Clip Embeds (`4035f47`, `78ec32c`)
  - Recognition Diagnosis & Refactoring — Explicit Modes (`Alphabet`/`Word`/`Phrase`/`Practice`), 8-State `TemporalRecognitionEngine`, `SEQ_FRAMES=16`, Cached MediaPipe & Direct-DOM Fluidity, Leak-Free ML Evaluation, 10/10 Acceptance Suite (`6ad7ac0`)
- **Ongoing / Optional Next Phases:**
  - Training & installing real-world weights (`assets/models/{asl,fsl}.json` and `assets/models/{asl,fsl}-seq.json`) from PopSign ASL v1.0 (CC BY 4.0) and FSL-105 (CC BY 4.0) / webcam recordings.
  - Physical-device lighting/distance/camera QA on Web, Android, and iOS.
  - Optional future upgrade to MediaPipe Holistic Landmarker (face + pose + hands) for body-location-dependent signs (chin/forehead/chest) and facial grammar.
- **Estimated Completion:** 90% (100% of software architecture, pipelines, UI, and automated tests; remaining 10% is collecting/downloading CC BY 4.0 datasets to train production `.json` weights and manual live-camera testing).

---

## 3. Repository Analysis

### Important Directories & Files
- `src/recognition/` — On-device ML inference:
  - `recognizer.ts` — `landmarksV1()` (63 floats), `mlpForward()`, starter static heuristic (16+ handshapes), `PredictionSmoother`.
  - `sequence.ts` — `seq_v1` dynamic sequence features (12 frames × 67 dims + duration = 805 floats), 2-hand `orderHands()`, `frameVectorV1()`, `sequenceV1()`, `MotionSegmenter`, `createSequenceRecognizer()` (confidence + margin gating, `_` background class rejection).
  - `dynamic-starter.ts` — Conservative **ASL-only** starter dynamic recognizer for 6 mutually exclusive motions (`hello`, `yes`, `please`, `sorry`, `help`, `more`); never applied to FSL.
  - `models.ts` — Static JSON imports for `asl.json`, `fsl.json`, `asl-seq.json`, `fsl-seq.json`; `getRecognizer`, `getSequenceRecognizer`, `evaluateDynamicSegment`, `getDynamicSource`, `getDynamicLabels`, `isSignRecognizable`.
  - `HandScannerDom.tsx` — `'use dom'` webcam + MediaPipe `HandLandmarker` (`numHands: 2`), dual-hand skeleton canvas overlay, static + dynamic `MotionSegmenter` pipeline, hand-count & motion/uncertain HUD.
  - `HandScanner.tsx` — Native `expo-camera` permission gate forwarding static, dynamic, and hand-state callbacks.
- `src/content/` — `curriculum.ts` (single source of truth for lessons & `supabase/seed.sql`) and `vocabulary.ts` (strictly separated ASL & FSL beginner vocabularies, verified Lifeprint ASL reference links, and language-specific phrase mappings).
- `src/translation/`:
  - `sign-to-english.ts` — `SignTranslationSession` (confidence validation, static hold stability, duplicate suppression/cooldown, `"Sign not recognized. Please try again."` uncertain handling) and `translateSignSequence()` (ASL/FSL grammar-aware phrase matching + fingerspelling).
  - `english-to-sign.ts` — `normalizeEnglish()` + `translateEnglishToSign()` (ASL/FSL phrase & word lookup, dynamic `"My name is <name>"` fingerspelling, `"spell <word>"`, admin `lesson_items.media_url` overlay, strict unsupported-input handling).
- `src/components/` — `ui.tsx`, `ResourceEmbed.tsx`, `SignToEnglishView.tsx`, `EnglishToSignView.tsx`.
- `src/app/(tabs)/practice.tsx` — 3-mode switcher (`Sign → EN` | `EN → Sign` | `Practice`), preserving existing Practice mode.
- `src/app/(tabs)/index.tsx` — Learn path + quick-launch **Sign Translator** card.
- `assets/models/` — `asl.json`, `fsl.json` (`visualingo-mlp-v1` placeholders), `asl-seq.json`, `fsl-seq.json` (`visualingo-seq-v1` placeholders).
- `ml/` — Offline Python training pipeline:
  - Static: `collect.py`, `extract_from_images.py`, `train.py`, `predict_check.py`, `visualingo_ml/{features,landmarker,dataset,training,model_io}.py`.
  - Dynamic: `collect_sequences.py`, `extract_sequences_from_videos.py`, `train_sequences.py`, `visualingo_ml/{sequence,seq_dataset,seq_training}.py`.
  - Tests: `ml/tests/{test_features,test_pipeline,test_sequence}.py`.
  - Local venv: `ml/.venv` (Windows `ml/.venv/Scripts/python.exe`, Python 3.13.1, numpy 2.5.5, scikit-learn 1.9.1, pandas, pytest, tqdm).

---

## 4. Model Research

Full comparison table, measured binary sizes, URLs, and licensing review live in [`docs/MODEL_RESEARCH.md`](MODEL_RESEARCH.md).

- **Selected Pre-Trained Backbone:** **MediaPipe Hand Landmarker** (`hand_landmarker.task`, float16 v1, 7,819,105 bytes measured, Apache-2.0), upgraded from `numHands: 1` to `numHands: 2`.
- **Selected On-Device Classifiers:**
  - Static: `landmarks_v1` (63 floats) → `visualingo-mlp-v1` JSON MLP + built-in starter heuristic.
  - Dynamic: `seq_v1` (805 floats) → `visualingo-seq-v1` JSON MLP (reuses pure-TS `mlpForward`, zero extra WASM/TFLite/ONNX runtime) + strict ASL-only starter dynamic heuristic until trained weights are installed.
- **Selected Open Datasets (CC BY 4.0):**
  - ASL: **PopSign ASL v1.0** (250 isolated signs, CC BY 4.0) + webcam collection.
  - FSL: **FSL-105** (105 introductory signs, 2,130 clips, DOI `10.17632/48y2y99mb9`, CC BY 4.0) + webcam collection with FSL signers.
- **Rejected Models/Datasets:** MediaPipe Gesture Recognizer (only 7 generic gestures; 8.37 MB), MediaPipe Holistic (13.68 MB, deferred to future upgrade), Kaggle ISLR TFLite weights (unverified weight publication/data redistribution terms + heavy runtime), WLASL (C-UDA 1.0, non-commercial), MS-ASL (non-commercial research only), ASL Citizen (restricted research license).

---

## 5. Implementation Progress

### Completed
- Phase 1: Repository analysis & model/dataset licensing report (`docs/MODEL_RESEARCH.md`, `0247260`).
- Phase 2: 2-hand MediaPipe tracking, `seq_v1` + `MotionSegmenter` + `visualingo-seq-v1` in TS & Python, ASL starter dynamic classifier, webcam & video-dataset Python extractors, pytest & cross-language parity tests (`c18cca7`).
- Phase 3: Sign-to-English engine with stability holds, duplicate suppression, uncertain-sign banner, controlled ASL/FSL phrase mapping, and fingerspelling aggregation (`97ac383`).
- Phase 4: English-to-Sign engine with contraction normalization, ASL/FSL grammar-ordered glosses, verified Lifeprint ASL links, admin `media_url` integration, `"My name is <name>"` fingerspelling, and strict unsupported-input messaging (`97ac383`).
- Phase 5: `SignToEnglishView.tsx`, `EnglishToSignView.tsx`, 3-mode switcher in `src/app/(tabs)/practice.tsx`, and quick-launch card in `src/app/(tabs)/index.tsx` (`5ebc245`).
- Phase 6: Full automated verification (`typecheck`, `lint`, `test:core`, `pytest`, `build:web`, `expo-doctor`) and documentation updates.

### Created Files
- `docs/MODEL_RESEARCH.md`
- `docs/AI_PROGRESS.md`
- `docs/AI_HANDOFF.md`
- `assets/models/asl-seq.json`, `assets/models/fsl-seq.json`
- `src/recognition/sequence.ts`, `src/recognition/dynamic-starter.ts`
- `src/content/vocabulary.ts`
- `src/translation/sign-to-english.ts`, `src/translation/english-to-sign.ts`
- `src/components/SignToEnglishView.tsx`, `src/components/EnglishToSignView.tsx`
- `ml/visualingo_ml/sequence.py`, `ml/visualingo_ml/seq_dataset.py`, `ml/visualingo_ml/seq_training.py`
- `ml/collect_sequences.py`, `ml/extract_sequences_from_videos.py`, `ml/train_sequences.py`
- `ml/tests/test_sequence.py`

### Modified Files
- `ml/visualingo_ml/model_io.py`
- `src/recognition/models.ts`, `src/recognition/HandScannerDom.tsx`, `src/recognition/HandScanner.tsx`
- `src/app/(tabs)/practice.tsx`, `src/app/(tabs)/index.tsx`
- `scripts/test-core.ts`
- `docs/ML_PIPELINE.md`

### Dependencies Installed / Removed
- **npm (`package.json`):** Zero new packages added (reused existing Expo SDK 58, `@mediapipe/tasks-vision`, `expo-camera`, `expo-web-browser`, `expo-haptics`).
- **Python (`ml/.venv`, gitignored):** Installed `numpy 2.5.5`, `scikit-learn 1.9.1`, `pandas`, `pytest`, `tqdm`. *(Install `mediapipe` and `opencv-python` from `ml/requirements.txt` when running webcam/video extraction locally.)*

---

## 6. Machine Learning Status

- **MediaPipe:** `HandLandmarker` (`@mediapipe/tasks-vision` `^1.3.0`) upgraded to `numHands: 2` in `HandScannerDom.tsx`, drawing primary (`#1CB0F6`/`#58CC02`) and secondary (`#CE82FF`/`#A5ED6E`) hand skeletons.
- **Static Recognition:** Active via `landmarks_v1` + starter heuristic (16+ shapes) or trained `assets/models/{asl,fsl}.json`.
- **Dynamic Recognition:** Active via `MotionSegmenter` + `seq_v1` + `visualingo-seq-v1` (`assets/models/{asl,fsl}-seq.json`), with a 6-sign ASL-only starter dynamic heuristic (`hello`, `yes`, `please`, `sorry`, `help`, `more`).
- **ASL Status:** 16+ static starter signs + 6 dynamic starter signs ready immediately; ready for PopSign ASL v1.0 extraction & training.
- **FSL Status:** Manual alphabet + numbers `1–5` + `i-love-you` (`Mahal kita`) active via static starter recognizer; dynamic FSL intentionally waits for a dedicated FSL model (`assets/models/fsl-seq.json` trained from FSL-105 or FSL signers).
- **Measured Real-World Accuracy:** None claimed (production datasets have not yet been downloaded/trained; synthetic pipeline tests pass >90% static and >85% dynamic validation accuracy).

---

## 7. Translation Status

- **ASL Vocabulary:** 39 word entries (Greetings, Courtesy, Responses, People, Needs, Emotions, General/Questions) + 26 letters (`A–Z`) + 11 numbers (`0–10`). All 39 ASL word entries embed **just the verified sign video/animation** inline via `ResourceEmbed` (30 oEmbed-verified Lifeprint `[Signs]` YouTube videos, 1 looping MP4, 6 animated GIFs, 2 reference photos) with a "Full Lifeprint page" attribution link in the footer (admin `media_url` takes priority when set).
- **FSL Vocabulary:** 36 distinct FSL word entries with Tagalog/English glosses + 26 manual alphabet letters + numbers `1–5`. Admin-attached `lesson_items.media_url` renders inline via `ResourceEmbed` when present; honest notice shown when video media is not yet attached.
- **Supported Phrases:** 18 ASL phrases and 13 FSL phrases (covering all 11 required beginner examples: *Hello*, *Thank you*, *Please*, *How are you?*, *My name is…* including arbitrary fingerspelled names, *I need help.*, *Good morning.*, *What is your name?*, *Nice to meet you.*, *I am learning sign language.*, *Where is the bathroom?*), plus `"spell <word>"` fingerspelling.
- **Unsupported Expressions:** Explicitly return `status: 'unsupported'` with helpful suggestions — never force word-by-word translations or invent meanings.

---

## 8. Issues and Blockers

- **Hands-only tracking limitation:** `HandLandmarker` tracks 21 points per hand but not face/body landmarks, so signs differentiated mainly by body touch location (e.g., chin vs. forehead vs. chest) or eyebrow grammar require a future Holistic upgrade for high real-world accuracy.
- **Trained models not yet bundled:** `assets/models/{asl,fsl}.json` and `assets/models/{asl,fsl}-seq.json` remain lightweight placeholders until training data is collected/extracted locally (PopSign / FSL-105 / webcam).
- **FSL demonstration videos:** No CC BY 4.0 FSL clips are bundled yet; instructors can attach links in Admin Studio → Lesson Media or host FSL-105 clips with attribution.
- **Live camera / mobile device QA:** Automated tests, web export, and Expo Doctor all pass, but physical lighting/distance/iOS/Android camera QA requires running on real devices/browsers with a webcam.

---

## 9. Testing

| Check | Command | Result |
| --- | --- | --- |
| Recognition Acceptance Suite (10/10) | `npm run test:recognition` | **Passed (10/10)** — `0` stray letters in Word/Phrase modes, `0.0%` random-reach FPR, 3-frame dropout bridged, `0.044 ms/frame` dual-hand throughput (~22,860 fps engine ceiling) |
| Core TS + ML parity + Translation tests | `npm run test:core` | **Passed** (Python ↔ TS `landmarks_v1`, `seq_v1` at `16` frames & MLP parity verified) |
| Python ML suite | `ml\.venv\Scripts\python.exe -m pytest ml/tests -q` | **Passed** (`13 passed in 17.14s`, including dropout-bridging & evaluation metrics) |
| TypeScript strict check | `npm run typecheck` | **Passed** (0 errors) |
| ESLint + React Compiler | `npm run lint` | **Passed** (0 errors, 0 warnings) |
| Production Vercel Web SPA build | `npm run build:web` | **Passed** (`dist/` exported cleanly, 1026 modules) |
| Expo project diagnostics | `npx expo-doctor` | **Passed** (`20/20 checks passed`) |
| Live webcam / iOS / Android hardware QA | Manual testing on devices | **Not performed** (headless environment) |

### Before vs. After Refactoring (Measured on Same Synthetic Scenarios)
- **Hello wave + rest:** Before `["5", "hello", "5"]` → After (Word Mode) `["hello"]`
- **Hello wave + 2–3 frame tracking dropout:** Before `["5", "hello", "5"]` + `uncertainCount=1` → After `["hello"]`, `uncertainCount=0`
- **Incomplete 250 ms gesture:** Before `uncertainCount=1` (prematurely classified) → After `[]`, `uncertainCount=0`
- **2-hand HELP + rest:** Before `["A", "help", "A"]` → After (Word Mode) `["help"]`
- **Random slow hand reach:** Before `["5", "A"]` (false positives) → After `[]` (`0.0%` FPR)
- **Sequence-length ablation (unseen-signer GroupShuffleSplit, 7 classes):** `K=8: 0.9143`, `K=12: 0.8857`, **`K=16: 0.9786` (`0.026 ms/seq`)**, `K=20: 0.9857` → selected `SEQ_FRAMES=16` (backward compatible with `12`-frame models).

---

## 10. Next Steps (Priority Order)

1. **Train production ASL models:** Download PopSign ASL v1.0 (CC BY 4.0) or record webcam clips, install `mediapipe` & `opencv-python` into `ml/.venv`, run `ml/extract_sequences_from_videos.py` / `ml/collect_sequences.py` (including `_none`), and run `python ml/train_sequences.py --language asl --group-by-source --install`.
2. **Train production FSL models & add FSL demos:** Download FSL-105 (CC BY 4.0, DOI `10.17632/48y2y99mb9`) or record with Deaf FSL signers, train `assets/models/fsl-seq.json`, and attach authentic FSL video URLs in Admin Studio → Lesson Media.
3. **Manual live-camera & device QA:** Test lighting, camera distances, 1- and 2-hand signs, offline Guest Mode, and permission flows on Web (Chrome/Firefox/Safari), Android, and iOS.
4. **Future accuracy upgrade:** Evaluate MediaPipe Holistic Landmarker (`13.68 MB`) or a lightweight GRU/TCN exported to ONNX/JSON once real datasets are collected.

---

## 11. Next AI Agent Instructions

- **Read first:** `docs/AI_PROGRESS.md`, `docs/AI_HANDOFF.md`, `docs/MODEL_RESEARCH.md`, `AGENTS.md`.
- **Completed — do not repeat:** Phase 1 research, Phase 2 2-hand + `seq_v1` architecture, Phase 3 Sign-to-English engine, Phase 4 English-to-Sign engine, Phase 5 UI integration, and Phase 6 automated tests.
- **Invariants to preserve:**
  - `landmarks_v1` (`features.py` ↔ `recognizer.ts`) and `seq_v1` (`sequence.py` ↔ `sequence.ts`) parity MUST pass `npm run test:core`.
  - Keep `@mediapipe/tasks-vision` as `import type` only + native dynamic `import()` in `HandScannerDom.tsx`.
  - Always feed unmirrored frames into `HandLandmarker`; mirror preview visually only.
  - Keep ASL and FSL strictly separate.
  - Follow React Compiler rules (`experiments.reactCompiler: true`, no `Date.now()` in render scope, no ref reads/writes during render).
  - Never auto-push to GitHub or commit `.env` / large raw datasets.

---

## 12. Development History

| Date / Session | Summary | Key Decisions & Discoveries | Commits |
| --- | --- | --- | --- |
| 2026-12-06 / Session 1 | Inspected repo, measured MediaPipe `.task` sizes, evaluated datasets/licenses, verified 37 Lifeprint ASL URLs, drafted `seq_v1` TS & Python modules, created Windows `ml/.venv`. | Selected MediaPipe Hand Landmarker (`numHands: 2`) + `seq_v1` MLP; PopSign & FSL-105 (CC BY 4.0); rejected WLASL/MS-ASL/ASL Citizen/Gesture Recognizer. | — |
| 2026-12-06 / Session 2 | Recovered session, completed Phases 1–6, embedded direct Lifeprint ASL videos/GIFs, then diagnosed and refactored recognition architecture (`modes.ts`, 8-state `TemporalRecognitionEngine`, cached MediaPipe singleton, direct-DOM hold bar, `SEQ_FRAMES=16`, leak-free `evaluation.py`, and 10/10 acceptance suite). | Root-caused letter/phrase conflicts (unrestricted static classification on moving frames + no mode isolation), dropout aborts (instant reset on 1 null frame), and rAF re-render churn; caught & fixed static duplicate-lock bug via Test #10. | `0247260`, `c18cca7`, `97ac383`, `5ebc245`, `8853a9b`, `4035f47`, `78ec32c`, `6ad7ac0` |
