"""Training for seq_v1 sequence classifiers (shared by train_sequences.py and tests)."""
from __future__ import annotations

from typing import Dict, Optional, Sequence, Tuple

import numpy as np
from sklearn.model_selection import GroupShuffleSplit, train_test_split
from sklearn.neural_network import MLPClassifier

from .evaluation import check_dataset_balance, evaluate_predictions, format_evaluation_report
from .sequence import A_POS, B_POS, B_PRESENT, FRAME_DIM, SEQ_FRAMES


def augment_sequences(X: np.ndarray, copies: int, rng: np.random.Generator, frames: int = SEQ_FRAMES) -> np.ndarray:
    """Cheap augmentations in feature space: jitter, global position shift/scale, speed change."""
    if copies <= 0 or len(X) == 0:
        return np.empty((0, X.shape[1]))
    out = []
    for _ in range(copies):
        A = X.copy()
        seq = A[:, :-1].reshape(len(A), frames, FRAME_DIM)
        seq += rng.normal(0, 0.015, seq.shape)
        scale = rng.uniform(0.85, 1.15, (len(A), 1))
        shift = rng.normal(0, 0.15, (len(A), 2))
        for base in (A_POS, B_POS):
            seq[:, :, base] = seq[:, :, base] * scale + shift[:, :1]
            seq[:, :, base + 1] = seq[:, :, base + 1] * scale + shift[:, 1:2]
        # keep absent second hand at exactly zero
        absent = seq[:, :, B_PRESENT] < 0.5
        seq[:, :, B_PRESENT + 1 :][absent] = 0.0
        seq[:, :, B_PRESENT][absent] = 0.0
        A[:, :-1] = seq.reshape(len(A), -1)
        A[:, -1] = np.clip(A[:, -1] * rng.uniform(0.8, 1.25, len(A)), 0, 1)
        out.append(A)
    return np.vstack(out)


def train_seq_mlp(
    X: np.ndarray,
    y: Sequence[str],
    hidden: Tuple[int, ...] = (96, 48),
    val_size: float = 0.2,
    seed: int = 42,
    max_iter: int = 600,
    augment: int = 4,
    groups: Optional[np.ndarray] = None,
    verbose: bool = True,
) -> Tuple[MLPClassifier, Dict]:
    y = np.asarray(y).astype(str)
    classes, counts = np.unique(y, return_counts=True)
    if len(classes) < 3:
        raise ValueError(f"need >= 3 classes, got {list(classes)}")

    inferred_frames = (X.shape[1] - 1) // FRAME_DIM
    if groups is not None and len(np.unique(groups)) > 1:
        tr, va = next(GroupShuffleSplit(n_splits=1, test_size=val_size, random_state=seed).split(X, y, groups))
        X_tr, X_va, y_tr, y_va = X[tr], X[va], y[tr], y[va]
        split_kind = "group"
    else:
        stratify = y if counts.min() >= 2 else None
        X_tr, X_va, y_tr, y_va = train_test_split(X, y, test_size=val_size, random_state=seed, stratify=stratify)
        split_kind = "stratified"

    rng = np.random.default_rng(seed)
    X_aug = augment_sequences(X_tr, augment, rng, frames=inferred_frames)
    X_fit = np.vstack([X_tr, X_aug]) if len(X_aug) else X_tr
    y_fit = np.concatenate([y_tr] + [y_tr] * augment) if len(X_aug) else y_tr

    clf = MLPClassifier(
        hidden_layer_sizes=hidden,
        activation="relu",
        solver="adam",
        alpha=1e-3,
        max_iter=max_iter,
        early_stopping=True,
        n_iter_no_change=25,
        random_state=seed,
    )
    clf.fit(X_fit, y_fit)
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
        "frames": int(inferred_frames),
        "samples": int(len(y)),
        "train_samples": int(len(y_tr)),
        "val_samples": int(len(y_va)),
        "augment_copies": int(augment),
        "split": split_kind,
        "hidden_layers": list(hidden),
        "per_class": ev["per_class"],
        "top_confusions": ev["top_confusions"],
    }
    return clf, metrics
