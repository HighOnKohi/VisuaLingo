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

## Scope: Static vs Motion Signs

Single-frame landmark classification works best on **static handshapes** (manual alphabet except `J`/`Z`, numbers `0`–`9`, static signs like `i-love-you`). Signs requiring trajectory motion (`J`, `Z`, `10`, multi-step words/phrases) have `recognizable: false` in `src/content/curriculum.ts` so quizzes automatically test them with multiple-choice questions instead of frustrating camera prompts.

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
