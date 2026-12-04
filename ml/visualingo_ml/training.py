"""Training logic shared by train.py and tests."""
from __future__ import annotations

from typing import Dict, Sequence, Tuple

import numpy as np
from sklearn.metrics import accuracy_score, classification_report
from sklearn.model_selection import train_test_split
from sklearn.neural_network import MLPClassifier


def train_mlp(
    X: np.ndarray,
    y: Sequence[str],
    hidden: Tuple[int, ...] = (128, 64),
    val_size: float = 0.2,
    seed: int = 42,
    max_iter: int = 500,
    verbose: bool = True,
) -> Tuple[MLPClassifier, Dict]:
    y = np.asarray(y).astype(str)
    classes, counts = np.unique(y, return_counts=True)
    if len(classes) < 3:
        raise ValueError(f"need >= 3 classes, got {list(classes)}")
    stratify = y if counts.min() >= 2 else None
    X_tr, X_va, y_tr, y_va = train_test_split(
        X, y, test_size=val_size, random_state=seed, stratify=stratify
    )
    clf = MLPClassifier(
        hidden_layer_sizes=hidden,
        activation="relu",
        solver="adam",
        alpha=1e-4,
        max_iter=max_iter,
        early_stopping=True,
        n_iter_no_change=20,
        random_state=seed,
    )
    clf.fit(X_tr, y_tr)
    pred = clf.predict(X_va)
    acc = float(accuracy_score(y_va, pred))
    if verbose:
        print(classification_report(y_va, pred, zero_division=0))
        print(f"val_accuracy = {acc:.4f}")
    metrics = {
        "val_accuracy": round(acc, 4),
        "samples": int(len(y)),
        "train_samples": int(len(y_tr)),
        "val_samples": int(len(y_va)),
        "hidden_layers": list(hidden),
    }
    return clf, metrics
