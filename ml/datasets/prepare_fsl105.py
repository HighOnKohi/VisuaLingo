#!/usr/bin/env python
"""Preprocess FSL-105 (CC BY 4.0) into VisuaLingo seq_v1 dynamic sequences + official splits.

Source: https://data.mendeley.com/datasets/48y2y99mb9/2 (DOI: 10.17632/48y2y99mb9.2)
Authors: Isaiah Jassen Tupal, Melvin K. Cabatuan (De La Salle University)
License: CC BY 4.0

Features:
  - Reads official `train.csv` and `test.csv` directly alongside `clips.zip` (extracting only
    the needed clips into a local cache so disk usage stays small).
  - Normalizes video resolution (max width 480px) and samples frames consistently.
  - Runs MediaPipe HandLandmarker (2 hands) on UNMIRRORED frames, preserves 2-hand data,
    bridges missing landmarks, and exports both raw sequences (NPZ for variable-length GRU
    evaluation across K=12, 16, 24) and fixed-length `seq_v1` CSVs (`train` and `test` splits).
  - Optionally maps non-target FSL-105 categories into real `_none` out-of-vocabulary negative
    motion samples so classifiers learn to reject unknown gestures cleanly.
"""
from __future__ import annotations

import argparse
import csv
import os
import sys
import zipfile
from typing import Dict, List, Tuple

import cv2
import numpy as np
from tqdm import tqdm

ML_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ML_ROOT)

from visualingo_ml.landmarker import HandLandmarker
from visualingo_ml.seq_dataset import SeqCsvWriter
from visualingo_ml.sequence import SEQ_FRAMES, frame_vector_v1, segment_clip, sequence_v1

# VisuaLingo beginner FSL dynamic vocabulary mapping (FSL-105 label -> VisuaLingo sign ID)
FSL105_BEGINNER_MAP: Dict[str, str] = {
    "HELLO": "hello",
    "THANK YOU": "thank-you",
    "GOOD MORNING": "good-morning",
    "HOW ARE YOU": "how-are-you",
    "NICE TO MEET YOU": "nice-to-meet-you",
    "YES": "yes",
    "NO": "no",
    "UNDERSTAND": "understand",
    "DON’T UNDERSTAND": "dont-understand",
    "DON'T UNDERSTAND": "dont-understand",
    "MOTHER": "mother",
    "FATHER": "father",
    "PARENTS": "family",
    "IM FINE": "good",
    "YOURE WELCOME": "welcome",
}

# Real human out-of-vocabulary FSL signs used as `_none` background negatives (colors/calendar)
FSL105_NEGATIVE_LABELS = {
    "GRAY",
    "VIOLET",
    "BROWN",
    "APRIL",
    "AUGUST",
    "NOVEMBER",
}


def normalize_zip_path(vid_path: str) -> str:
    return vid_path.replace("\\", "/").lstrip("./")


def extract_clip_raw_frames(
    video_path: str, lm: HandLandmarker, ts_offset_ms: int = 0, max_width: int = 480, target_fps: float = 15.0
) -> Tuple[List[List[float]], float] | None:
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return None
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    if fps <= 1.0 or fps > 120.0:
        fps = 30.0
    stride = max(1, int(round(fps / target_fps)))
    timed: List[Tuple[float, List[float] | None]] = []
    idx = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if idx % stride == 0:
            h, w = frame.shape[:2]
            if w > max_width:
                scale = max_width / float(w)
                frame = cv2.resize(frame, (max_width, int(round(h * scale))), interpolation=cv2.INTER_AREA)
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            t_ms = (idx / fps) * 1000.0
            hands = lm.detect(rgb, timestamp_ms=ts_offset_ms + int(t_ms))
            vec = frame_vector_v1([(hd.landmarks, hd.handedness) for hd in hands]) if hands else None
            timed.append((t_ms, vec))
        idx += 1
    cap.release()
    return segment_clip(timed)


def read_split_csv(path: str, include_negatives: bool) -> List[Tuple[str, str, str]]:
    """Return list of (zip_member_path, mapped_label, orig_label)."""
    rows: List[Tuple[str, str, str]] = []
    with open(path, "r", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            orig = (row.get("label") or "").strip().upper()
            mapped = FSL105_BEGINNER_MAP.get(orig)
            if mapped is None and include_negatives and orig in FSL105_NEGATIVE_LABELS:
                mapped = "_none"
            if mapped is None:
                continue
            member = normalize_zip_path(row["vid_path"])
            rows.append((member, mapped, orig))
    return rows


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw-dir", default=os.path.join(ML_ROOT, "data", "raw", "fsl105"))
    ap.add_argument("--out-dir", default=os.path.join(ML_ROOT, "data", "fsl"))
    ap.add_argument("--include-negatives", action="store_true", default=True)
    ap.add_argument("--target-fps", type=float, default=15.0)
    ap.add_argument("--max-width", type=int, default=480)
    args = ap.parse_args(argv)

    zip_path = os.path.join(args.raw_dir, "clips.zip")
    train_csv = os.path.join(args.raw_dir, "train.csv")
    test_csv = os.path.join(args.raw_dir, "test.csv")
    for p in (zip_path, train_csv, test_csv):
        if not os.path.exists(p):
            print(f"Missing required FSL-105 file: {p}", file=sys.stderr)
            return 1

    os.makedirs(args.out_dir, exist_ok=True)
    extract_dir = os.path.join(args.raw_dir, "selected_clips")
    os.makedirs(extract_dir, exist_ok=True)

    train_items = read_split_csv(train_csv, args.include_negatives)
    test_items = read_split_csv(test_csv, args.include_negatives)
    all_items = [("train", *x) for x in train_items] + [("test", *x) for x in test_items]
    print(f"FSL-105 selected subset: {len(train_items)} train clips, {len(test_items)} test clips")

    # Map normalized paths inside clips.zip (handles optional leading folder)
    with zipfile.ZipFile(zip_path, "r") as zf:
        zip_lookup = {}
        for name in zf.namelist():
            norm = name.replace("\\", "/")
            zip_lookup[norm] = name
            if "/" in norm:
                zip_lookup[norm.split("/", 1)[1]] = name
            # Also match by last two segments (e.g. "7/6.MOV")
            parts = norm.split("/")
            if len(parts) >= 2:
                zip_lookup["/".join(parts[-2:])] = name

        # Extract only needed clips
        needed_paths: Dict[str, str] = {}
        for _, member, _, _ in all_items:
            parts = member.split("/")
            tail2 = "/".join(parts[-2:]) if len(parts) >= 2 else member
            zname = zip_lookup.get(member) or zip_lookup.get(tail2)
            if not zname:
                continue
            local_path = os.path.join(extract_dir, tail2.replace("/", os.sep))
            if not os.path.exists(local_path):
                os.makedirs(os.path.dirname(local_path), exist_ok=True)
                with zf.open(zname) as src, open(local_path, "wb") as dst:
                    dst.write(src.read())
            needed_paths[member] = local_path

    train_out = os.path.join(args.out_dir, "fsl105_train_sequences.csv")
    test_out = os.path.join(args.out_dir, "fsl105_test_sequences.csv")
    for p in (train_out, test_out):
        if os.path.exists(p):
            os.remove(p)

    # Also save variable-length normalized frame sequences for GRU / multi-K ablation
    raw_records = {"train": [], "test": []}
    written = {"train": 0, "test": 0}
    skipped = {"train": 0, "test": 0}

    with HandLandmarker(mode="video", num_hands=2) as lm, SeqCsvWriter(train_out) as w_tr, SeqCsvWriter(test_out) as w_te:
        for clip_idx, (split, member, label, orig_label) in enumerate(tqdm(all_items, desc="Extracting FSL-105")):
            local_path = needed_paths.get(member)
            if not local_path or not os.path.exists(local_path):
                skipped[split] += 1
                continue
            seg = extract_clip_raw_frames(
                local_path,
                lm,
                ts_offset_ms=(clip_idx + 1) * 60_000,
                max_width=args.max_width,
                target_fps=args.target_fps,
            )
            if seg is None:
                skipped[split] += 1
                continue
            raw_frames, dur_ms = seg
            seq16 = sequence_v1(raw_frames, dur_ms, target_frames=SEQ_FRAMES)
            if seq16 is None:
                skipped[split] += 1
                continue
            source_id = f"fsl105:{orig_label}:{os.path.basename(local_path)}"
            (w_tr if split == "train" else w_te).write(label, source_id, seq16)
            raw_records[split].append(
                {
                    "label": label,
                    "orig_label": orig_label,
                    "source": source_id,
                    "frames": np.asarray(raw_frames, dtype=np.float32),
                    "duration_ms": float(dur_ms),
                }
            )
            written[split] += 1

    # Persist raw variable-length sequences for GRU training & sequence-length ablation
    npz_path = os.path.join(args.out_dir, "fsl105_raw_sequences.npz")
    np.savez_compressed(
        npz_path,
        train=np.array(raw_records["train"], dtype=object),
        test=np.array(raw_records["test"], dtype=object),
    )

    print(
        f"Done! train={written['train']} (skipped {skipped['train']}), "
        f"test={written['test']} (skipped {skipped['test']}) -> {args.out_dir}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
