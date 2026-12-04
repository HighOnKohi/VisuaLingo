# VisuaLingo ML — hand-sign classifier training

Python is used **only** for data collection, training and exporting a small JSON
model. Inference runs in the app (TypeScript): MediaPipe Tasks Vision
`HandLandmarker` → `landmarks_v1` features → tiny MLP loaded from
`assets/models/<language>.json`.

Only **static handshapes** (fingerspelling letters, numbers, static word signs)
are realistic for this single-frame classifier. Signs with motion (e.g. ASL `J`,
`Z`) will be unreliable.

## Setup

```bash
cd ml
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
pytest -q          # feature tests + synthetic end-to-end pipeline test
```

The MediaPipe model `hand_landmarker.task` is downloaded automatically to
`ml/assets/` on first use (from
`https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`).
Uses the MediaPipe **Tasks** API (tested with mediapipe 1.3.0; the legacy
`mp.solutions` API is not available there).

## 1. Get data

All rows are appended to `data/<language>/landmarks.csv` with columns
`label, handedness, f0..f62` (already feature-extracted).

### a) Webcam collection (works for ASL and FSL)

```bash
python collect.py --language asl --label A --samples 200
python collect.py --language fsl --label hello --samples 300
```

SPACE toggles recording (or pass `--autostart`), `q`/ESC quits. The preview is
mirrored for comfort, but features are computed from the **unmirrored** frame
(same as the app). Tips: vary distance, angle, lighting, and use both hands;
collect from several people for better generalisation.

### b) Extract from an image-folder dataset

Layout `<root>/<label>/*.jpg`:

```bash
python extract_from_images.py --language asl --root ~/datasets/asl_alphabet_train --max-per-class 500
```

Folders `nothing`, `del`, `space` are skipped by default (`--skip`). Single
letters are upper-cased, other folder names become lower-case slugs
(`--keep-case` to disable). Images without a detected hand are skipped.

### Dataset suggestions

- **ASL**: the Kaggle *"ASL Alphabet"* dataset (search Kaggle for "ASL Alphabet";
  folder-per-letter layout fits `extract_from_images.py` directly). Its images are
  very uniform, so mixing in some of your own `collect.py` data helps a lot.
- **FSL (Filipino Sign Language)**: public datasets are scarce and of uncertain
  licensing. Recommended: collect your own data with `collect.py` (ideally with
  Deaf FSL signers / teachers validating the handshapes). If you do find an
  image-folder dataset, `extract_from_images.py` works the same way.

## 2. Train + export

```bash
python train.py --language asl            # -> models/asl.json
python train.py --language fsl --install  # -> models/fsl.json and ../assets/models/fsl.json
```

Options: `--csv`, `--out`, `--hidden 128,64`, `--val-size 0.2`, `--max-iter`,
`--min-samples 5` (labels with fewer rows are dropped), `--install` (copies the
JSON to `<repo>/assets/models/<language>.json`, where the app loads it).
Prints a classification report on a stratified validation split. Needs ≥ 3 labels.

## 3. Verify export

```bash
python predict_check.py --model models/asl.json   # pure-numpy forward pass over the CSV
```

## Feature contract `landmarks_v1`

Input: 21 landmarks `(x, y, z)` in MediaPipe normalized image coordinates from an
**unmirrored** frame, plus the MediaPipe handedness label (`'Left'`/`'Right'`).

1. If handedness == `'Left'`, set `x = -x` for every point.
2. Subtract landmark 0 (wrist) from all points (x, y, z).
3. `s = max_i sqrt(x_i² + y_i² + z_i²)`; if `s > 0` divide every coordinate by `s`.
4. Flatten `[x0,y0,z0,x1,y1,z1,…,x20,y20,z20]` → 63 floats.

Reference implementation: [`visualingo_ml/features.py`](visualingo_ml/features.py).

## Model JSON contract `visualingo-mlp-v1`

```json
{
  "format": "visualingo-mlp-v1",
  "language": "asl",
  "features": "landmarks_v1",
  "labels": ["A", "B", "..."],
  "layers": [
    {"weights": [[/* out floats */], "... (in rows)"], "bias": [/* out */], "activation": "relu"},
    {"weights": "...", "bias": "...", "activation": "softmax"}
  ],
  "metrics": {"val_accuracy": 0.97, "samples": 1234, "...": "..."},
  "created_at": "2026-01-01T00:00:00+00:00"
}
```

- `weights[i][j]` = weight from input `i` to output `j` (shape `in × out`), so
  each layer computes `h_out[j] = act(sum_i h_in[i] * weights[i][j] + bias[j])`.
- Hidden layers use `relu`, the last layer `softmax`; output index `k` ↔ `labels[k]`.
- Floats rounded to 5 decimals. `metrics` may contain extra keys
  (`train_samples`, `val_samples`, `hidden_layers`).

Reference forward pass: `forward()` in [`visualingo_ml/model_io.py`](visualingo_ml/model_io.py).

## Layout

```
ml/
  collect.py               webcam collection
  extract_from_images.py   image-folder → CSV
  train.py                 train + export (+ --install)
  predict_check.py         numpy check of an exported JSON
  visualingo_ml/              features, landmarker, dataset, training, model_io
  tests/                   pytest (features + synthetic pipeline)
```
