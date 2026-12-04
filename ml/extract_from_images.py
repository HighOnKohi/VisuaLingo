#!/usr/bin/env python
"""Build data/<language>/landmarks.csv from an image-folder dataset.

Layout: <root>/<label>/*.jpg|*.png  (e.g. Kaggle "ASL Alphabet" asl_alphabet_train/)

    python extract_from_images.py --language asl --root ~/datasets/asl_alphabet_train --max-per-class 500

Images are treated as UNMIRRORED camera frames. Folders listed in --skip
(default: nothing, del, space) are ignored. Labels are upper-cased for single
letters, otherwise kept as folder name lower-cased slug (use --keep-case to disable).
"""
from __future__ import annotations

import argparse
import os
import random
import sys

import cv2
from tqdm import tqdm

from visualingo_ml.dataset import CsvWriter, default_csv_path
from visualingo_ml.features import landmarks_v1
from visualingo_ml.landmarker import HandLandmarker

IMG_EXT = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


def normalize_label(name: str, keep_case: bool) -> str:
    if keep_case:
        return name
    if len(name) == 1 and name.isalpha():
        return name.upper()
    return name.strip().lower().replace(" ", "_")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--language", required=True, choices=["asl", "fsl"])
    ap.add_argument("--root", required=True)
    ap.add_argument("--max-per-class", type=int, default=0, help="0 = all")
    ap.add_argument("--out", help="CSV path (default data/<language>/landmarks.csv)")
    ap.add_argument("--skip", default="nothing,del,space", help="comma separated folder names to ignore")
    ap.add_argument("--keep-case", action="store_true")
    ap.add_argument("--also-flip", action="store_true",
                    help="also add a horizontally flipped copy (augmentation; with landmarks_v1 mirroring this mostly duplicates)")
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args(argv)

    skip = {s.strip().lower() for s in args.skip.split(",") if s.strip()}
    classes = sorted(d for d in os.listdir(args.root)
                     if os.path.isdir(os.path.join(args.root, d)) and d.lower() not in skip)
    if not classes:
        print(f"No class folders under {args.root}", file=sys.stderr)
        return 1
    out = args.out or default_csv_path(args.language)
    rng = random.Random(args.seed)
    stats = {}
    with HandLandmarker(mode="image", num_hands=1) as lm, CsvWriter(out) as writer:
        for cls in classes:
            label = normalize_label(cls, args.keep_case)
            folder = os.path.join(args.root, cls)
            files = [f for f in os.listdir(folder) if os.path.splitext(f)[1].lower() in IMG_EXT]
            rng.shuffle(files)
            ok = tried = 0
            for f in tqdm(files, desc=label, leave=False):
                if args.max_per_class and ok >= args.max_per_class:
                    break
                bgr = cv2.imread(os.path.join(folder, f))
                if bgr is None:
                    continue
                tried += 1
                rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
                frames = [rgb, cv2.flip(rgb, 1)] if args.also_flip else [rgb]
                for frame in frames:
                    hands = lm.detect(frame)
                    if hands:
                        h = hands[0]
                        writer.write(label, h.handedness, landmarks_v1(h.landmarks, h.handedness))
                        if frame is rgb:
                            ok += 1
            stats[label] = (ok, tried)
            print(f"{label}: {ok}/{tried} images with a detected hand")
    print(f"Wrote rows to {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
