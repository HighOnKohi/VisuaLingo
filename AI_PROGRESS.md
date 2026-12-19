# VisuaLingo — AI Engineering Progress & Technical State

> **Last updated:** 2026-12-17
> **Scope:** Strictly **Filipino Sign Language (FSL)** only · **Deep Teal & Warm Slate** visual identity
> **For the next AI developer:** Read this file before touching any code. It treats the local workspace as the single source of truth. Do **not** commit or push unless explicitly requested, and never store personal email addresses anywhere in repo files.

---

## 1. Project Objectives

1. **Recognition Engine Reliability & Static/Dynamic Arbitration**
   - Introduce three primary recognition modes (`Mixed` [default], `Static`, `Dynamic`) with instant mode switching and zero MediaPipe reinitialization.
   - Prevent dynamic signs from emitting stray static letters, eliminate hand-entry velocity spikes causing spurious `uncertain` flashes, add timestamp-aware sequence resampling (`sequenceV1Timed`), and incorporate static top-1/top-2 probability margin calibration.
2. **ML Pipeline & Dataset Quality Tooling (`ml/`)**
   - Mirror `sequence_v1_timed` in Python (`ml/visualingo_ml/sequence.py`), build `ml/visualingo_ml/quality.py` + `ml/inspect_dataset.py` to detect class imbalance, NaNs/zeros, near-duplicate poses, low-motion clips, duration outliers, and single-signer leakage, and add `--min-delta` + undo (`u`) + `--signer` to `ml/collect.py` / `ml/collect_sequences.py`.
3. **Android Performance & Diagnostics Telemetry**
   - Keep full feature parity on Android (`Mixed`, `Static`, `Dynamic`, 21-point GPU skeleton overlay, front/back camera switching, lessons/quizzes, offline recognition) via native CameraX + MediaPipe C++ `LIVE_STREAM`.
   - Expose lightweight `cameraFps`, `fps` (infer FPS), `avgInferMs`, `droppedFrames`, `bufferFrames`, `motionSpeed`, `confidence`, `recognitionLatencyMs`, and `delegate` telemetry to a toggleable dev Performance Monitor panel (hidden by default in production).
4. **Complete UI/UX Redesign (Deep Teal & Warm Slate Academic Identity)**
   - Replace Duolingo-style winding circular lesson paths, 3D bottom-bordered chunky buttons, and neon green accents with a clean **Deep Teal & Warm Slate** design system (`#0F766E` / `#2DD4BF` teal, `#D97706` amber, `#4F46E5` slate-indigo, `#F6F7F5` light neutral / `#0E1318` dark slate surfaces) and `System / Light / Dark` theme preferences.

---

## 2. Phase 1 & Phase 2 — Technical Assessment & Research Summary

| Area | Architecture & Identified Root Causes |
| --- | --- |
| **Camera acquisition & sampling** | Android native `HandTrackerView.kt` binds CameraX `Preview` (≤ 960×720, 4:3, 15–30 fps) + `ImageAnalysis` (`320×240 RGBA_8888`, `STRATEGY_KEEP_ONLY_LATEST`, single-flight `isInferring` gate). Web `HandScannerDom.tsx` & `AdminSignTrainerDom.tsx` open `getUserMedia` (`640×480` desktop preview -> `480×360` inference bitmap with `0.0008` mean XY parity error; `320×240` mobile WebView, ≤ 30 fps) using `requestVideoFrameCallback` (`requestAnimationFrame` fallback), gated strictly by `!tracker.isBusy()` with zero artificial `33ms` beat-frequency throttling. |
| **Landmarks & features** | Unmirrored upright frames → MediaPipe 21×3 landmarks → `landmarks_v1` (63 floats, `'Left'` X-mirror + wrist-centered + max-radius normalized) and `seq_v1` (10 keypoints + wrist position/scale, 67 floats/frame resampled to `T=16` + duration). Added `sequenceV1Timed` / `sequence_v1_timed` to interpolate by real timestamps when frames drop. |
| **Classifiers** | Static: `assets/models/fsl.json` (`visualingo-mlp-v1`, 24 static letters `A–Y` excl. `J,Z`, `146.3 KiB`) + starter geometric rules (`1–9`, `i-love-you`) + custom cosine/RMS matcher. Dynamic: `assets/models/fsl-seq.json` (`visualingo-gru-v1`, 1-layer GRU `H=48`, 19 FSL signs + `_none`, `165.0 KiB`) + custom banded DTW (`T=12`). |
| **Resolved Root Causes** | 1. Added 280 ms hand-entry EMA decay grace (`justEnteredHand` + `startFrames + 2`) so raising a hand to hold a static pose no longer fires `MOVEMENT_STARTED -> uncertain`.<br>2. Guarded `preRoll` pushing behind `this.dynamicEnabled()` so `Static` and `Alphabet` modes maintain `bufferFrames = 0`.<br>3. Added top-1/top-2 probability margin damping (`< 0.08` margin → `0.85x`) and margin-weighted `WeightedPredictionSmoother(6)` (`+15%` hysteresis).<br>4. Prevented `maxHands` toggling (`2` kept active across `Mixed / Static / Dynamic` workspace modes; automatically drops to `1` only for 1-hand Static/Alphabet targets with no published 2-hand custom signs).<br>5. **Web `< 9 FPS` Dip Fix:** Headless Chrome profiling against Windows ANGLE D3D11 proved `@mediapipe/tasks-vision@1.3.0` (`HandLandmarker`) uses WebGL2 (no WebGPU, single-threaded WASM) whose cross-process `OffscreenCanvas` `readPixels` stalls drop 2-hand Worker inference to `5.2–7.8 FPS` (`125–169 ms/f`). Added adaptive GPU-first + background hot-swap to a parallel `WASM XNNPACK ×3` Worker pool (`modelAssetBuffer` shared transfer, strict chronological sequence filtering + `captureTs` forwarding), plus `requestVideoFrameCallback` scheduling (fixing `33 ms` beat-frequency aliasing and high-refresh `cameraFps`/`droppedFrames` double-counting). |
| **Research Grounding** | Follows Google AI Edge / MediaPipe `LIVE_STREAM` asynchronous tracking + GPU/CPU delegate best practices, motion-aware static vs. dynamic routing (*Tanaka & Numao, 2026, MDPI Eng. Proc. 159(1):32*), and timestamp-resampled skeletal GRU classification for low-latency on-device mobile execution. |

---

## 3. Completion Checklist

- [x] Phase 1: Repository inspection & root-cause diagnosis
- [x] Phase 2: Technical research & strategy documentation
- [x] Phase 3: Recognition engine redesign (`Mixed`, `Static`, `Dynamic`, `sequenceV1Timed`, margin calibration, arbitration)
- [x] Phase 4: ML quality audit CLI (`ml/inspect_dataset.py`), `ml/visualingo_ml/quality.py`, `ml/collect.py` & `ml/collect_sequences.py` upgrades, `ml/tests/test_quality.py`
- [x] Phase 5: Native Android perf telemetry (`cameraFps`, `avgInferMs`, `droppedFrames`), zero re-init mode switching, `RecognitionPerfPanel.tsx`, true GPU acceleration + two-hand optimization (Android 12+ `<uses-native-library>` GPU driver declarations, `GpuOptions` shader/model disk cache, `DoubleArray` zero-boxing JSI payloads, tuned 2-hand ROI tracking thresholds), and **Web adaptive GPU + parallel `WASM XNNPACK ×3` worker pool + `requestVideoFrameCallback`** lifting real Chrome 2-hand `Infer FPS` from `< 9 FPS` (`7.8 fps`) to **`25.0 FPS`** (`26.4 FPS` 1-hand, `144 FPS` UI)
- [x] Phase 6: Complete Deep Teal & Warm Slate UI/UX redesign across `theme.ts`, `ui.tsx`, `_layout.tsx`, `index.tsx`, `practice.tsx`, `SignToEnglishView.tsx`, `EnglishToSignView.tsx`, `progress.tsx`, `resources.tsx`, `settings.tsx`, `lesson/[id].tsx`, `quiz/[id].tsx`, `resource/[id].tsx`
- [x] Illustrated Hand Overlay Previews (Preview-Only): Replaced the stick-figure skeleton in `SignDemoPlayer.tsx` with a solid anatomical hand overlay (`hand-overlay-geometry.ts` + Web SVG `HandOverlayStage.web.tsx` + pure RN `<View>` `HandOverlayStage.tsx`) featuring warm primary vs. cool slate secondary hand palettes, tapered phalanges, joint creases, fingertip highlights, wrist cuffs, and dynamic motion paths — while keeping all camera capturing/recognition overlays skeletal (`HandScannerDom.tsx`, `NativeHandScanner.tsx`, `HandOverlayView.kt`, `AdminSignTrainerDom.tsx`, `NativeAdminSignTrainer.tsx`)
- [x] Mobile Button Overflow & Tab-Bar Hardening: Fixed nested flex-row wrapping/shrink (`minWidth: 0`, `flexShrink: 1`, `maxWidth: '100%'`, `flexWrap: 'wrap'`, `flexBasis`) across `ui.tsx`, `admin.tsx`, `AdminPrimitives.tsx`, `AdminBulkBar.tsx`, `AdminBuiltInSigns.tsx`, `AdminSignTrainer.tsx`, `AdminAccountManager.tsx`, `practice.tsx`, `SignToEnglishView.tsx`, `EnglishToSignView.tsx`, `SignGuideModal.tsx`, `SignPreview.tsx`, `index.tsx`, `lesson/[id].tsx`, and `settings.tsx`, and increased bottom tab bar height (`64 + bottomPad`) in `(tabs)/_layout.tsx` so labels never clip — verified in Chrome at `360×780` and `390×844` with zero overflowing controls (`scrollW === W`) and `0` console errors
- [x] Personal Account Management (`/account`): Added pure validation/formatting helpers (`src/lib/account.ts`), idempotent self-service RPC migration (`supabase/migrations/20261219000000_personal_account_management.sql`: `reset_own_progress()` & `delete_own_account()` protecting DB-only `is_app_manager`), `api.ts` + `AppContext.tsx` account actions, full `src/app/account.tsx` screen (display-name editor with initials avatar, change password with strength meter + reauth OTP support + reset-link fallback, change email, session scopes, cloud progress reset, and guarded account deletion), and wired `Manage account` + initials avatar in `settings.tsx`
- [x] Auth UX Polish (`auth.tsx`, `reset-password.tsx`): Removed avatar URL/upload UI and `validateAvatarUrl`; added accessible eye/eye-off password visibility toggles on Sign-In, Sign-Up, and Reset Password inputs; added upfront sign-up email verification banner (`AdminBanner tone="info"`) and clearer post-signup confirmation banner naming the submitted email
- [x] Android APK Embedded Video Fix (`src/lib/embeds.ts`, `src/components/ResourceEmbed.tsx`, `src/app/(tabs)/admin.tsx`): Wrapped native YouTube/Vimeo/direct `<video>` embeds in full-bleed HTML with `baseUrl: 'https://com.visualingo.app/'` and `strict-origin-when-cross-origin` referrer policy (fixing YouTube Error 153), enabled `androidLayerType="hardware"`, `allowsProtectedMedia`, `mediaPlaybackRequiresUserAction={false}`, `mixedContentMode="compatibility"`, `thirdPartyCookiesEnabled`, `opacity: 0.99`, automatic `youtube.com` fallback on Error 152/153, error/retry UI overlay, and full-width admin embed preview
- [x] Release APK & Complete System Documentation: Built and verified signed universal release APK (`android/app/build/outputs/apk/release/app-release.apk`, `207.29 MB`, `2026-12-19 09:51:30 +08:00`, APK Signature Scheme v2 verified) containing all auth/account and Android embedded video fixes; exported polished PDF documentation at `docs/VisuaLingo_System_Documentation.pdf` from `docs/VisuaLingo_System_Documentation.md`
- [x] Admin Studio UI Overhaul (Operate-mode Workspace): Added browser surface CSS tokens (`src/global.css`), reusable Operate-mode primitives (`AdminPrimitives.tsx`: `AdminBanner`, `AdminSearchBar`, `AdminSegmentedFilter`, `AdminStatStrip`, `AdminEditorSheet`, `AdminField`, `AdminActionFooter`), responsive Desktop left nav rail (`>= 920px`) + horizontal Mobile tab strip (`< 920px`), directory-first Resources & Categories flows with collapsible editors and 2-tier mobile rows, 2-column Master-Detail Lessons split (`>= 920px`), Library/Train switcher + 3-step stepper in `AdminSignTrainer.tsx` (removing emoji flag icons), inline stat/segmented polish in `AdminBuiltInSigns.tsx` and `AdminAccountManager.tsx` (2-col permission grid + unsaved badge), and tabular numerals/150ms button transitions in `AdminSignTrainerDom.tsx`/`NativeAdminSignTrainer.tsx`
- [x] Phase 8: Expanded unit tests, 15-scenario recognition acceptance suite, pytest suite, native Kotlin compile check, `expo-doctor`, and Web SPA production export
- [x] Phase 9 & 10: Final review & complete `AI_PROGRESS.md` snapshot

---

## 4. Files Added & Modified

### Added
- `AI_PROGRESS.md` — Living engineering state & handoff tracker
- `ml/visualingo_ml/quality.py` — Static & sequence CSV quality auditor
- `ml/inspect_dataset.py` — Dataset audit CLI (`--static`, `--sequences`, `--json`)
- `ml/tests/test_quality.py` — Tests for `sequence_v1_timed` & CSV quality checks
- `src/components/RecognitionPerfPanel.tsx` — Collapsible developer performance monitor panel
- `src/components/hand-overlay-geometry.ts` — Shared 21-landmark anatomical hand geometry engine (sequence-stable scaling, SVG palm silhouette + tapered capsules + wrist cuff + joint creases + nails + motion trails, zero native deps)
- `src/components/HandOverlayStage.tsx` — Pure React Native `<View>` 2-pass silhouette hand overlay renderer for Android & iOS previews
- `src/components/HandOverlayStage.web.tsx` — Web inline SVG illustrated hand overlay renderer with gradient palm fill, shadow separation for 2-hand signs, and directional motion arcs
- `src/components/AdminPrimitives.tsx` — Shared Operate-mode Admin Studio components (`AdminBanner`, `AdminSearchBar`, `AdminSegmentedFilter`, `AdminStatStrip`, `AdminEditorSheet`, `AdminField`, `AdminActionFooter`)
- `src/lib/account.ts` — Pure personal account validation/formatting helpers (display name, email change, password change/strength, error checks)
- `src/app/account.tsx` — Self-service personal account management screen (profile, password, email, sessions, reset progress, delete account)
- `supabase/migrations/20261219000000_personal_account_management.sql` — Idempotent `SECURITY DEFINER` RPCs `reset_own_progress()` and `delete_own_account()`
- `src/recognition/web-gpu-tracker.ts` — Shared adaptive classic Web Worker tracker: probes WebGL2 capability, starts with `WebGL2 GPU (Worker)`, hot-swaps in background to a parallel `WASM XNNPACK ×2..3` worker pool (shared `modelAssetBuffer` transfer, chronological `seq` ordering, `captureTs` preservation, post-promotion rollback guard) when ANGLE D3D11 stalls 2-hand frames, plus main-thread WebGL2 fallback & IMAGE-mode GPU extractor

### Modified (Recognition, ML & Native Android)
- `src/recognition/modes.ts` — Added `PrimaryRecognitionMode` (`mixed` [default], `static`, `dynamic`) & mode filtering
- `src/recognition/sequence.ts` — Added `sequenceV1Timed` & segment `timestamps`
- `src/recognition/recognizer.ts` — Added top-1/top-2 probability `margin` calculation & damping
- `src/recognition/models.ts`, `src/recognition/custom-signs.ts` — Switched dynamic evaluation to `sequenceV1Timed`
- `src/recognition/temporal-engine.ts` — Added Mixed/Static/Dynamic arbitration, hand-entry EMA tail grace, `dynamicEnabled()` guard on `preRoll`, margin-weighted smoother, and telemetry outputs
- `src/translation/sign-to-english.ts`, `src/content/sign-demos.ts` — Support `mixed`, `static`, `dynamic` translation & catalog filtering
- `src/recognition/HandScannerDom.tsx`, `src/recognition/NativeHandScanner.tsx`, `src/recognition/HandScanner.tsx`, `src/components/AdminSignTrainerDom.tsx` — Adaptive Web worker pipeline + `requestVideoFrameCallback` scheduling (zero `33 ms` aliasing, accurate `lastSeenVideoTime` telemetry, `captureTs` temporal alignment, 1-hand `numHands` optimization when safe), zero re-init mode switching, rich perf telemetry (`~2 Hz`), TypedArray `DoubleArray` landmark compatibility, Deep Teal skeleton/HUD accents
- `modules/visualingo-hand-tracker/android/src/main/AndroidManifest.xml`, `plugins/withAndroidHandTrackerModel.js` — Added optional (`required="false"`) OpenCL/Mali/PVR/GLESv3 `<uses-native-library>` entries + hardware acceleration so Android 12+ allows MediaPipe `Delegate.GPU`
- `modules/visualingo-hand-tracker/android/src/main/java/com/visualingo/handtracker/HandTrackerView.kt` — Added `BaseOptions.DelegateOptions.GpuOptions` shader/model disk cache in `codeCacheDir`, 3-error GPU resilience, tuned 2-hand tracking confidence thresholds (`0.50/0.40/0.35`), unboxed `DoubleArray(63)` landmark events, and `cameraFps`/`avgInferMs`/`droppedFrames` telemetry
- `modules/visualingo-hand-tracker/android/src/main/java/com/visualingo/handtracker/HandOverlayView.kt` — Updated skeleton stroke/joint colors to Deep Teal & Warm Slate palette
- `modules/visualingo-hand-tracker/index.ts` — Extended `NativeLandmarksEvent` perf fields & `ArrayLike<number>` point payload type
- `ml/visualingo_ml/sequence.py`, `ml/collect.py`, `ml/collect_sequences.py` — Added `sequence_v1_timed`, `--min-delta`, `--signer` alias, and `u` undo key

### Modified (UI/UX Redesign & Settings)
- `src/global.css`, `src/lib/local-store.ts`, `src/constants/theme.ts`, `src/hooks/use-theme.ts`, `src/context/AppContext.tsx`, `src/app/_layout.tsx`
- `src/components/ui.tsx`, `src/components/AdminPrimitives.tsx`, `src/components/SignToEnglishView.tsx`, `src/components/EnglishToSignView.tsx`, `src/components/SignDemoPlayer.tsx`, `src/components/SignPreview.tsx`, `src/content/vocabulary.ts`
- `src/components/AdminBulkBar.tsx`, `src/components/AdminBuiltInSigns.tsx`, `src/components/AdminAccountManager.tsx`, `src/components/AdminSignTrainer.tsx`, `src/components/AdminSignTrainerDom.tsx`, `src/components/NativeAdminSignTrainer.tsx`
- `src/app/(tabs)/_layout.tsx`, `src/app/(tabs)/index.tsx`, `src/app/(tabs)/practice.tsx`, `src/app/(tabs)/progress.tsx`, `src/app/(tabs)/resources.tsx`, `src/app/(tabs)/settings.tsx`, `src/app/(tabs)/admin.tsx`
- `src/app/lesson/[id].tsx`, `src/app/quiz/[id].tsx`, `src/app/resource/[id].tsx`
- `scripts/test-core.ts`, `scripts/test-recognition-acceptance.ts`

---

## 5. Exact Verification & Benchmark Results

All checks below ran after the final code edit (except `ml pytest`, `inspect_dataset.py`, and `expo-doctor`, which ran immediately before the final 2-line `preRoll` edit in `temporal-engine.ts` — none of their inputs changed afterward; `build:web` completed while the same TS tests ran after the final edit):

| Check Command | Result | Observed Details |
| --- | --- | --- |
| `npm run typecheck` | **PASS (exit 0)** | `tsc --noEmit` — 0 TypeScript errors across all app/recognition/translation files |
| `npm run lint` | **PASS (exit 0)** | `expo lint` (React Compiler enabled) — 0 errors, 0 warnings |
| `npm run test:core` | **PASS (exit 0)** | Verified streak math, safe embeds, `landmarks_v1`, `seq_v1`, `sequence_v1_timed`, MLP & GRU Python ↔ TS parity, `mixed`/`static`/`dynamic` modes, built-in sign toggles, App Manager permissions, hand-overlay preview geometry across all 57 bundled FSL demos, and personal account validation helpers |
| `npm run test:recognition` | **PASS (15/15)** | Scenarios 1–15 passed (FPR = `0.0%`, Mixed arbitration, Static shift tolerance + wave ignore, Dynamic static-suppression, live mode switch buffer reset, fast hand-entry grace, mirror invariance); measured throughput **`0.034 ms/frame (~29668 fps ceiling)`** over 1000 dual-hand frames |
| Chrome Visual & Layout Audit (`dist/` at `1280×800`, `390×844` & `360×780`) | **PASS (exit 0)** | Verified `/`, `/practice` (`Recognize`, `Lookup`, `Practice Workspace`), `/resources`, `/progress`, `/settings`, `/account`, `/admin`, Lessons (`H`, `J`, `L`, `O`, `S`), and `Sign Guide` 2-hand overlays in headless Chrome (`scrollWidth <= innerWidth`, `overflowingControls: []`, all 5 bottom tab labels unclipped with 15px margin, `0` console/runtime errors) |
| `ml\.venv\Scripts\python.exe -m pytest ml/tests -q` | **PASS (17/17)** | All Python feature, sequence, GRU, quality inspection, and synthetic pipeline tests passed (`68.23s`; no Python files edited after) |
| `ml\.venv\Scripts\python.exe ml/inspect_dataset.py --sequences ml/data/fsl/fsl105_train_sequences.csv --static ml/data/fsl/transactional_fsl_numbers_static.csv` | **PASS (exit 0)** | Surfaced real dataset findings: static numbers CSV has `1158` rows (`596` / `51.5%` near-dups, `Left: 1155, Right: 3`, no `_none`); FSL-105 train CSV has `326` clips (`15` classes, `6.1x` imbalance ratio, `0` low-motion, `0` duration outliers) |
| Live Chrome E2E Benchmark (`web-gpu-tracker.ts`, AMD Radeon ANGLE D3D11 + 16-core CPU) | **PASS (exit 0)** | Init `592ms` (`WebGL2 GPU (Worker)`) -> background auto-promotion to `WASM XNNPACK ×3`; steady 2-hand moving stream: **`25.0 Infer FPS`** (`camFPS=30.0`, `2H=100%`, `UI=144fps`, `maxRafGap=14ms` vs baseline `7.8 FPS`); steady 1-hand static: **`26.4 Infer FPS`** (`camFPS=30.4`, `1H+=100%`) |
| `npm run build:web` | **PASS (exit 0)** | `expo export -p web` exported production SPA to `dist/` (`1048` modules bundled cleanly, React Compiler enabled) |
| `.\gradlew.bat :visualingo-hand-tracker:compileReleaseKotlin --no-daemon` | **PASS (exit 0)** | Compiled `HandTrackerView.kt` (`GpuOptions`, `DoubleArray`, 2-hand confidence tuning) & `HandOverlayView.kt` cleanly under Android Studio JBR 21 in `1m 14s` |
| `npx expo-doctor` | **19/20 passed** | 1 pre-existing warning check for minor/patch SDK 58 version drift (`expo`, `expo-router`, `expo-camera`, `expo-status-bar`, `react-native`, etc. — intentionally untouched to avoid unrequested dependency churn) |

---

## 6. Known Limitations & Android Verification Status

- **Physical Android Device Validation Remaining:** `adb devices` reported 0 attached devices during this session. While the native Android Kotlin module (`:visualingo-hand-tracker:compileReleaseKotlin`) compiled cleanly and all JS/TS/React Compiler checks passed, the following still need live physical-device QA:
  1. Runtime camera permission prompt, preview rendering, and CameraX front/back lens flip under Android 13–15.
  2. Real-world FPS / thermal behavior using the new **Profile → Performance Monitor** toggle across `Mixed`, `Static`, and `Dynamic` modes.
  3. Touch ergonomics & safe-area spacing verification across small-screen phones, lessons, quizzes, and navigation away/back to Camera.
- **Model & Dataset Limitations:**
  - `assets/models/fsl.json` covers 24 static letters (`A–Y` excl. `J,Z`); numbers `1–9` and `i-love-you` still rely on the geometric starter classifier unless retrained or added via Admin Custom Signs.
  - `ml/data/fsl/transactional_fsl_numbers_static.csv` contains 51.5% near-duplicate consecutive poses and strong left-handedness skew (`1155:3`), which is why `ml/collect.py --min-delta` was added for future multi-signer data collection.
  - Hands-only MediaPipe landmarks cannot distinguish body-location-only signs (chin vs. forehead vs. chest).

---

## 7. Continuation Instructions for Next AI Developer

1. Run `npm run typecheck; npm run lint; npm run test:core; npm run test:recognition` to confirm green baseline.
2. When a physical Android device or emulator is attached, run `npm run android:release:arm64` (or `npx expo run:android`) using JDK 21 (`C:\Program Files\Android\Android Studio\jbr`), enable **Profile → Performance Monitor**, and validate real-device `Camera FPS`, `Infer FPS`, `Avg Infer`, `Dropped`, and `Mixed / Static / Dynamic` switching.
3. To improve static number & alphabet robustness further, collect multi-signer diverse samples using `ml/collect.py --signer <id> --min-delta 0.04` and audit with `ml/inspect_dataset.py` before retraining.
