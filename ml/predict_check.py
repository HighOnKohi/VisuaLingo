#!/usr/bin/env python
"""Verify an exported visualingo-mlp-v1 JSON with a pure-numpy forward pass.

    python predict_check.py --model models/asl.json [--csv data/asl/landmarks.csv]

Reports accuracy of the JSON model on the CSV. (Exact agreement with the sklearn
model is checked at export time in train.py and in tests/test_pipeline.py.)
"""
from __future__ import annotations

import argparse
import sys

import numpy as np

from visualingo_ml.dataset import default_csv_path, read_csv
from visualingo_ml.model_io import forward, load_model


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", required=True)
    ap.add_argument("--csv", help="default data/<model.language>/landmarks.csv")
    args = ap.parse_args(argv)

    model = load_model(args.model)
    csv_path = args.csv or default_csv_path(model["language"])
    X, y, _ = read_csv(csv_path)
    probs = forward(model, X)
    labels = np.asarray(model["labels"])
    pred = labels[probs.argmax(axis=1)]
    known = np.isin(y, labels)
    acc = float(np.mean(pred[known] == y[known])) if known.any() else float("nan")
    print(f"model: {args.model}  language={model['language']}  labels={len(labels)}")
    print(f"layers: " + " -> ".join(
        f"{len(l['weights'])}x{len(l['bias'])}({l['activation']})" for l in model["layers"]))
    print(f"samples: {len(y)} (known labels: {int(known.sum())})")
    print(f"numpy-forward accuracy on CSV: {acc:.4f}")
    print(f"probabilities sum to 1: {bool(np.allclose(probs.sum(1), 1.0))}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
