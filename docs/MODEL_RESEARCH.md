# VisuaLingo — Pre-Trained Model & Dataset Research

_Last updated: 2026-12-06 (session 1). Sizes marked **measured** were checked with HTTP HEAD requests on that date; everything else is cited from the source or marked "not verified"._

> [!IMPORTANT]
> No accuracy number in this document was measured by us unless it says so. Do **not** copy third-party leaderboard numbers into the app as if they described VisuaLingo.

---

## 1. Summary of decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Hand tracking backbone | **MediaPipe Hand Landmarker** (already integrated) — extended from 1 to **2 hands** | Apache-2.0 pre-trained model, already running on web/iOS/Android through the `'use dom'` scanner, 7.8 MB, 21 landmarks per hand. Replacing it would gain nothing. |
| Static handshapes | Keep `landmarks_v1` + `visualingo-mlp-v1` + built-in starter heuristic | Already works, has Python↔TS parity tests. |
| Dynamic (movement) signs | **New `seq_v1` features + `visualingo-seq-v1` model**: a small MLP over a time-resampled landmark sequence (12 frames × 2 hands + trajectory + duration) | Trainable with the existing scikit-learn stack, runs in pure TypeScript with the existing `mlpForward`, no new runtime dependency, small JSON (~0.3–0.6 MB). |
| Training data, ASL | **PopSign ASL v1.0** (CC BY 4.0) videos → our own landmark extraction, plus webcam collection | Clear license, 250 isolated signs incl. hello/bye/please/thankyou/yes/no/water/food/drink/happy/sad/bad. |
| Training data, FSL | **FSL-105** (CC BY 4.0) videos → our own landmark extraction, plus webcam collection with FSL signers | The only clearly licensed FSL video dataset found. ASL models are **not** reused for FSL. |
| Rejected for now | TFLite ISLR winning models, ONNX Runtime Web, MediaPipe Gesture Recognizer, WLASL / MS-ASL / ASL Citizen | See §3. |

---

## 2. Evaluated models & runtimes

| Model / runtime | Source | Sign language | Vocabulary | Static / dynamic | Weights available | Framework | Size | License | Integration difficulty | Fit with VisuaLingo |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **MediaPipe Hand Landmarker** (float16 v1) | https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker | Language-agnostic (hand pose only) | 21 landmarks × up to N hands | Per frame (enables both) | Yes (`hand_landmarker.task`) | MediaPipe Tasks (WASM/WebGL in browser; Python) | **7,819,105 B (measured)** | Apache-2.0 | Already integrated | **Selected** (backbone). Now `numHands: 2`. |
| MediaPipe Gesture Recognizer (default) | https://ai.google.dev/edge/mediapipe/solutions/vision/gesture_recognizer | None (generic gestures) | 7 gestures + None: Closed_Fist, Open_Palm, Pointing_Up, Thumb_Down, Thumb_Up, Victory, ILoveYou | Static | Yes | MediaPipe Tasks | **8,373,440 B (measured)** | Apache-2.0 | Low | **Rejected**: only `ILoveYou` maps to a real sign and the starter heuristic already covers it; would add a second 8 MB download for no vocabulary gain. Custom training via Model Maker is equivalent to our `visualingo-mlp-v1` static path. |
| MediaPipe Holistic Landmarker | https://ai.google.dev/edge/mediapipe/solutions/vision/holistic_landmarker | Language-agnostic | 543 landmarks (face, pose, hands) | Per frame | Yes | MediaPipe Tasks | **13,683,609 B (measured)** | Apache-2.0 | Medium–high (heavier per-frame cost on mobile WebViews) | **Deferred**: needed for location-dependent signs (chin, forehead, chest). Documented as the next upgrade once the hands-only pipeline is validated. |
| Kaggle "Google – Isolated Sign Language Recognition" winning solutions (e.g. 1st place, hoyso48) | https://github.com/hoyso48/Google---Isolated-Sign-Language-Recognition-1st-place-solution | ASL | 250 signs | Dynamic | Code public (MIT per repo); trained weights **not verified** as published | TensorFlow → TFLite | Not verified | Code MIT; trained on competition data whose redistribution terms were **not verified** | High: needs Holistic (543 landmarks) + a TFLite runtime inside the DOM WebView (`@tensorflow/tfjs-tflite`) | **Rejected for now**: unverified weights/data terms and heavy runtime. The 250-sign vocabulary is reproduced via PopSign (same source data, CC BY 4.0). |
| TensorFlow Lite (generic) | https://www.tensorflow.org/lite | — | — | — | — | TFLite / LiteRT | Runtime: several MB (not measured) | Apache-2.0 | Web: tfjs-tflite WASM; Native: `react-native-fast-tflite` requires a dev build and does not run inside the DOM WebView where frames live | **Not needed yet**: our classifiers are tiny MLPs; pure TS inference is simpler and identical on all platforms. Revisit if a GRU/Transformer is trained. |
| ONNX / ONNX Runtime Web | https://onnx.ai/ , https://onnxruntime.ai/ | — | — | — | — | onnxruntime-web (WASM/WebGPU) | Runtime WASM several MB (not measured) | MIT | Medium | **Not needed yet**: same reasoning as TFLite. A good path if a PyTorch GRU/TCN sequence model is trained later (export to ONNX → onnxruntime-web inside `HandScannerDom`). |
| sklearn `MLPClassifier` → JSON (`visualingo-mlp-v1`, `visualingo-seq-v1`) | this repo, `ml/` | ASL and FSL (separate models) | Whatever is collected | Static and dynamic | Produced locally | scikit-learn → pure TS | ~150–600 KB JSON | Project license (MIT) | Already integrated | **Selected** for both static and dynamic classifiers. |

### Temporal approaches considered

| Approach | Verdict |
| --- | --- |
| Fixed-length resampled sequence → MLP (`visualingo-seq-v1`) | **Implemented.** Captures trajectory, direction, hand-shape changes, two-hand relative position and duration. Trainable in seconds on CPU. Weakness: less robust to tempo variation than recurrent models; mitigated by resampling + duration feature + data augmentation. |
| GRU / LSTM | Good fit for later; requires PyTorch/TensorFlow + a runtime (ONNX/TFLite) or a hand-written TS GRU forward pass. Not started. |
| Temporal Convolutional Network | Same as GRU. |
| Lightweight Transformer (ISLR-style) | Best accuracy on large data (ISLR), heaviest to run; requires Holistic. Not started. |

---

## 3. Datasets

| Dataset | Source | Language | Vocabulary | Format | License | Commercial use | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **PopSign ASL v1.0** | https://signdata.cc.gatech.edu/ (PopSign project, Georgia Tech) | ASL | 250 isolated signs, >200k videos from Deaf signers (one-handed focus, phone selfie camera) | Video | CC BY 4.0 (per NeurIPS 2023 datasets paper) | Yes, with attribution | **Recommended** primary ASL dynamic-sign source. Run `ml/extract_sequences_from_videos.py`. |
| Kaggle "Google – ISLR" (`asl-signs`) | https://www.kaggle.com/competitions/asl-signs | ASL | Same 250 signs as PopSign | MediaPipe Holistic landmark parquet | **Not verified** (competition rules) | Not verified | Use only after confirming the data tab license. Landmark layout (`left_hand`/`right_hand`, 21 pts) is compatible with `seq_v1`. |
| **FSL-105** | https://data.mendeley.com/datasets/48y2y99mb9 (DOI 10.17632/48y2y99mb9) | **FSL** | 105 introductory signs (greetings, colors, family, …), 2,130 four-second clips | Video | CC BY 4.0 | Yes, with attribution | **Recommended** primary FSL source. |
| Kaggle "ASL Alphabet" (grassknoted) | Kaggle | ASL letters | 29 classes | Images | Listed as GPL-2.0 on Kaggle (verify before use) | Copyleft | Optional for static letters only (already supported by `extract_from_images.py`). |
| WLASL | https://dxli94.github.io/WLASL/ | ASL | 2,000 signs | YouTube video links | C-UDA 1.0 | **No** (academic/computational only) | **Rejected** (restrictive license, link rot). |
| MS-ASL | Microsoft Research | ASL | 1,000 signs | YouTube video links | Microsoft research-only terms | **No** | **Rejected**. |
| ASL Citizen | Microsoft Research | ASL | 2,731 signs | Video | Microsoft research license | Restricted | **Rejected** for shipping; fine for private research. |

> [!WARNING]
> ASL and FSL are different languages. Never train an FSL model on ASL data or present an ASL sign as FSL. The FSL manual alphabet is derived from ASL's, which is why the static letter path is shared, but word signs are not.

---

## 4. Demonstration media (English → Sign)

| Source | Language | How it is used | License / terms | Status |
| --- | --- | --- | --- | --- |
| **Lifeprint (ASL University, Dr. Bill Vicars)** videos & clips | ASL | Direct sign-specific media embedded via `ResourceEmbed` (`youtube-nocookie.com` 16:9 player for 30 signs, looping HTML5 MP4 for `hello`, animated GIFs for 6 signs, static photos for `i` & `i-love-you`), with a "Full Lifeprint page" attribution footer link | Copyrighted; official YouTube embeds & direct linking only (never re-hosted) | All 30 YouTube video IDs **verified via YouTube oEmbed** (matching sign title & `[Signs]` channel) and all 9 direct Lifeprint MP4/GIF/JPG URLs **verified HTTP 200** with cross-origin `Referer` on 2026-12-06. |
| Admin-attached `lesson_items.media_url` (Admin Studio) | ASL & FSL | Embedded with `ResourceEmbed` when present | Whatever the admin uploads | Preferred for FSL; currently empty in seed. |
| FSL-105 clips | FSL | Could be self-hosted as demonstration videos (CC BY 4.0 allows redistribution with attribution) | CC BY 4.0 | **Not yet imported** (needs download + hosting decision). |
| Generated hand animations | — | — | — | **Not used** (cannot be guaranteed linguistically accurate). |

---

## 5. Known limitations of the selected approach

1. Hands-only landmarks cannot see *where* on the body a sign happens (chin vs. forehead vs. chest), nor facial grammar (eyebrows for questions). Pairs such as THANK-YOU/GOOD or MOTHER/FATHER may be confused until Holistic (face/pose) features are added.
2. MediaPipe's `Left`/`Right` label assumes a mirrored image; we feed **unmirrored** frames, so labels are swapped relative to the signer. Training and runtime use the same convention, so this is consistent but must never be "fixed" on only one side.
3. Two-handed sequences are not mirror-normalized for left-dominant signers (single-hand sequences are).
4. No dynamic model ships in the repo yet (no licensed data was downloaded in session 1). Until `assets/models/<lang>-seq.json` is trained, only static handshapes are camera-recognizable.
