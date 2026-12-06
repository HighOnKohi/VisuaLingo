# VisuaLingo — AI Handoff

- **Objective:** Integrate pre-trained MediaPipe 2-hand tracking + static/dynamic sign recognition (`landmarks_v1` + `seq_v1`), Sign-to-English camera translation, and English-to-Sign (ASL & FSL) demonstration translation without breaking existing lessons, quizzes, offline Guest Mode, or Web/Mobile builds.
- **Current Phase:** Phase 2 — Model Integration (Dynamic & 2-Hand Recognition)
- **Last Completed Task:** Phase 1 repo analysis + pre-trained model/dataset research (`docs/MODEL_RESEARCH.md`), `seq_v1` core math in `src/recognition/sequence.ts` & `ml/visualingo_ml/sequence.py`, and `ml/train_sequences.py`.
- **Current Unfinished Task:** Wiring 2-hand tracking + dynamic recognition into `HandScannerDom.tsx` / `models.ts`, adding Python sequence collection/extraction scripts & tests, then building Phases 3–6 (Sign-to-English, English-to-Sign, UI, verification).

## Exact Next Steps
1. Commit Milestone 1 docs (`docs/MODEL_RESEARCH.md`, `docs/AI_PROGRESS.md`, `docs/AI_HANDOFF.md`).
2. Add `assets/models/{asl,fsl}-seq.json`, `src/recognition/dynamic-starter.ts`, update `src/recognition/models.ts`, `HandScannerDom.tsx`, and `HandScanner.tsx` (`numHands: 2` + `MotionSegmenter`).
3. Add `ml/collect_sequences.py`, `ml/extract_sequences_from_videos.py`, `ml/tests/test_sequence.py`, and cross-language `seq_v1` parity in `scripts/test-core.ts`.
4. Implement `src/content/vocabulary.ts`, `src/translation/sign-to-english.ts`, `src/translation/english-to-sign.ts`, and unit tests.
5. Integrate `SignToEnglishView.tsx` & `EnglishToSignView.tsx` into `src/app/(tabs)/practice.tsx` and link from `src/app/(tabs)/index.tsx`.
6. Run full verification (`typecheck`, `lint`, `test:core`, `pytest`, `build:web`, `expo-doctor`) and update docs.

## Relevant Files
- Docs: `AGENTS.md`, `docs/MODEL_RESEARCH.md`, `docs/AI_PROGRESS.md`, `docs/ML_PIPELINE.md`
- Recognition: `src/recognition/recognizer.ts`, `src/recognition/sequence.ts`, `src/recognition/models.ts`, `src/recognition/HandScannerDom.tsx`, `src/recognition/HandScanner.tsx`
- ML Pipeline: `ml/visualingo_ml/sequence.py`, `ml/visualingo_ml/model_io.py`, `ml/visualingo_ml/seq_dataset.py`, `ml/visualingo_ml/seq_training.py`, `ml/train_sequences.py`
- Tests: `scripts/test-core.ts`, `ml/tests/`

## Known Blockers & Warnings
- Never value-import `@mediapipe/tasks-vision` (Metro fails on dynamic `import()` inside `vision_bundle.mjs`).
- Always pass **unmirrored** frames to MediaPipe `HandLandmarker`; mirror preview visually only.
- Keep ASL and FSL strictly separate; never reuse ASL word classifiers/heuristics for FSL.
- Never fabricate model accuracy or commit `.env` / large datasets / secrets.
- Never push to GitHub automatically.

## Required Verification Commands
```powershell
npm run typecheck
npm run lint
npm run test:core
ml\.venv\Scripts\python.exe -m pytest ml/tests -q
npm run build:web
npx expo-doctor
```
