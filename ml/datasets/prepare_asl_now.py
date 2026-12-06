#!/usr/bin/env python
"""Preprocess `sid220/asl-now-fingerspelling` (MIT License) into VisuaLingo landmarks_v1 CSV.

Source: https://huggingface.co/datasets/sid220/asl-now-fingerspelling
License: MIT
Format: 2,122 JSON files (A-Z), each containing 21 MediaPipe Web HandLandmarker {x,y,z} points
        collected from multiple participants.

Notes:
  - Motion letters J and Z are excluded by default (`--exclude J,Z`) so static handshapes
    stay strictly separated from dynamic recognition.
  - Because the source JSON omits the handedness tag and contains both left & right signers,
    each recording is exported with both Right and Left `landmarks_v1` views tagged with the
    SAME recording UUID in `source` so `--group-by-source` splits NEVER leak across train/val/test.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import sys

import numpy as np

ML_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ML_ROOT)

from visualingo_ml.dataset import CsvWriter
from visualingo_ml.features import landmarks_v1


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--root", default=os.path.join(ML_ROOT, "data", "raw", "asl_now"))
    ap.add_argument("--out", default=os.path.join(ML_ROOT, "data", "asl", "landmarks_asl_now.csv"))
    ap.add_argument("--exclude", default="J,Z", help="comma-separated motion letters to exclude")
    ap.add_argument(
        "--dual-handedness",
        action="store_true",
        default=True,
        help="emit both Right and Left landmarks_v1 under the same recording source ID",
    )
    args = ap.parse_args(argv)

    if not os.path.isdir(args.root):
        print(f"Dataset root not found: {args.root}", file=sys.stderr)
        return 1

    exclude = {s.strip().upper() for s in args.exclude.split(",") if s.strip()}
    classes = sorted(
        d
        for d in os.listdir(args.root)
        if os.path.isdir(os.path.join(args.root, d)) and not d.startswith(".") and d.upper() not in exclude
    )

    if os.path.exists(args.out):
        os.remove(args.out)

    recordings = 0
    rows_written = 0
    skipped = 0
    per_class = {}

    with CsvWriter(args.out) as writer:
        for cls in classes:
            label = cls.upper()
            files = sorted(glob.glob(os.path.join(args.root, cls, "*.json")))
            ok = 0
            for fp in files:
                try:
                    raw = json.load(open(fp, "r", encoding="utf-8"))
                    if not isinstance(raw, list) or len(raw) != 21:
                        skipped += 1
                        continue
                    pts = np.array([[float(p["x"]), float(p["y"]), float(p["z"])] for p in raw], dtype=np.float64)
                    if not np.isfinite(pts).all():
                        skipped += 1
                        continue
                except Exception:
                    skipped += 1
                    continue

                rec_id = f"asl_now:{label}:{os.path.splitext(os.path.basename(fp))[0]}"
                writer.write(label, "Right", landmarks_v1(pts, "Right"), source=rec_id)
                rows_written += 1
                if args.dual_handedness:
                    # Also include the mirrored handedness under the SAME source ID so group splits stay leak-free
                    writer.write(label, "Left", landmarks_v1(pts, "Left"), source=rec_id)
                    rows_written += 1
                recordings += 1
                ok += 1
            per_class[label] = ok

    print(
        f"Prepared ASL-Now: {recordings} recordings ({rows_written} rows, skipped {skipped}) "
        f"across {len(per_class)} static classes -> {args.out}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
