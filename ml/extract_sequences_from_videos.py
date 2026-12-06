#!/usr/bin/env python
"""Extract seq_v1 dynamic-sign rows from video datasets (e.g., PopSign ASL v1.0, FSL-105).

Supports two dataset layouts:
  1. Folder-per-label (<root>/<label>/*.mp4|mov|webm|avi):
       python extract_sequences_from_videos.py --language asl --root /path/to/popsign_videos --max-per-class 80

  2. CSV manifest (--manifest train.csv --root /path/to/clips --video-col filename --label-col label):
       python extract_sequences_from_videos.py --language fsl --root /path/to/fsl105/clips \\
         --manifest /path/to/fsl105/train.csv --video-col video --label-col label

Optional `--labels hello,thank-you,please` filters to a beginner vocabulary subset.
"""
from __future__ import annotations

import argparse
import csv
import os
import re
import sys
from collections import defaultdict
from typing import List, Tuple

import cv2
from tqdm import tqdm

from visualingo_ml.landmarker import HandLandmarker
from visualingo_ml.seq_dataset import SeqCsvWriter, default_seq_csv_path
from visualingo_ml.sequence import frame_vector_v1, segment_clip, sequence_v1

VIDEO_EXTS = {".mp4", ".mov", ".webm", ".avi", ".mkv"}


def slugify_label(raw: str) -> str:
    s = raw.strip().lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


def discover_from_folders(root: str) -> List[Tuple[str, str, str]]:
    """Return list of (video_path, label, source)."""
    items: List[Tuple[str, str, str]] = []
    for entry in sorted(os.listdir(root)):
        sub = os.path.join(root, entry)
        if not os.path.isdir(sub):
            continue
        label = slugify_label(entry)
        for fn in sorted(os.listdir(sub)):
            if os.path.splitext(fn)[1].lower() in VIDEO_EXTS:
                items.append((os.path.join(sub, fn), label, os.path.splitext(fn)[0]))
    return items


def discover_from_manifest(
    root: str, manifest: str, video_col: str, label_col: str, source_col: str | None
) -> List[Tuple[str, str, str]]:
    items: List[Tuple[str, str, str]] = []
    with open(manifest, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            rel = (row.get(video_col) or "").strip()
            lbl = (row.get(label_col) or "").strip()
            if not rel or not lbl:
                continue
            path = rel if os.path.isabs(rel) else os.path.join(root, rel)
            src = (row.get(source_col) or "").strip() if source_col else os.path.basename(os.path.dirname(path)) or "dataset"
            items.append((path, slugify_label(lbl), src))
    return items


def extract_video(path: str, lm: HandLandmarker, frame_stride: int = 1):
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        return None
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    if fps <= 1.0 or fps > 120.0:
        fps = 30.0
    timed_frames = []
    idx = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if idx % frame_stride == 0:
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            t_ms = (idx / fps) * 1000.0
            hands = lm.detect(rgb, timestamp_ms=int(t_ms))
            vec = frame_vector_v1([(h.landmarks, h.handedness) for h in hands]) if hands else None
            timed_frames.append((t_ms, vec))
        idx += 1
    cap.release()
    seg = segment_clip(timed_frames)
    if seg is None:
        return None
    raw_frames, dur_ms = seg
    return sequence_v1(raw_frames, dur_ms)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--language", required=True, choices=["asl", "fsl"])
    ap.add_argument("--root", required=True, help="dataset video directory")
    ap.add_argument("--manifest", help="optional CSV manifest listing video paths and labels")
    ap.add_argument("--video-col", default="video")
    ap.add_argument("--label-col", default="label")
    ap.add_argument("--source-col", default=None, help="optional signer/participant column for --group-by-source")
    ap.add_argument("--labels", help="optional comma-separated subset of slugified labels to extract")
    ap.add_argument("--max-per-class", type=int, default=0, help="cap extracted videos per label (0 = no limit)")
    ap.add_argument("--stride", type=int, default=1, help="process every Nth frame (default 1)")
    ap.add_argument("--out", help="output CSV (default data/<language>/sequences.csv)")
    args = ap.parse_args(argv)

    if args.manifest:
        items = discover_from_manifest(args.root, args.manifest, args.video_col, args.label_col, args.source_col)
    else:
        items = discover_from_folders(args.root)

    allow = {slugify_label(x) for x in args.labels.split(",") if x.strip()} if args.labels else None
    if allow is not None:
        items = [it for it in items if it[1] in allow]

    if not items:
        print("No matching videos found.", file=sys.stderr)
        return 1

    out = args.out or default_seq_csv_path(args.language)
    per_class = defaultdict(int)
    written = 0
    skipped = 0

    with SeqCsvWriter(out) as writer:
        for path, label, source in tqdm(items, desc=f"Extracting {args.language}"):
            if args.max_per_class > 0 and per_class[label] >= args.max_per_class:
                continue
            if not os.path.exists(path):
                skipped += 1
                continue
            # Fresh video-mode landmarker per clip keeps MediaPipe timestamps strictly monotonic per clip.
            with HandLandmarker(mode="video", num_hands=2) as lm:
                seq = extract_video(path, lm, frame_stride=max(1, args.stride))
            if seq is None:
                skipped += 1
                continue
            writer.write(label, source, seq)
            per_class[label] += 1
            written += 1

    print(f"Wrote {written} sequences across {len(per_class)} labels (skipped {skipped}) -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
