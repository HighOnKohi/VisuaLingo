#!/usr/bin/env python
"""Train a seq_v1 dynamic-sign classifier and export visualingo-seq-v1 JSON.

    python train_sequences.py --language asl [--csv data/asl/sequences.csv] [--install]

Tips
  * Collect a background class named `_none` (random arm movements, scratching,
    reaching for the mouse, transitions). Labels starting with `_` are treated
    as "not a sign" by the app, which prevents forcing unknown motions into a word.
  * Collect from several people; use --group-by-source so validation uses
    unseen sessions/people instead of near-duplicate clips.
"""
from __future__ import annotations

import argparse
import os
import sys

import numpy as np

from visualingo_ml.model_io import export_seq_mlp, forward, install, save_model
from visualingo_ml.seq_dataset import ML_ROOT, default_seq_csv_path, read_seq_csv
from visualingo_ml.sequence import FRAME_DIM, SEQ_FRAMES
from visualingo_ml.seq_training import train_seq_mlp


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--language", required=True, choices=["asl", "fsl"])
    ap.add_argument("--csv", help="input CSV (default data/<language>/sequences.csv)")
    ap.add_argument("--out", help="output JSON (default models/<language>-seq.json)")
    ap.add_argument("--hidden", default="96,48")
    ap.add_argument("--val-size", type=float, default=0.2)
    ap.add_argument("--max-iter", type=int, default=600)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--augment", type=int, default=4, help="augmented copies per training sample")
    ap.add_argument("--min-samples", type=int, default=8)
    ap.add_argument("--group-by-source", action="store_true", help="split train/val by the `source` column")
    ap.add_argument("--install", action="store_true", help="copy to <repo>/assets/models/<language>-seq.json")
    args = ap.parse_args(argv)

    csv_path = args.csv or default_seq_csv_path(args.language)
    if not os.path.exists(csv_path):
        print(f"CSV not found: {csv_path}. Run collect_sequences.py or extract_sequences_from_videos.py.", file=sys.stderr)
        return 1
    X, y, df = read_seq_csv(csv_path)
    labels, counts = np.unique(y, return_counts=True)
    keep = set(labels[counts >= args.min_samples])
    dropped = sorted(set(labels) - keep)
    if dropped:
        print(f"Dropping labels with < {args.min_samples} samples: {dropped}")
    mask = np.isin(y, list(keep))
    X, y = X[mask], y[mask]
    groups = df["source"].astype(str).to_numpy()[mask] if args.group_by_source else None
    print(f"Loaded {len(y)} sequences, {len(keep)} labels ({SEQ_FRAMES} frames x {FRAME_DIM} dims)")

    hidden = tuple(int(h) for h in args.hidden.split(",") if h.strip())
    clf, metrics = train_seq_mlp(
        X, y, hidden=hidden, val_size=args.val_size, seed=args.seed,
        max_iter=args.max_iter, augment=args.augment, groups=groups,
    )
    model = export_seq_mlp(clf, args.language, list(clf.classes_), metrics)
    agree = float(np.mean(np.asarray(model["labels"])[forward(model, X).argmax(1)] == clf.predict(X)))
    print(f"export agreement with sklearn on full data: {agree:.4f}")

    out = args.out or os.path.join(ML_ROOT, "models", f"{args.language}-seq.json")
    save_model(model, out)
    print(f"Saved {out} ({os.path.getsize(out) / 1024:.1f} KiB)")
    if args.install:
        dest = install(out, args.language, os.path.dirname(ML_ROOT), suffix="-seq")
        print(f"Installed -> {dest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
