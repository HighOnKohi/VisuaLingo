"""Training logic shared by train.py and tests."""
from __future__ import annotations

from typing import Dict, Optional, Sequence, Tuple

import numpy as np
from sklearn.model_selection import GroupShuffleSplit, train_test_split
from sklearn.neural_network import MLPClassifier

from .evaluation import check_dataset_balance, evaluate_predictions, format_evaluation_report


def train_mlp(
    X: np.ndarray,
    y: Sequence[str],
    hidden: Tuple[int, ...] = (128, 64),
    val_size: float = 0.2,
    seed: int = 42,
    max_iter: int = 500,
    groups: Optional[np.ndarray] = None,
    verbose: bool = True,
) -> Tuple[MLPClassifier, Dict]:
    y = np.asarray(y).astype(str)
    classes, counts = np.unique(y, return_counts=True)
    if len(classes) < 3:
        raise ValueError(f"need >= 3 classes, got {list(classes)}")

    if groups is not None and len(np.unique(groups)) > 1:
        tr, va = next(GroupShuffleSplit(n_splits=1, test_size=val_size, random_state=seed).split(X, y, groups))
        X_tr, X_va, y_tr, y_va = X[tr], X[va], y[tr], y[va]
        split_kind = "group"
    else:
        stratify = y if counts.min() >= 2 else None
        X_tr, X_va, y_tr, y_va = train_test_split(
            X, y, test_size=val_size, random_state=seed, stratify=stratify
        )
        split_kind = "stratified"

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
    ev = evaluate_predictions(y_va, pred, labels=list(clf.classes_))
    warnings = check_dataset_balance(y)

    if verbose:
        for w in warnings:
            print(f"[dataset warning] {w}")
        print(format_evaluation_report(ev))

    metrics = {
        "val_accuracy": ev["accuracy"],
        "val_macro_f1": ev["macro_f1"],
        "background_fpr": ev["background_fpr"],
        "samples": int(len(y)),
        "train_samples": int(len(y_tr)),
        "val_samples": int(len(y_va)),
        "split": split_kind,
        "hidden_layers": list(hidden),
        "per_class": ev["per_class"],
        "top_confusions": ev["top_confusions"],
    }
    return clf, metrics
