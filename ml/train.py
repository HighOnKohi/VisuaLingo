#!/usr/bin/env python
"""Train a landmarks_v1 MLP and export visualingo-mlp-v1 JSON.

    python train.py --language asl [--csv data/asl/landmarks.csv] [--out models/asl.json] [--install]
"""
from __future__ import annotations

import argparse
import os
import sys

import numpy as np

from visualingo_ml.dataset import ML_ROOT, default_csv_path, read_csv
from visualingo_ml.model_io import export_mlp, forward, install, save_model
from visualingo_ml.training import train_mlp


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--language", required=True, choices=["asl", "fsl"])
    ap.add_argument("--csv", help="input CSV (default data/<language>/landmarks.csv)")
    ap.add_argument("--out", help="output JSON (default models/<language>.json)")
    ap.add_argument("--hidden", default="128,64", help="hidden layer sizes, comma separated")
    ap.add_argument("--val-size", type=float, default=0.2)
    ap.add_argument("--max-iter", type=int, default=500)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--min-samples", type=int, default=5, help="drop labels with fewer samples")
    ap.add_argument("--group-by-source", action="store_true", help="split train/val by the `source` column to prevent leakage")
    ap.add_argument("--install", action="store_true", help="copy JSON to <repo>/assets/models/<language>.json")
    args = ap.parse_args(argv)

    csv_path = args.csv or default_csv_path(args.language)
    if not os.path.exists(csv_path):
        print(f"CSV not found: {csv_path}. Run collect.py or extract_from_images.py first.", file=sys.stderr)
        return 1
    X, y, df = read_csv(csv_path)
    labels, counts = np.unique(y, return_counts=True)
    keep = set(labels[counts >= args.min_samples])
    dropped = sorted(set(labels) - keep)
    mask = np.isin(y, list(keep))
    if dropped:
        print(f"Dropping labels with < {args.min_samples} samples: {dropped}")
        X, y = X[mask], y[mask]
    groups = df["source"].astype(str).to_numpy()[mask] if (args.group_by_source and "source" in df.columns) else None
    print(f"Loaded {len(y)} samples, {len(keep)} labels from {csv_path}")

    hidden = tuple(int(h) for h in args.hidden.split(",") if h.strip())
    clf, metrics = train_mlp(
        X, y, hidden=hidden, val_size=args.val_size, seed=args.seed, max_iter=args.max_iter, groups=groups
    )

    model = export_mlp(clf, args.language, list(clf.classes_), metrics)
    # Sanity check: rounded JSON weights must agree with sklearn.
    agree = float(np.mean(np.asarray(model["labels"])[forward(model, X).argmax(1)] == clf.predict(X)))
    print(f"export agreement with sklearn on full data: {agree:.4f}")

    out = args.out or os.path.join(ML_ROOT, "models", f"{args.language}.json")
    save_model(model, out)
    print(f"Saved {out} ({os.path.getsize(out) / 1024:.1f} KiB)")
    if args.install:
        dest = install(out, args.language, os.path.dirname(ML_ROOT))
        print(f"Installed -> {dest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
