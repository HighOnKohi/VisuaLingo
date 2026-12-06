# VisuaLingo Hand Recognition & ML Pipeline

VisuaLingo runs **all hand-sign inference on-device / in-browser** with zero backend GPU cost and full privacy (camera frames never leave the device). **Python** is used offline to collect landmarks, train a compact MLP classifier, and export a small JSON model bundled into the app.

---

## Architecture

```mermaid
flowchart LR
  subgraph Training["Offline Training (ml/)"]
    CAM["Webcam (collect.py)"] --> MP_PY["MediaPipe Tasks HandLandmarker (Python)"]
    IMG["Image Dataset (extract_from_images.py)"] --> MP_PY
    MP_PY --> FEAT_PY["landmarks_v1 (63 floats)"]
    FEAT_PY --> CSV["data/<lang>/landmarks.csv"]
    CSV --> MLP_PY["scikit-learn MLPClassifier (train.py)"]
    MLP_PY --> JSON["assets/models/<lang>.json (visualingo-mlp-v1)"]
  end

  subgraph Runtime["On-Device / Browser Inference (src/recognition/)"]
    VID["getUserMedia Video (unmirrored)"] --> MP_JS["@mediapipe/tasks-vision HandLandmarker"]
    MP_JS --> FEAT_TS["landmarksV1 (63 floats)"]
    JSON -. "bundled" .-> FWD["mlpForward() or Starter Heuristic"]
    FEAT_TS --> FWD --> SMOOTH["PredictionSmoother (6-frame majority vote)"]
  end
```

---

## Feature Contract: `landmarks_v1`

Both [`ml/visualingo_ml/features.py`](../ml/visualingo_ml/features.py) and [`src/recognition/recognizer.ts`](../src/recognition/recognizer.ts) implement this exact transformation:

**Input**:
- 21 MediaPipe normalized hand landmarks $(x_i, y_i, z_i)$ extracted from an **unmirrored** camera frame.
- Raw MediaPipe handedness label (`'Left'` or `'Right'`).

**Steps**:
1. **Handedness mirroring**: if `handedness == 'Left'`, negate $x_i \leftarrow -x_i$ for every landmark so left-hand poses align with right-hand poses.
2. **Wrist centering**: subtract landmark 0 (wrist) from every point: $p_i \leftarrow p_i - p_0$.
3. **Scale normalization**: let $s = \max_{i} \sqrt{x_i^2 + y_i^2 + z_i^2}$. If $s > 0$, divide every coordinate by $s$.
4. **Flatten**: output $[x_0, y_0, z_0, x_1, y_1, z_1, \dots, x_{20}, y_{20}, z_{20}]$ (63 floats).

> **Important**: Never mirror the frame passed into `HandLandmarker`. Mirror ONLY the visual preview (CSS `scaleX(-1)` in `HandScannerDom.tsx`, `cv2.flip` for display in `collect.py`).

---

## Model JSON Format: `visualingo-mlp-v1`

Exported to `ml/models/<lang>.json` and installed into `assets/models/<lang>.json`:

```json
{
  "format": "visualingo-mlp-v1",
  "language": "asl",
  "features": "landmarks_v1",
  "labels": ["A", "B", "C"],
  "layers": [
    { "weights": [[0.12345, -0.04321]], "bias": [0.01, -0.02], "activation": "relu" },
    { "weights": [[0.5, -0.5]], "bias": [0.0, 0.0], "activation": "softmax" }
  ],
  "metrics": {
    "val_accuracy": 0.97,
    "samples": 1200,
    "train_samples": 960,
    "val_samples": 240,
    "hidden_layers": [128, 64]
  },
  "created_at": "2026-12-04T00:00:00+00:00"
}
```

- `weights[i][j]` connects input neuron `i` to output neuron `j` (shape `in × out`).
- Hidden layers use `relu`; the output layer uses numerically stable `softmax` (subtract max before `exp`).
- Floats are rounded to 5 decimals (~150–200 KB compact JSON for a 26-class `63 → 128 → 64 → 26` model).

---

## Starter Recognizer Fallback

Until you install a trained `assets/models/asl.json` or `assets/models/fsl.json` (placeholder JSON files ship with empty `labels`/`layers`), [`createRecognizer`](../src/recognition/recognizer.ts) automatically activates a built-in geometric heuristic recognizer covering common static handshapes (`A`, `B`, `D`, `F`, `I`, `L`, `S`, `U`, `V`, `W`, `Y`, `1`–`9`, `i-love-you`). As soon as you drop a trained `visualingo-mlp-v1` JSON into `assets/models/<lang>.json`, the app switches seamlessly to your custom MLP model.

---

## Scope: Static vs Dynamic (Motion) Signs

VisuaLingo supports **two complementary on-device classifiers** built on the same **MediaPipe `HandLandmarker`** (`numHands: 2`):

1. **Static handshapes (`landmarks_v1` → `visualingo-mlp-v1`)**: single-frame 63-float vectors for fingerspelling letters (except `J`/`Z`), numbers `0`–`9`, and static signs (`i-love-you`). Stored in `assets/models/{asl,fsl}.json`.
2. **Dynamic movement signs (`seq_v1` → `visualingo-seq-v1`)**: `TemporalRecognitionEngine` (8-state machine: `IDLE → HAND_DETECTED → MOVEMENT_STARTED → COLLECTING_SEQUENCE → MOVEMENT_ENDED → CLASSIFYING → CONFIRMED → COOLDOWN`) tracks **1 or 2 hands**, bridges brief MediaPipe dropouts (≤ 220 ms), discards incomplete/micro-jitter segments, extracts 67-float frame vectors, normalizes trajectory to mean primary wrist & scale, resamples to `16` frames (validated by multi-signer ablation: `0.9786` vs `0.8857` at 12 frames; `12`-frame JSON models remain supported via `model.frames`), and appends clipped duration (`1073` floats total). Stored in `assets/models/{asl,fsl}-seq.json`.
   - **Mode isolation (`src/recognition/modes.ts`):** `Alphabet` (A–Z only), `Word` (static + dynamic words; excludes A–Z/0–10), `Phrase` (multi-sign sequences with prefix hints; excludes A–Z/0–10), and `Practice` (lessons/quizzes).
   - **Leak-free evaluation (`ml/visualingo_ml/evaluation.py`):** Both `train.py` and `train_sequences.py` support `--group-by-source` and output per-class precision/recall/F1, macro F1, confusion matrices, class-imbalance warnings, and `_none` false-positive rates. `predict_check.py` supports both `visualingo-mlp-v1` and `visualingo-seq-v1`.
   - When `assets/models/asl-seq.json` is still a placeholder, a conservative **ASL-only starter dynamic classifier** (`src/recognition/dynamic-starter.ts`) handles 6 mutually exclusive starter motions (`hello`, `yes`, `please`, `sorry`, `help`, `more`).
   - **FSL isolation:** ASL word motions are **never** applied to FSL. Train a dedicated FSL dynamic model from **FSL-105** (CC BY 4.0) or FSL webcam recordings.
   - Include a `_none` background class (reaching, scratching, random motion) during training; labels starting with `_` are treated as "not a sign" so uncertain movements display *"Sign not recognized. Please try again."*

### Training Dynamic Models (`seq_v1` / `visualingo-seq-v1`)

```bash
cd ml

# Option A — Record 1- or 2-hand dynamic clips via webcam (SPACE starts/stops each clip, or --auto)
python collect_sequences.py --language asl --label hello --samples 30 --source signer1
python collect_sequences.py --language asl --label _none --samples 40 --source signer1
python collect_sequences.py --language fsl --label hello --samples 30 --source signer1

# Option B — Extract sequences from CC BY 4.0 video datasets (PopSign ASL v1.0 / FSL-105)
python extract_sequences_from_videos.py \
  --language asl \
  --root /path/to/popsign_videos \
  --labels hello,goodbye,please,thank-you,yes,no,help,water,food,drink,happy,sad,good,bad \
  --max-per-class 80

# Or using a CSV manifest (e.g. FSL-105 train.csv):
python extract_sequences_from_videos.py \
  --language fsl \
  --root /path/to/fsl105/clips \
  --manifest /path/to/fsl105/train.csv \
  --video-col video --label-col label

# Train, export, and install into assets/models/<lang>-seq.json:
python train_sequences.py --language asl --group-by-source --install
python train_sequences.py --language fsl --group-by-source --install
```

See [`docs/MODEL_RESEARCH.md`](MODEL_RESEARCH.md) for dataset licensing and hardware/model comparisons.

---

## Step-by-Step Training Workflow

### 1. Create the Python Environment

```bash
cd ml
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
pytest -q
```

### 2. Collect or Extract Training Data

**Option A — Webcam collection (ideal for FSL and real-world ASL lighting):**

```bash
python collect.py --language fsl --label A --samples 200
python collect.py --language fsl --label B --samples 200
# Press SPACE to toggle recording, Q/ESC to quit.
```

Vary distance, angle, lighting, background, and both left/right hands.

**Option B — Image folder dataset (`<root>/<label>/*.jpg`, e.g. Kaggle ASL Alphabet):**

```bash
python extract_from_images.py \
  --language asl \
  --root /path/to/asl_alphabet_train \
  --max-per-class 400
```

Mix in webcam samples from `collect.py` for better real-world accuracy.

### 3. Train, Export & Install into the App

```bash
python train.py --language asl --install
python train.py --language fsl --install
```

`--install` writes `ml/models/<lang>.json` and copies it to `../assets/models/<lang>.json`.

### 4. Verify Parity

```bash
# Pure-numpy check on CSV
python predict_check.py --model models/asl.json

# Cross-language Python <-> TypeScript parity check from repo root
cd ..
npm run test:core
```

For full CLI flags, see [`ml/README.md`](../ml/README.md).
