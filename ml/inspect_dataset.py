#!/usr/bin/env python
"""Inspect static (`landmarks_v1`) and sequence (`seq_v1`) CSV datasets for quality issues.

Usage:
    python inspect_dataset.py --static data/fsl/transactional_fsl_numbers_static.csv
    python inspect_dataset.py --sequences data/fsl/fsl105_train_sequences.csv --json
"""
from __future__ import annotations

import argparse
import json
import os
import sys

from visualingo_ml.quality import (
    format_quality_report,
    inspect_sequence_csv,
    inspect_static_csv,
)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--static", help="Path to static landmarks_v1 CSV")
    ap.add_argument("--sequences", help="Path to dynamic seq_v1 CSV")
    ap.add_argument(
        "--dup-threshold",
        type=float,
        default=0.03,
        help="L2 threshold for consecutive static pose near-duplicates (default: 0.03)",
    )
    ap.add_argument(
        "--min-path",
        type=float,
        default=0.05,
        help="Min normalized trajectory path for sequence clips (default: 0.05)",
    )
    ap.add_argument("--json", action="store_true", help="Print JSON summary instead of text report")
    args = ap.parse_args(argv)

    if not args.static and not args.sequences:
        ap.error("Provide at least one of --static or --sequences.")

    reports = []
    if args.static:
        if not os.path.exists(args.static):
            print(f"Static CSV not found: {args.static}", file=sys.stderr)
            return 1
        reports.append(inspect_static_csv(args.static, dup_threshold=args.dup_threshold))
    if args.sequences:
        if not os.path.exists(args.sequences):
            print(f"Sequence CSV not found: {args.sequences}", file=sys.stderr)
            return 1
        reports.append(inspect_sequence_csv(args.sequences, min_path=args.min_path))

    if args.json:
        print(json.dumps(reports if len(reports) > 1 else reports[0], indent=2))
    else:
        for i, rep in enumerate(reports):
            if i > 0:
                print()
            print(format_quality_report(rep))
    return 0


if __name__ == "__main__":
    sys.exit(main())
