"""Synthetic end-to-end smoke test: fake landmarks -> CSV -> train -> JSON -> numpy forward."""
import json
import os
import subprocess
import sys

import numpy as np

from visualingo_ml.dataset import CsvWriter, read_csv
from visualingo_ml.features import landmarks_v1
from visualingo_ml.model_io import export_mlp, forward, load_model, save_model
from visualingo_ml.training import train_mlp

ML_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def make_synthetic(n_per_class=80, seed=0):
    rng = np.random.default_rng(seed)
    labels = ["A", "B", "hello"]
    protos = {l: rng.uniform(0.2, 0.8, size=(21, 3)) for l in labels}
    rows = []
    for l in labels:
        for _ in range(n_per_class):
            pts = protos[l] + rng.normal(0, 0.01, size=(21, 3))
            # random translation + scale around wrist
            pts = pts[0] + (pts - pts[0]) * rng.uniform(0.5, 1.5) + rng.uniform(-0.1, 0.1, 3)
            hand = "Right"
            if rng.random() < 0.5:
                pts[:, 0] = 1.0 - pts[:, 0]
                hand = "Left"
            rows.append((l, hand, landmarks_v1(pts, hand)))
    return rows


def test_pipeline(tmp_path):
    csv_path = tmp_path / "landmarks.csv"
    with CsvWriter(str(csv_path)) as w:
        for l, h, f in make_synthetic():
            w.write(l, h, f)
    X, y, df = read_csv(str(csv_path))
    assert X.shape == (240, 63)
    assert list(df.columns[:4]) == ["label", "handedness", "source", "f0"]

    clf, metrics = train_mlp(X, y, hidden=(32, 16), verbose=False)
    assert metrics["val_accuracy"] > 0.9
    assert metrics["val_macro_f1"] > 0.9
    assert "per_class" in metrics

    model = export_mlp(clf, "asl", list(clf.classes_), metrics)
    out = tmp_path / "asl.json"
    save_model(model, str(out))
    loaded = load_model(str(out))

    assert loaded["format"] == "visualingo-mlp-v1"
    assert loaded["features"] == "landmarks_v1"
    assert loaded["language"] == "asl"
    assert loaded["labels"] == ["A", "B", "hello"]
    shapes = [(len(l["weights"]), len(l["weights"][0]), len(l["bias"])) for l in loaded["layers"]]
    assert shapes == [(63, 32, 32), (32, 16, 16), (16, 3, 3)]
    assert [l["activation"] for l in loaded["layers"]] == ["relu", "relu", "softmax"]

    probs = forward(loaded, X)
    assert np.allclose(probs.sum(1), 1.0)
    np_pred = np.asarray(loaded["labels"])[probs.argmax(1)]
    assert (np_pred == clf.predict(X)).all()
    assert np.allclose(probs, clf.predict_proba(X), atol=1e-3)


def test_train_cli(tmp_path):
    csv_path = tmp_path / "landmarks.csv"
    with CsvWriter(str(csv_path)) as w:
        for l, h, f in make_synthetic(seed=1):
            w.write(l, h, f)
    out = tmp_path / "fsl.json"
    py = sys.executable
    subprocess.run([py, "train.py", "--language", "fsl", "--csv", str(csv_path), "--out", str(out),
                    "--hidden", "32,16"], cwd=ML_ROOT, check=True)
    model = json.loads(out.read_text())
    assert model["language"] == "fsl"
    r = subprocess.run([py, "predict_check.py", "--model", str(out), "--csv", str(csv_path)],
                       cwd=ML_ROOT, check=True, capture_output=True, text=True)
    assert "numpy-forward accuracy" in r.stdout
