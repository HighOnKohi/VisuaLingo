# VisuaLingo — On-Device Model Architecture & Research

_Last updated: 2026-12-08._

This document summarizes the on-device ML architecture decisions for VisuaLingo's **Filipino Sign Language (FSL)** recognition pipeline.

---

## 1. Architecture Summary

| Component | Choice | Rationale |
| --- | --- | --- |
| Hand tracking backbone | **MediaPipe Hand Landmarker** (`numHands: 2`) — Native CameraX + MediaPipe C++ on Android (`modules/visualingo-hand-tracker`), `@mediapipe/tasks-vision` WASM/WebGL on Web/iOS | Apache-2.0, 7.8 MB float16 model, 21 3D landmarks per hand, high-FPS on mobile and browser without server round-trips. |
| Static handshapes | `landmarks_v1` (63 floats) + `visualingo-mlp-v1` (`assets/models/fsl.json`) + geometric fallback (`1–9`, `i-love-you`) | `146.3 KiB`, `0.016 ms/frame` in pure TypeScript, verified Python ↔ TS parity (`npm run test:core`). |
| Dynamic (movement) signs | `seq_v1` (12 frames × 67 dims + duration) + `visualingo-gru-v1` (`assets/models/fsl-seq.json`) | 1-layer unidirectional GRU (`H=48`, `165.0 KiB`, `0.29 ms/sequence` in pure TypeScript), `96.60%` held-out FSL test accuracy, `0.00%` runtime-gated OOV FPR, zero extra WASM/TFLite runtime. |
| Admin live custom signs | Few-shot `landmarks_v1` cosine/RMS (static) & Sakoe-Chiba banded DTW over `seq_v1` (dynamic) stored in `public.custom_signs` | Zero video storage, instant rollout to learners with offline `AsyncStorage` caching. |
| Training data (FSL dynamic) | **FSL-105** (CC BY 4.0) + **Transactional FSL** (CC BY 4.0) + webcam collection | Verified CC BY 4.0 licensing; authentic Filipino Sign Language corpora. |

---

## 2. Evaluated Runtimes & Approaches

- **Pure TypeScript MLP + GRU (`visualingo-mlp-v1`, `visualingo-gru-v1`) — Selected:** Compact JSON weights (~146–165 KiB), sub-millisecond inference, identical math on Android, iOS, and Web with automated Python ↔ TypeScript numerical parity tests (`npm run test:core`).
- **TFLite / ONNX Runtime Web — Deferred:** Adds several MB of binary/WASM runtime overhead for models that run in `< 0.3 ms` in plain TypeScript.
- **MediaPipe Holistic Landmarker — Future Upgrade:** Would add face + pose landmarks (543 total) to distinguish body-location-dependent signs (chin vs. forehead vs. chest) and facial grammar (eyebrow movement for questions).

---

## 3. Demonstration Media (English → Sign & Sign Guide)

- **Bundled 21-point Animated Hand Skeleton Demos (`assets/demos/sign-demos.json`):** Offline animated demos covering all 26 manual alphabet letters (`A–Z`), numbers `0–10`, `i-love-you`, and all 19 trained FSL dynamic signs, rendered by `SignDemoPlayer.tsx`.
- **Admin-attached Lesson Media & Custom Sign Tutorial Links:** Optional YouTube / direct video / image URLs attached per sign in Admin Studio and rendered via `ResourceEmbed.tsx`.

---

## 4. Known Limitations

1. Hands-only landmarks cannot observe body contact location (chin vs. forehead vs. chest) or non-manual facial grammar (eyebrows/headshake).
2. MediaPipe `Left`/`Right` labels assume mirrored camera frames; VisuaLingo runs detection on **unmirrored** frames consistently in both Python training and runtime inference.
3. Two-handed dynamic sequences preserve ordered `(Right, Left)` hand slots; single-hand static and dynamic signs are mirror-normalized across left and right hands.
