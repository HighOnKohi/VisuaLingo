#!/usr/bin/env python
"""Leak-free grouped Train / Val / Test trainer & benchmark for static `landmarks_v1` models.

Splits unique `source` recording groups cleanly into 70% train / 15% val / 15% test
(zero recording leakage across splits, including dual-handedness views or multi-frame
samples from the same clip), selects best MLP hyperparameters strictly on validation,
and reports final unbiased held-out test metrics.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from typing import Dict, List, Tuple

import numpy as np
from sklearn.model_selection import GroupShuffleSplit
from sklearn.neural_network import MLPClassifier

ML_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ML_ROOT)

from visualingo_ml.dataset import read_csv
from visualingo_ml.evaluation import evaluate_predictions, format_evaluation_report
from visualingo_ml.model_io import export_mlp, forward, install, save_model


def grouped_three_way_split(
    X: np.ndarray, y: np.ndarray, groups: np.ndarray, seed: int = 42
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Split indices into ~70% train / 15% val / 15% test with zero group overlap."""
    gss1 = GroupShuffleSplit(n_splits=1, test_size=0.15, random_state=seed)
    tr_va_idx, test_idx = next(gss1.split(X, y, groups))

    gss2 = GroupShuffleSplit(n_splits=1, test_size=0.15 / 0.85, random_state=seed + 1)
    rel_tr, rel_va = next(gss2.split(X[tr_va_idx], y[tr_va_idx], groups[tr_va_idx]))
    train_idx = tr_va_idx[rel_tr]
    val_idx = tr_va_idx[rel_va]

    # Assert strict zero group leakage
    g_tr, g_va, g_te = set(groups[train_idx]), set(groups[val_idx]), set(groups[test_idx])
    assert g_tr.isdisjoint(g_va) and g_tr.isdisjoint(g_te) and g_va.isdisjoint(g_te), "Group leakage detected!"
    return train_idx, val_idx, test_idx


def augment_static(X: np.ndarray, y: np.ndarray, copies: int, seed: int = 42) -> Tuple[np.ndarray, np.ndarray]:
    """Mild 3D landmark jitter & small in-plane rotation/scale on training split only."""
    if copies <= 0:
        return X, y
    rng = np.random.default_rng(seed)
    xs = [X]
    ys = [y]
    for _ in range(copies):
        pts = X.reshape(len(X), 21, 3).copy()
        # Small in-plane tilt (-10 to +10 deg) around wrist (point 0 = origin)
        angles = rng.uniform(-0.17, 0.17, len(X))
        c, s = np.cos(angles)[:, None], np.sin(angles)[:, None]
        x_new = pts[:, :, 0] * c - pts[:, :, 1] * s
        y_new = pts[:, :, 0] * s + pts[:, :, 1] * c
        pts[:, :, 0] = x_new
        pts[:, :, 1] = y_new
        pts += rng.normal(0.0, 0.012, pts.shape)
        # Re-normalize wrist-centered max radius
        pts -= pts[:, 0:1, :]
        norms = np.max(np.linalg.norm(pts, axis=2), axis=1, keepdims=True)
        norms = np.where(norms > 1e-6, norms, 1.0)
        pts /= norms[:, :, None]
        xs.append(pts.reshape(len(X), 63))
        ys.append(y)
    return np.vstack(xs), np.concatenate(ys)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--language", required=True, choices=["asl", "fsl"])
    ap.add_argument("--csv", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--report-json", help="optional path to write full benchmark JSON")
    ap.add_argument("--augment", type=int, default=3)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--install", action="store_true")
    args = ap.parse_args(argv)

    X, y, df = read_csv(args.csv)
    groups = df["source"].astype(str).to_numpy()
    tr_idx, va_idx, te_idx = grouped_three_way_split(X, y, groups, seed=args.seed)

    X_tr, y_tr = X[tr_idx], y[tr_idx]
    X_va, y_va = X[va_idx], y[va_idx]
    X_te, y_te = X[te_idx], y[te_idx]

    print(
        f"Split ({args.csv}): train={len(y_tr)} ({len(set(groups[tr_idx]))} recordings), "
        f"val={len(y_va)} ({len(set(groups[va_idx]))} recordings), "
        f"test={len(y_te)} ({len(set(groups[te_idx]))} recordings), "
        f"classes={len(set(y.tolist()))}"
    )

    X_tr_aug, y_tr_aug = augment_static(X_tr, y_tr, copies=args.augment, seed=args.seed)

    candidates: List[Tuple[Tuple[int, ...], float]] = [
        ((128, 64), 1e-4),
        ((128, 64), 1e-3),
        ((160, 80), 5e-4),
        ((96, 48), 5e-4),
    ]

    best_clf = None
    best_cfg = None
    best_va_ev = None
    best_score = -1.0

    for hidden, alpha in candidates:
        clf = MLPClassifier(
            hidden_layer_sizes=hidden,
            activation="relu",
            solver="adam",
            alpha=alpha,
            learning_rate_init=1.5e-3,
            batch_size=64,
            max_iter=500,
            early_stopping=True,
            validation_fraction=0.12,
            n_iter_no_change=25,
            random_state=args.seed,
        )
        clf.fit(X_tr_aug, y_tr_aug)
        va_ev = evaluate_predictions(y_va, clf.predict(X_va), labels=list(clf.classes_))
        print(f"  candidate hidden={hidden} alpha={alpha}: val_acc={va_ev['accuracy']:.4f} val_macro_f1={va_ev['macro_f1']:.4f}")
        if va_ev["macro_f1"] > best_score:
            best_score = va_ev["macro_f1"]
            best_clf = clf
            best_cfg = (hidden, alpha)
            best_va_ev = va_ev

    assert best_clf is not None and best_cfg is not None and best_va_ev is not None
    classes = list(best_clf.classes_)

    ev_tr = evaluate_predictions(y_tr, best_clf.predict(X_tr), labels=classes)
    ev_te = evaluate_predictions(y_te, best_clf.predict(X_te), labels=classes)

    metrics: Dict = {
        "dataset": os.path.basename(args.csv),
        "split": "group_70_15_15",
        "hidden_layers": list(best_cfg[0]),
        "alpha": best_cfg[1],
        "augment_copies": args.augment,
        "classes": len(classes),
        "train_samples": int(len(y_tr)),
        "train_recordings": int(len(set(groups[tr_idx]))),
        "val_samples": int(len(y_va)),
        "val_recordings": int(len(set(groups[va_idx]))),
        "test_samples": int(len(y_te)),
        "test_recordings": int(len(set(groups[te_idx]))),
        "train_accuracy": ev_tr["accuracy"],
        "train_macro_f1": ev_tr["macro_f1"],
        "val_accuracy": best_va_ev["accuracy"],
        "val_macro_f1": best_va_ev["macro_f1"],
        "test_accuracy": ev_te["accuracy"],
        "test_macro_f1": ev_te["macro_f1"],
        "test_per_class": ev_te["per_class"],
        "test_top_confusions": ev_te["top_confusions"],
    }

    model = export_mlp(best_clf, args.language, classes, metrics=metrics)
    np_probs = forward(model, X_te)
    np_pred = [classes[i] for i in np_probs.argmax(axis=1)]
    agree = float(np.mean(np.asarray(np_pred) == best_clf.predict(X_te)))
    model["metrics"]["export_agreement"] = round(agree, 4)

    # Benchmark pure-NumPy single-sample inference latency
    t0 = time.perf_counter()
    for i in range(min(500, len(X_te))):
        forward(model, X_te[i : i + 1])
    ms_per_sample = (time.perf_counter() - t0) * 1000.0 / max(1, min(500, len(X_te)))
    model["metrics"]["numpy_ms_per_frame"] = round(ms_per_sample, 4)

    save_model(model, args.out)
    size_kib = os.path.getsize(args.out) / 1024.0
    model["metrics"]["size_kib"] = round(size_kib, 1)
    save_model(model, args.out)

    print(f"\nBest config: hidden={best_cfg[0]} alpha={best_cfg[1]}  size={size_kib:.1f} KiB  agree={agree:.4f}")
    print(f"Train: acc={ev_tr['accuracy']:.4f} macro_f1={ev_tr['macro_f1']:.4f}")
    print(f"Val:   acc={best_va_ev['accuracy']:.4f} macro_f1={best_va_ev['macro_f1']:.4f}")
    print(f"Test:  acc={ev_te['accuracy']:.4f} macro_f1={ev_te['macro_f1']:.4f}")
    print("\n=== HELD-OUT TEST REPORT ===")
    print(format_evaluation_report(ev_te))

    if args.report_json:
        os.makedirs(os.path.dirname(os.path.abspath(args.report_json)), exist_ok=True)
        with open(args.report_json, "w", encoding="utf-8") as f:
            json.dump({"metrics": model["metrics"], "test_eval": ev_te, "val_eval": best_va_ev}, f, indent=2)

    if args.install:
        dest = install(args.out, args.language, os.path.dirname(ML_ROOT))
        print(f"Installed -> {dest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
