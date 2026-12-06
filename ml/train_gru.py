#!/usr/bin/env python
"""Train a lightweight 1-layer GRU dynamic-sign classifier and export `visualingo-gru-v1` JSON.

    python train_gru.py --language fsl --csv data/fsl/fsl105_train_sequences.csv \
        --test-csv data/fsl/fsl105_test_sequences.csv --hidden-size 48 --install
"""
from __future__ import annotations

import argparse
import os
import sys

import numpy as np

from visualingo_ml.evaluation import evaluate_predictions, format_evaluation_report
from visualingo_ml.gru_model import gru_forward, train_seq_gru
from visualingo_ml.model_io import install, save_model
from visualingo_ml.seq_dataset import ML_ROOT, default_seq_csv_path, read_seq_csv
from visualingo_ml.sequence import FRAME_DIM


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--language", required=True, choices=["asl", "fsl"])
    ap.add_argument("--csv", help="training (or full) seq_v1 CSV")
    ap.add_argument("--test-csv", help="optional held-out test seq_v1 CSV (never seen during training)")
    ap.add_argument("--out", help="output JSON path (default models/<language>-seq.json)")
    ap.add_argument("--hidden-size", type=int, default=48)
    ap.add_argument("--head-hidden", type=int, default=0, help="optional hidden ReLU width in head (0 = linear)")
    ap.add_argument("--val-size", type=float, default=0.2)
    ap.add_argument("--epochs", type=int, default=140)
    ap.add_argument("--batch-size", type=int, default=32)
    ap.add_argument("--lr", type=float, default=2.5e-3)
    ap.add_argument("--dropout", type=float, default=0.25)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--min-samples", type=int, default=8)
    ap.add_argument("--group-by-source", action="store_true")
    ap.add_argument("--install", action="store_true", help="copy to <repo>/assets/models/<language>-seq.json")
    args = ap.parse_args(argv)

    csv_path = args.csv or default_seq_csv_path(args.language)
    if not os.path.exists(csv_path):
        print(f"CSV not found: {csv_path}", file=sys.stderr)
        return 1

    X, y, df = read_seq_csv(csv_path)
    labels, counts = np.unique(y, return_counts=True)
    keep = set(labels[counts >= args.min_samples])
    mask = np.isin(y, list(keep))
    X, y = X[mask], y[mask]
    groups = df["source"].astype(str).to_numpy()[mask] if args.group_by_source else None
    frames = (X.shape[1] - 1) // FRAME_DIM
    print(f"Loaded {len(y)} sequences across {len(keep)} labels ({frames} frames x {FRAME_DIM} dims)")

    model, metrics = train_seq_gru(
        X,
        y,
        language=args.language,
        groups=groups,
        val_size=args.val_size,
        hidden_size=args.hidden_size,
        head_hidden=args.head_hidden or None,
        dropout=args.dropout,
        epochs=args.epochs,
        batch_size=args.batch_size,
        lr=args.lr,
        seed=args.seed,
    )

    if args.test_csv and os.path.exists(args.test_csv):
        X_te, y_te, _ = read_seq_csv(args.test_csv)
        known = np.isin(y_te, model["labels"])
        X_te, y_te = X_te[known], y_te[known]
        probs_te = gru_forward(model, X_te)
        pred_te = [model["labels"][i] for i in probs_te.argmax(axis=1)]
        ev_te = evaluate_predictions(y_te, pred_te, labels=model["labels"])
        model["metrics"]["test_samples"] = int(len(y_te))
        model["metrics"]["test_accuracy"] = ev_te["accuracy"]
        model["metrics"]["test_macro_f1"] = ev_te["macro_f1"]
        model["metrics"]["test_background_fpr"] = ev_te["background_fpr"]
        model["metrics"]["test_per_class"] = ev_te["per_class"]
        model["metrics"]["test_top_confusions"] = ev_te["top_confusions"]
        print("\n=== HELD-OUT TEST SET EVALUATION ===")
        print(format_evaluation_report(ev_te))

    out = args.out or os.path.join(ML_ROOT, "models", f"{args.language}-seq.json")
    save_model(model, out)
    print(f"Saved {out} ({os.path.getsize(out) / 1024:.1f} KiB)")
    if args.install:
        dest = install(out, args.language, os.path.dirname(ML_ROOT), suffix="-seq")
        print(f"Installed -> {dest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
