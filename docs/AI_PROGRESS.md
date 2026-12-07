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

- **Current Phase:** **Admin Studio Live Custom Sign Trainer (Option A — Zero-Video Landmarks-Only + Supabase Sync)** COMPLETE alongside trained ASL static MLP and FSL dynamic GRU models.
- **Completed Phases:**
  - Phase 1: Repository Analysis & Pre-Trained Model Research (`0247260`)
  - Phase 2: Model Integration — 2-hand MediaPipe HandLandmarker + `seq_v1` / `visualingo-seq-v1` dynamic recognition + ASL starter dynamic classifier + Python training/extraction scripts (`c18cca7`)
  - Phase 3: Sign-to-English Translation Engine (`97ac383`)
  - Phase 4: English-to-Sign Translation Engine (`97ac383`)
  - Phase 5: UI Integration — `SignToEnglishView`, `EnglishToSignView`, Camera tab 3-mode switcher, Learn screen quick-launch (`5ebc245`)
  - Phase 6: Automated Testing, Python ↔ TS Parity, Web Build & Expo Doctor Validation (`5ebc245`, `8853a9b`)
  - Lifeprint Direct Video / Clip Embeds & A–Z Letter / Number Previews (`4035f47`, `78ec32c`, `0202784`)
  - Recognition Diagnosis & Refactoring — Explicit Modes (`Alphabet`/`Word`/`Phrase`/`Practice`), 8-State `TemporalRecognitionEngine`, `SEQ_FRAMES=16`, Cached MediaPipe & Direct-DOM Fluidity, Leak-Free ML Evaluation, 10/10 Acceptance Suite (`6ad7ac0`, `e81d3eb`)
  - Internet-Sourced Datasets & Real Model Training — Licensed datasets (FSL-105, Transactional FSL, ASL-Now, PopSign sample), `visualingo-gru-v1`, bundled `assets/models/asl.json` (`98.05%`) & `assets/models/fsl-seq.json` (`96.60%`, `0.00%` OOV FPR), `SignGuideModal` + `SignDemoPlayer` (`65f3c41`, `ef73b34`, `aa44ae2`).
  - **Admin Studio Live Custom Sign Trainer (Option A):** SQL migration `public.custom_signs` (`supabase/migrations/20261207000000_custom_signs.sql`, landmarks-only / zero video stored, RLS + explicit role grants), pure-TS static/dynamic Sakoe-Chiba DTW prototype matcher + multi-take consistency/outlier analyzer (`src/recognition/custom-signs.ts`), `'use dom'` manual multi-take webcam trainer with 2s countdown + live accuracy test + local/CORS video clip trim extractor (`src/components/AdminSignTrainerDom.tsx`, `src/components/AdminSignTrainer.tsx`), Admin Studio **Train Signs** tab, and automatic live Supabase + `AsyncStorage` sync across `HandScanner`, `SignGuideModal` (`Custom AI` badge), `SignToEnglishView`, `EnglishToSignView`, and `Practice`.
- **Ongoing / Optional Next Phases:**
  - Downloading full PopSign ASL v1.0 (CC BY 4.0, ~48 GB image shards or Kaggle/GT MediaPipe landmark parquet) and running `ml/datasets/prepare_popsign.py` + `ml/train_gru.py --language asl --install` to replace the 6-sign ASL dynamic starter heuristic with a full trained `assets/models/asl-seq.json` GRU.
  - Collecting FSL static manual alphabet recordings to combine with Transactional FSL static numbers (`1–9`) into `assets/models/fsl.json`.
  - Physical-device lighting/distance/camera QA on Web, Android, and iOS.
  - Optional future upgrade to MediaPipe Holistic Landmarker (face + pose + hands) for body-location-dependent signs (chin/forehead/chest) and facial grammar.
- **Estimated Completion:** 95% (production ASL static MLP and FSL dynamic GRU trained & bundled from verified MIT / CC BY 4.0 datasets; remaining 5% is optional full 48 GB PopSign ASL dynamic download and live hardware camera QA).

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

- **MediaPipe:** `HandLandmarker` (`@mediapipe/tasks-vision` `^1.3.0`) runs as a cached module singleton (`numHands: 2`) in `HandScannerDom.tsx`, drawing primary (`#1CB0F6`/`#58CC02`) and secondary (`#CE82FF`/`#A5ED6E`) hand skeletons on unmirrored frames.
- **Trained & Bundled Models (Strict Held-Out Test Splits, Zero Leakage):**
  - **`assets/models/asl.json` (`visualingo-mlp-v1`, `146.3 KiB`, `0.016 ms/frame` in TS):** Trained on `sid220/asl-now-fingerspelling` (MIT, 24 static letters `A–Y` excl. `J,Z`; recording-grouped 70/15/15 split: `1,311` train / `281` val / `282` test unique recordings).
    - Train acc `99.73%` (`F1 0.9974`) · Val acc `97.51%` (`F1 0.9728`) · **Held-out Test acc `98.05%` (`macro F1 0.9829`)**, sklearn ↔ NumPy export agreement `1.0000`.
    - Top test confusions: `D→O (2)`, `G→P (2)`, `R→U (2)`, `T→M (2)`, `Y→I (2)`, `S→A (1)`.
    - Non-letter starter labels (`1–9`, `i-love-you`) preserved cleanly in `recognizer.ts` when explicitly requested by Word Mode or Numbers lessons.
  - **`assets/models/fsl-seq.json` (`visualingo-gru-v1`, 1-layer GRU `H=64`, `K=12`, `244.2 KiB`, `0.415 ms/seq` in TS):** Trained exclusively on authentic **FSL-105** (CC BY 4.0, official `train.csv`/`test.csv`) + **Transactional FSL** (CC BY 4.0, stratified 70/15/15) across **19 dynamic FSL signs + `_none` real OOV negatives** (`610` train incl. 1-hand `thank-you` variants / `122` val / `147` held-out test).
    - Train acc `100.0%` · Val acc `95.90%` (`F1 0.9582`) · **Combined Held-out Test acc `96.60%` (`macro F1 0.9557`)**, PyTorch ↔ NumPy export agreement `1.0000`.
    - Per-source held-out test breakdown: **Official FSL-105 `test.csv` (`n=83`): `95.18%` acc (`F1 0.9479`, raw OOV FPR `3.85%`)**; **Transactional FSL test (`n=64`): `98.44%` acc (`F1 0.9832`)**.
    - **1-Hand & 2-Hand `thank-you` (`SALAMAT`) held-out test:** Both **2-hand (`4/4`, `86–92%` conf)** and **1-hand (`4/4`, `85–90%` conf)** recognized reliably.
    - **Runtime-gated (`conf >= 0.60, margin >= 0.20`) on official FSL-105 `test.csv`:** **`0/26 (0.00%)` OOV `_none` false-positive rate**, `54/57 (94.74%)` positive signs accepted & classified accurately.
- **Standalone Benchmarks (Not Overwriting Active Models):**
  - **FSL Static Numbers (`ml/models/fsl-numbers-v1.json`, Transactional FSL `1–9`, `83.8 KiB`):** Recording-grouped 70/15/15 (`270/58/58` recordings) → Val `98.85%` (`F1 0.9894`), **Held-out Test `98.28%` (`F1 0.9879`)**. Kept separate from `assets/models/fsl.json` so FSL Alphabet Mode keeps its manual alphabet starter heuristic until FSL static letter recordings are added.
  - **Transactional FSL 16-class Dynamic GRU vs. MLP (`476/102/103` split):** GRU-H64@K=16 achieved **`98.06%` test acc (`F1 0.9799`, `237.0 KiB`)** vs. MLP@K=16 `96.12%` (`893.1 KiB`); GRU-H64@K=24 reached `99.03%` test acc (`237.0 KiB`) vs. MLP@K=24 `95.15%` (`1,316 KiB`).
  - **FSL-105 Alone (14 classes + `_none`, `267/59/83` split):** GRU-H48@K=16 achieved **`97.59%` test acc (`F1 0.9661`, `158.4 KiB`)** vs. MLP@K=16 `90.36%` (`891.3 KiB`).
- **Remaining Placeholders:**
  - `assets/models/asl-seq.json` remains placeholder (6-sign ASL-only starter dynamic heuristic active); `ml/datasets/prepare_popsign.py` is tested and ready once PopSign ASL v1.0 (CC BY 4.0) full shards/landmarks are downloaded locally.
  - `assets/models/fsl.json` remains placeholder (manual alphabet + numbers `1–9` + `i-love-you` starter heuristic active).
- **Full Dataset Licensing & Attribution:** See [`docs/DATASET_SOURCES.md`](DATASET_SOURCES.md).

---

## 7. Translation Status

- **ASL Vocabulary:** 39 word entries (Greetings, Courtesy, Responses, People, Needs, Emotions, General/Questions) + 26 letters (`A–Z`) + 11 numbers (`0–10`). All 39 ASL word entries embed **just the verified sign video/animation** inline via `ResourceEmbed` (30 oEmbed-verified Lifeprint `[Signs]` YouTube videos, 1 looping MP4, 6 animated GIFs, 2 reference photos) with a "Full Lifeprint page" attribution link in the footer (admin `media_url` takes priority when set).
- **FSL Vocabulary:** 46 distinct FSL word entries with Tagalog/English glosses (including all 19 dynamic FSL signs trained from FSL-105 + Transactional FSL) + 26 manual alphabet letters + numbers `1–5`. Admin-attached `lesson_items.media_url` renders inline via `ResourceEmbed` when present; honest notice shown when video media is not yet attached.
- **Supported Phrases:** 18 ASL phrases and 13 FSL phrases (covering all 11 required beginner examples: *Hello*, *Thank you*, *Please*, *How are you?*, *My name is…* including arbitrary fingerspelled names, *I need help.*, *Good morning.*, *What is your name?*, *Nice to meet you.*, *I am learning sign language.*, *Where is the bathroom?*), plus `"spell <word>"` fingerspelling.
- **Unsupported Expressions:** Explicitly return `status: 'unsupported'` with helpful suggestions — never force word-by-word translations or invent meanings.

---

## 8. Issues and Blockers

- **Hands-only tracking limitation:** `HandLandmarker` tracks 21 points per hand but not face/body landmarks, so signs differentiated mainly by body touch location (e.g., chin vs. forehead vs. chest) or eyebrow grammar require a future Holistic upgrade for high real-world accuracy.
- **Remaining placeholders:** `assets/models/asl-seq.json` (deferred pending ~48 GB PopSign ASL v1.0 download; ASL 6-sign dynamic starter remains active) and `assets/models/fsl.json` (FSL manual alphabet starter remains active).
- **FSL-105 signer metadata:** FSL-105's official `train.csv` / `test.csv` does not expose per-signer IDs in the manifest, so live webcam generalization across unseen camera angles/lighting should still be validated during hardware QA.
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
| 2026-12-06 / Session 2 | Recovered session, completed Phases 1–6, embedded direct Lifeprint ASL videos/GIFs, then diagnosed and refactored recognition architecture (`modes.ts`, 8-state `TemporalRecognitionEngine`, cached MediaPipe singleton, direct-DOM hold bar, `SEQ_FRAMES=16`, leak-free `evaluation.py`, and 10/10 acceptance suite). | Root-caused letter/phrase conflicts (unrestricted static classification on moving frames + no mode isolation), dropout aborts (instant reset on 1 null frame), and rAF re-render churn; caught & fixed static duplicate-lock bug via Test #10. | `0247260`, `c18cca7`, `97ac383`, `5ebc245`, `8853a9b`, `4035f47`, `78ec32c`, `6ad7ac0`, `e81d3eb` |
| 2026-12-06 / Session 3 | Verified licenses & downloaded FSL-105 (CC BY 4.0), Transactional FSL (CC BY 4.0), ASL-Now (MIT), and PopSign sample shard (CC BY 4.0); rejected MS-ASL & ASL Citizen on license; built `ml/datasets/` preprocessors and `visualingo-gru-v1` (PyTorch GRU + pure-NumPy + pure-TS parity); trained & bundled `assets/models/asl.json` (98.05% test) & `assets/models/fsl-seq.json` (96.60% test, 0% gated OOV FPR); authored `docs/DATASET_SOURCES.md`. | Pure-TS `visualingo-gru-v1` outperformed flattened MLP by `+2–7%` test accuracy while cutting JSON size `4×–5.6×` (`165 KiB`) at `0.29 ms/seq` with zero new runtime dependencies; preserved non-letter starter shapes (`1–9`, `i-love-you`) in `recognizer.ts` alongside the 24-letter ASL neural model. | `65f3c41`, `ef73b34` |
| 2026-12-07 / Session 3b | Diagnosed missed live movements (`thank-you`, `no`, `yes`) and user discoverability gap: upgraded `frameSpeed`/`segmentMotionStats` with depth/scale and fingertip articulation velocity (raising real Transactional FSL `no` trigger rate `54.8%→100%`, `yes` `82.5%→100%`), fixed `practice.tsx` dynamic readout wipe, added ASL `thank-you` starter rule, retrained `fsl-seq.json` (`H=64`, `244 KiB`) for both 1-hand & 2-hand `thank-you` (`4/4` each, `0%` gated OOV FPR), exported 43 offline 21-point hand-skeleton demos (`assets/demos/sign-demos.json`, `87.5 KiB`), and added in-app `SignGuideModal` + `SignDemoPlayer`. | Real studio FSL `thank-you` recordings were 90–92% two-handed (breaking 1-hand live webcam attempts) and 2D wrist speed ignored forward Z-depth / finger articulation; both root causes fixed and visually surfaced to users via offline animated demos. | Pending commit |
