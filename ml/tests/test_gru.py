"""End-to-end tests for visualingo-gru-v1 training, JSON export, and pure-NumPy parity."""
from __future__ import annotations

import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from visualingo_ml.gru_model import GRU_FORMAT, gru_forward, load_gru_model, train_seq_gru
from visualingo_ml.model_io import forward, load_seq_model, save_model
from visualingo_ml.sequence import FRAME_DIM, SEQ_DIM, SEQ_FRAMES


def _synth_seq_dataset(n_per_class: int = 24, seed: int = 7):
    rng = np.random.default_rng(seed)
    X_list, y_list, g_list = [], [], []
    classes = ["_none", "hello", "thank-you", "yes"]
    for ci, cls in enumerate(classes):
        for i in range(n_per_class):
            seq = rng.normal(0.0, 0.08, (SEQ_FRAMES, FRAME_DIM)).astype(np.float32)
            t = np.linspace(0.0, 1.0, SEQ_FRAMES, dtype=np.float32)
            if cls == "hello":
                seq[:, 30] += 0.8 * np.sin(t * 2 * np.pi)
            elif cls == "thank-you":
                seq[:, 31] += 0.9 * t
            elif cls == "yes":
                seq[:, 31] += 0.7 * np.sin(t * 4 * np.pi)
            else:
                seq[:, 30] -= 0.5 * t
                seq[:, 31] -= 0.5 * t
            dur = np.array([0.2 + 0.1 * ci + rng.uniform(-0.02, 0.02)], dtype=np.float32)
            X_list.append(np.concatenate([seq.reshape(-1), dur]))
            y_list.append(cls)
            g_list.append(f"signer_{i % 6}")
    return np.vstack(X_list), np.asarray(y_list), np.asarray(g_list)


def test_gru_train_export_and_parity(tmp_path):
    X, y, groups = _synth_seq_dataset()
    model, metrics = train_seq_gru(
        X,
        y,
        language="fsl",
        groups=groups,
        hidden_size=16,
        epochs=30,
        batch_size=16,
        patience=15,
        seed=42,
        verbose=False,
    )
    assert model["format"] == GRU_FORMAT
    assert model["frames"] == SEQ_FRAMES
    assert model["hidden_size"] == 16
    assert metrics["val_accuracy"] >= 0.85
    assert metrics["export_agreement"] >= 0.99
    assert metrics["export_max_prob_diff"] < 1e-3

    out = str(tmp_path / "fsl-seq.json")
    save_model(model, out)

    loaded_gru = load_gru_model(out)
    loaded_seq = load_seq_model(out)
    p1 = gru_forward(loaded_gru, X[:8])
    p2 = forward(loaded_seq, X[:8])
    assert p1.shape == (8, 4)
    assert np.allclose(p1.sum(axis=1), 1.0, atol=1e-6)
    assert np.allclose(p1, p2, atol=1e-9)
