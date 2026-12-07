#!/usr/bin/env python
"""Verify an exported visualingo-mlp-v1 OR visualingo-seq-v1 JSON with pure-numpy forward pass.

    python predict_check.py --model models/fsl.json [--csv data/fsl/landmarks.csv]
    python predict_check.py --model models/fsl-seq.json [--csv data/fsl/sequences.csv]

Prints accuracy, macro F1, per-class precision/recall/F1, background `_none` false-positive
rate, and top confusion pairs.
"""
from __future__ import annotations

import argparse
import json
import sys

import numpy as np

from visualingo_ml.dataset import default_csv_path, read_csv
from visualingo_ml.evaluation import evaluate_predictions, format_evaluation_report
from visualingo_ml.gru_model import GRU_FORMAT
from visualingo_ml.model_io import forward, load_model, load_seq_model
from visualingo_ml.seq_dataset import default_seq_csv_path, read_seq_csv
from visualingo_ml.sequence import SEQ_FORMAT


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", required=True)
    ap.add_argument("--csv", help="default data/<model.language>/{landmarks,sequences}.csv")
    args = ap.parse_args(argv)

    with open(args.model, "r", encoding="utf-8") as f:
        header = json.load(f)
    is_seq = header.get("format") in (SEQ_FORMAT, GRU_FORMAT)

    if is_seq:
        model = load_seq_model(args.model)
        csv_path = args.csv or default_seq_csv_path(model["language"])
        X, y, _ = read_seq_csv(csv_path)
    else:
        model = load_model(args.model)
        csv_path = args.csv or default_csv_path(model["language"])
        X, y, _ = read_csv(csv_path)

    probs = forward(model, X)
    labels = np.asarray(model["labels"])
    pred = labels[probs.argmax(axis=1)]
    known = np.isin(y, labels)
    ev = evaluate_predictions(y[known], pred[known], labels=list(model["labels"])) if known.any() else None

    print(f"model: {args.model}  format={model['format']}  language={model['language']}  labels={len(labels)}")
    head_desc = " -> ".join(f"{len(l['weights'])}x{len(l['bias'])}({l['activation']})" for l in model["layers"])
    if model.get("format") == GRU_FORMAT:
        print(f"arch: GRU({model['input_size']}->{model['hidden_size']}, {model.get('frames')}f) -> {head_desc}")
    else:
        print("layers: " + head_desc)
    print(f"samples: {len(y)} (known labels: {int(known.sum())})")
    print(f"probabilities sum to 1: {bool(np.allclose(probs.sum(1), 1.0))}")
    if ev is not None:
        print(f"numpy-forward accuracy on CSV: {ev['accuracy']:.4f}")
        print(format_evaluation_report(ev))
    return 0


if __name__ == "__main__":
    sys.exit(main())
