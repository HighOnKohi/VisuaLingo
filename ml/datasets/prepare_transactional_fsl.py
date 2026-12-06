#!/usr/bin/env python
"""Preprocess Transactional Filipino Sign Language Dataset (CC BY 4.0) into VisuaLingo seq_v1.

Source: https://data.mendeley.com/datasets/jdyrr7cm4z/2 (DOI: 10.17632/jdyrr7cm4z.2)
Authors: Franz Columna, Angela Cardano (Mapua University)
License: CC BY 4.0

Source format (verified on disk):
  - 1,107 `.npy` arrays of shape `(75, 225)` float64 extracted via MediaPipe Holistic on
    unmirrored frames:
      [0:99]    = 33 pose landmarks (x, y, z)
      [99:162]  = 21 left_hand landmarks (x, y, z), zero-padded when absent
      [162:225] = 21 right_hand landmarks (x, y, z), zero-padded when absent

Separation rule:
  - Dynamic word/phrase classes (16 classes: YES, NO, THANK_YOU, WELCOME, AGAIN, HOW_MUCH,
    HOW_MANY, COIN, CASH, PLEASE, WAIT, CARD, RECEIPT, DISCOUNT, HELLO, PROBLEM) are exported
    for dynamic sequence training (`transactional_fsl_words_raw.npz` + `seq_v1` CSV).
  - Static number classes (ONE..TEN) are exported separately (`transactional_fsl_numbers.csv`)
    so numbers never mix into word/phrase dynamic classifiers.
"""
from __future__ import annotations

import argparse
import glob
import os
import sys
from typing import Dict, List, Tuple

import numpy as np

ML_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ML_ROOT)

from visualingo_ml.dataset import CsvWriter
from visualingo_ml.features import landmarks_v1
from visualingo_ml.seq_dataset import SeqCsvWriter
from visualingo_ml.sequence import SEQ_FRAMES, frame_vector_v1, segment_clip, sequence_v1

# 16 transactional FSL word/phrase classes -> VisuaLingo normalized IDs
TRANSACTIONAL_WORD_MAP: Dict[str, str] = {
    "HELLO": "hello",
    "THANK_YOU": "thank-you",
    "PLEASE": "please",
    "YES": "yes",
    "NO": "no",
    "WELCOME": "welcome",
    "AGAIN": "again",
    "WAIT": "wait",
    "HOW_MUCH": "how-much",
    "HOW_MANY": "how-many",
    "PROBLEM": "problem",
    "COIN": "coin",
    "CASH": "cash",
    "CARD": "card",
    "RECEIPT": "receipt",
    "DISCOUNT": "discount",
}

TRANSACTIONAL_NUMBER_MAP: Dict[str, str] = {
    "ONE": "1",
    "TWO": "2",
    "THREE": "3",
    "FOUR": "4",
    "FIVE": "5",
    "SIX": "6",
    "SEVEN": "7",
    "EIGHT": "8",
    "NINE": "9",
    "TEN": "10",
}


def find_recorded_data_dir(root: str) -> str | None:
    for dirpath, dirs, _ in os.walk(root):
        if "HELLO" in dirs and "THANK_YOU" in dirs:
            return dirpath
    return None


def npy_to_timed_vectors(arr: np.ndarray, fps: float = 25.0) -> List[Tuple[float, List[float] | None]]:
    """Convert (T, 225) Holistic coordinate array to VisuaLingo timed `frame_vector_v1` list."""
    timed: List[Tuple[float, List[float] | None]] = []
    for i in range(arr.shape[0]):
        row = arr[i]
        lh = row[99:162].reshape(21, 3)
        rh = row[162:225].reshape(21, 3)
        hands = []
        if np.abs(lh).sum() > 1e-6 and np.isfinite(lh).all():
            hands.append((lh, "Left"))
        if np.abs(rh).sum() > 1e-6 and np.isfinite(rh).all():
            hands.append((rh, "Right"))
        vec = frame_vector_v1(hands) if hands else None
        timed.append(((i / fps) * 1000.0, vec))
    return timed


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw-dir", default=os.path.join(ML_ROOT, "data", "raw", "transactional_fsl", "extracted"))
    ap.add_argument("--out-dir", default=os.path.join(ML_ROOT, "data", "fsl"))
    ap.add_argument("--fps", type=float, default=25.0, help="nominal capture fps for 75-frame (~3s) clips")
    args = ap.parse_args(argv)

    data_dir = find_recorded_data_dir(args.raw_dir)
    if not data_dir:
        print(f"Could not locate Transactional FSL class folders under {args.raw_dir}", file=sys.stderr)
        return 1

    os.makedirs(args.out_dir, exist_ok=True)
    word_csv = os.path.join(args.out_dir, "transactional_fsl_words_sequences.csv")
    num_csv = os.path.join(args.out_dir, "transactional_fsl_numbers_static.csv")
    for p in (word_csv, num_csv):
        if os.path.exists(p):
            os.remove(p)

    raw_word_records = []
    word_ok = word_skip = 0
    num_ok = num_rows = 0

    with SeqCsvWriter(word_csv) as sw, CsvWriter(num_csv) as nw:
        for folder in sorted(os.listdir(data_dir)):
            sub = os.path.join(data_dir, folder)
            if not os.path.isdir(sub):
                continue
            files = sorted(glob.glob(os.path.join(sub, "*.npy")))

            if folder in TRANSACTIONAL_WORD_MAP:
                mapped = TRANSACTIONAL_WORD_MAP[folder]
                for fp in files:
                    arr = np.load(fp, allow_pickle=True)
                    if arr.ndim != 2 or arr.shape[1] != 225:
                        word_skip += 1
                        continue
                    timed = npy_to_timed_vectors(arr, fps=args.fps)
                    seg = segment_clip(timed)
                    if seg is None:
                        word_skip += 1
                        continue
                    raw_frames, dur_ms = seg
                    seq16 = sequence_v1(raw_frames, dur_ms, target_frames=SEQ_FRAMES)
                    if seq16 is None:
                        word_skip += 1
                        continue
                    src = f"transactional_fsl:{folder}:{os.path.splitext(os.path.basename(fp))[0]}"
                    sw.write(mapped, src, seq16)
                    raw_word_records.append(
                        {
                            "label": mapped,
                            "orig_label": folder,
                            "source": src,
                            "frames": np.asarray(raw_frames, dtype=np.float32),
                            "duration_ms": float(dur_ms),
                        }
                    )
                    word_ok += 1

            elif folder in TRANSACTIONAL_NUMBER_MAP:
                mapped_num = TRANSACTIONAL_NUMBER_MAP[folder]
                if mapped_num == "10":
                    continue  # 10 is dynamic (shake), exclude from static numbers
                for fp in files:
                    arr = np.load(fp, allow_pickle=True)
                    if arr.ndim != 2 or arr.shape[1] != 225:
                        continue
                    # Take up to 3 steady middle frames per recording, grouped under recording source ID
                    src = f"transactional_fsl:{folder}:{os.path.splitext(os.path.basename(fp))[0]}"
                    valid_hands = []
                    for i in range(arr.shape[0]):
                        lh = arr[i, 99:162].reshape(21, 3)
                        rh = arr[i, 162:225].reshape(21, 3)
                        if np.abs(lh).sum() > 1e-6 and np.isfinite(lh).all():
                            valid_hands.append((lh, "Left"))
                        elif np.abs(rh).sum() > 1e-6 and np.isfinite(rh).all():
                            valid_hands.append((rh, "Right"))
                    if len(valid_hands) < 3:
                        continue
                    mid = len(valid_hands) // 2
                    for idx in (max(0, mid - 2), mid, min(len(valid_hands) - 1, mid + 2)):
                        pts, handed = valid_hands[idx]
                        nw.write(mapped_num, handed, landmarks_v1(pts, handed), source=src)
                        num_rows += 1
                    num_ok += 1

    npz_path = os.path.join(args.out_dir, "transactional_fsl_words_raw.npz")
    np.savez_compressed(npz_path, records=np.array(raw_word_records, dtype=object))

    print(
        f"Prepared Transactional FSL: {word_ok} word sequences (skipped {word_skip}) -> {word_csv}; "
        f"{num_ok} static number recordings ({num_rows} rows) -> {num_csv}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
