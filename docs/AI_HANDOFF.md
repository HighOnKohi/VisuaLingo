# VisuaLingo — AI Handoff

- **Objective:** Stable, fluid, mode-isolated beginner ASL & FSL recognition and bidirectional translation (static + 2-hand dynamic signs, English-to-Sign direct Lifeprint ASL videos/clips & admin FSL media).
- **Current Phase:** Recognition architecture refactoring (`6ad7ac0`) and 10/10 acceptance tests **COMPLETE**; ready for multi-signer dataset training (PopSign ASL v1.0 / FSL-105 / webcam) and live-camera hardware QA.
- **Last Completed Task:** Diagnosed baseline conflicts/instability, implemented explicit recognition modes (`Alphabet`, `Word`, `Phrase`, `Practice`), 8-state `TemporalRecognitionEngine` with 220 ms dropout bridging & stillness/cooldown gating, cached MediaPipe singleton + zero-re-render hold bar in `HandScannerDom.tsx`, `SEQ_FRAMES=16` (ablation-verified), leak-free `ml/visualingo_ml/evaluation.py`, and 10/10 `npm run test:recognition`.
- **Current Unfinished Task:** None in code. Next milestone is collecting/extracting multi-signer CC BY 4.0 datasets (including `_none` background class) to replace placeholder JSON models (`assets/models/{asl,fsl}.json`, `{asl,fsl}-seq.json`) and performing live webcam/mobile QA.

## Exact Next Steps
1. Install full Python dependencies into `ml/.venv` (`ml\.venv\Scripts\pip.exe install -r ml/requirements.txt`).
2. Collect/extract multi-signer static & dynamic ASL data (`--source <signer>` + `_none` class) and train with `--group-by-source --install`; inspect printed confusion matrix & `bg_fpr`.
3. Collect/extract multi-signer FSL data (FSL-105 CC BY 4.0 or Deaf FSL signers) and train dedicated `fsl.json` / `fsl-seq.json` (`--group-by-source --install`).
4. Verify live webcam/mobile camera performance (FPS/ms HUD badge, lighting, camera distance, 1- & 2-hand signs, Alphabet/Word/Phrase mode switching).

## Relevant Source Files
- Recognition: `src/recognition/modes.ts`, `src/recognition/temporal-engine.ts`, `src/recognition/sequence.ts`, `src/recognition/recognizer.ts`, `src/recognition/dynamic-starter.ts`, `src/recognition/models.ts`, `src/recognition/HandScannerDom.tsx`, `src/recognition/HandScanner.tsx`
- Translation & UI: `src/content/vocabulary.ts`, `src/translation/sign-to-english.ts`, `src/translation/english-to-sign.ts`, `src/components/SignToEnglishView.tsx`, `src/components/EnglishToSignView.tsx`, `src/components/ResourceEmbed.tsx`
- ML Pipeline: `ml/visualingo_ml/{sequence,evaluation,dataset,training,seq_training,model_io}.py`, `ml/{collect,collect_sequences,extract_sequences_from_videos,train,train_sequences,predict_check}.py`
- Tests: `scripts/test-core.ts`, `scripts/test-recognition-acceptance.ts`, `ml/tests/`

## Known Blockers & Warnings
- `assets/models/{asl,fsl}.json` and `{asl,fsl}-seq.json` are still placeholders; starter static (16+ shapes) and ASL-only starter dynamic (6 signs) work out of the box, while FSL dynamic awaits a trained `fsl-seq.json`.
- Hands-only MediaPipe landmarks cannot observe facial grammar or body touch locations (chin vs. forehead vs. chest).
- Preserve `landmarks_v1` & `seq_v1` Python↔TS parity, lazy browser `import()` for `@mediapipe/tasks-vision`, unmirrored detection frames, ASL/FSL separation, and React Compiler purity.
- Never auto-push to GitHub or commit `.env` / raw datasets.

## Required Verification Commands
```powershell
npm run test:recognition
npm run test:core
ml\.venv\Scripts\python.exe -m pytest ml/tests -q
npm run typecheck
npm run lint
npm run build:web
npx expo-doctor
```
