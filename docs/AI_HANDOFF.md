# VisuaLingo — AI Handoff

- **Objective:** Bidirectional beginner ASL & FSL learning and translation powered by on-device MediaPipe 2-hand tracking (`landmarks_v1` static + `seq_v1` dynamic) and verified English-to-Sign demonstrations.
- **Current Phase:** Phases 1–6 software implementation & automated verification **COMPLETE**; ready for real-world dataset training (PopSign ASL v1.0 / FSL-105) and physical-device camera QA.
- **Last Completed Task:** Integrated `SignToEnglishView` & `EnglishToSignView` into `src/app/(tabs)/practice.tsx` and `src/app/(tabs)/index.tsx` (`5ebc245`), verified all 6 checks (`typecheck`, `lint`, `test:core` with Python↔TS parity, `pytest` 13/13, `build:web`, `expo-doctor` 20/20), and updated docs.
- **Current Unfinished Task:** None in code. Next milestone is collecting/extracting CC BY 4.0 datasets to replace placeholder JSON models (`assets/models/{asl,fsl}.json`, `assets/models/{asl,fsl}-seq.json`) and performing live webcam/mobile QA.

## Exact Next Steps
1. Install `mediapipe` and `opencv-python` into `ml/.venv` (`ml\.venv\Scripts\pip.exe install -r ml/requirements.txt`).
2. Extract or record ASL clips (`ml/extract_sequences_from_videos.py` on PopSign ASL v1.0 or `ml/collect_sequences.py` including `_none`) and run `ml/train_sequences.py --language asl --group-by-source --install`.
3. Extract or record FSL clips (`FSL-105` CC BY 4.0 or Deaf FSL signers) and run `ml/train_sequences.py --language fsl --group-by-source --install`.
4. Attach authentic FSL demo videos in Admin Studio → Lesson Media.
5. Run live camera QA (lighting, distance, 1-hand & 2-hand signs, offline Guest Mode) on Web, Android, and iOS.

## Relevant Source Files
- Research & Progress: `docs/MODEL_RESEARCH.md`, `docs/AI_PROGRESS.md`, `docs/ML_PIPELINE.md`, `AGENTS.md`
- Recognition: `src/recognition/recognizer.ts`, `src/recognition/sequence.ts`, `src/recognition/dynamic-starter.ts`, `src/recognition/models.ts`, `src/recognition/HandScannerDom.tsx`, `src/recognition/HandScanner.tsx`
- Translation: `src/content/vocabulary.ts`, `src/translation/sign-to-english.ts`, `src/translation/english-to-sign.ts`
- UI: `src/components/SignToEnglishView.tsx`, `src/components/EnglishToSignView.tsx`, `src/app/(tabs)/practice.tsx`, `src/app/(tabs)/index.tsx`
- ML Pipeline: `ml/collect_sequences.py`, `ml/extract_sequences_from_videos.py`, `ml/train_sequences.py`, `ml/visualingo_ml/sequence.py`, `ml/tests/test_sequence.py`

## Known Blockers & Warnings
- `assets/models/{asl,fsl}.json` and `{asl,fsl}-seq.json` are currently placeholders; starter static (16+ shapes) and ASL-only starter dynamic (6 signs) work out of the box, while FSL dynamic requires a trained `fsl-seq.json`.
- Hands-only MediaPipe landmarks cannot see face/chest touch locations (chin vs. forehead); consider MediaPipe Holistic as a future upgrade.
- Never statically value-import `@mediapipe/tasks-vision`, always feed unmirrored frames to `HandLandmarker`, keep ASL/FSL strictly separate, and obey React Compiler rules.
- Never auto-push to GitHub or commit `.env` / raw datasets.

## Required Verification Commands
```powershell
npm run typecheck
npm run lint
npm run test:core
ml\.venv\Scripts\python.exe -m pytest ml/tests -q
npm run build:web
npx expo-doctor
```
