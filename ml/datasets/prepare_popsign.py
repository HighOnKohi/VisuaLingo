#!/usr/bin/env python
"""Preprocess PopSign ASL v1.0 (CC BY 4.0) into VisuaLingo `seq_v1` dynamic sequences.

Source (CC BY 4.0):
  - Paper: Starner et al., "PopSign ASL v1.0: An Isolated American Sign Language Dataset
    Collected via Smartphones", NeurIPS 2023 Datasets & Benchmarks.
  - HF image shards: https://huggingface.co/datasets/sign/popsign-images (CC BY 4.0)
  - Kaggle/GT MediaPipe landmark parquet format: Google ASL Signs / PopSign v1.0 (CC BY 4.0)

Supports two local input modes:
  1. `--format images` (default): reads one or more `sign/popsign-images` parquet shards
     with columns `(file, start, end, text, images)`, decodes unmirrored frames, runs
     MediaPipe HandLandmarker (2 hands), segments motion, and writes `seq_v1` CSV + raw NPZ.
  2. `--format landmarks`: reads a PopSign/Kaggle MediaPipe Holistic landmark directory with
     `train.csv` (`path, participant_id, sequence_id, sign`) and per-sequence `.parquet` files
     containing `(frame, type, landmark_index, x, y, z)` rows for `left_hand` / `right_hand`,
     preserving official `participant_id` for signer-independent splits.
"""
from __future__ import annotations

import argparse
import csv
import glob
import io
import os
import sys
from typing import Dict, List, Optional, Tuple

import numpy as np
import pyarrow.parquet as pq
from PIL import Image
from tqdm import tqdm

ML_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ML_ROOT)

from visualingo_ml.landmarker import HandLandmarker
from visualingo_ml.seq_dataset import SeqCsvWriter
from visualingo_ml.sequence import SEQ_FRAMES, frame_vector_v1, segment_clip, sequence_v1

# PopSign ASL v1.0 glosses -> VisuaLingo ASL vocabulary IDs
POPSIGN_TO_VISUALINGO: Dict[str, str] = {
    "hello": "hello",
    "bye": "goodbye",
    "thankyou": "thank-you",
    "please": "please",
    "yes": "yes",
    "no": "no",
    "sorry": "sorry",
    "help": "help",
    "water": "water",
    "food": "food",
    "eat": "eat",
    "drink": "drink",
    "more": "more",
    "bathroom": "bathroom",
    "happy": "happy",
    "sad": "sad",
    "good": "good",
    "bad": "bad",
    "friend": "friend",
    "family": "family",
    "morning": "morning",
    "where": "where",
    "who": "who",
    "what": "what",
    "all": "_none",
    "tv": "_none",
    "ball": "_none",
    "book": "_none",
    "chair": "_none",
}


def extract_signer_from_filename(file_col: str) -> str:
    """Extract participant ID from PopSign filename like `test/TV/gtsignstudy4a.8031-TV-...mp4`."""
    base = os.path.basename(file_col or "")
    prefix = base.split("-", 1)[0]
    return prefix or base


def process_image_parquet(
    parquet_files: List[str],
    out_csv: str,
    out_npz: str,
    filter_vocab: bool = True,
    max_per_class: int = 0,
    max_rows: int = 0,
) -> Tuple[int, int]:
    if os.path.exists(out_csv):
        os.remove(out_csv)

    raw_records: List[Dict] = []
    class_counts: Dict[str, int] = {}
    written = 0
    skipped = 0

    with HandLandmarker(mode="image", num_hands=2) as lm, SeqCsvWriter(out_csv) as writer:
        for pq_path in parquet_files:
            table = pq.read_table(pq_path)
            n = table.num_rows
            if max_rows > 0:
                n = min(n, max_rows)
            for row_idx in tqdm(range(n), desc=f"PopSign {os.path.basename(pq_path)}"):
                raw_text = str(table["text"][row_idx].as_py() or "").strip().lower()
                if filter_vocab:
                    label = POPSIGN_TO_VISUALINGO.get(raw_text)
                    if label is None:
                        continue
                else:
                    label = raw_text.replace(" ", "-")
                if max_per_class > 0 and class_counts.get(label, 0) >= max_per_class:
                    continue

                file_col = str(table["file"][row_idx].as_py() or f"row_{row_idx}")
                start_s = float(table["start"][row_idx].as_py() or 0.0)
                end_s = float(table["end"][row_idx].as_py() or 1.0)
                images = table["images"][row_idx].as_py() or []
                if len(images) < 2:
                    skipped += 1
                    continue

                dur_ms = max(350.0, (end_s - start_s) * 1000.0)
                timed: List[Tuple[float, Optional[List[float]]]] = []
                for img_idx, item in enumerate(images):
                    raw_bytes = item.get("bytes") if isinstance(item, dict) else None
                    if not raw_bytes:
                        continue
                    rgb = np.asarray(Image.open(io.BytesIO(raw_bytes)).convert("RGB"))
                    hands = lm.detect(rgb)
                    vec = frame_vector_v1([(h.landmarks, h.handedness) for h in hands]) if hands else None
                    t_ms = (img_idx / max(1, len(images) - 1)) * dur_ms
                    timed.append((t_ms, vec))

                seg = segment_clip(timed)
                if seg is None:
                    skipped += 1
                    continue
                raw_frames, seg_dur = seg
                seq16 = sequence_v1(raw_frames, seg_dur, target_frames=SEQ_FRAMES)
                if seq16 is None:
                    skipped += 1
                    continue

                signer = extract_signer_from_filename(file_col)
                src = f"popsign:{signer}:{os.path.basename(file_col)}"
                writer.write(label, src, seq16)
                raw_records.append(
                    {
                        "label": label,
                        "orig_label": raw_text,
                        "signer": signer,
                        "source": src,
                        "frames": np.asarray(raw_frames, dtype=np.float32),
                        "duration_ms": float(seg_dur),
                    }
                )
                class_counts[label] = class_counts.get(label, 0) + 1
                written += 1

    np.savez_compressed(out_npz, records=np.array(raw_records, dtype=object))
    return written, skipped


def process_landmark_dir(
    root_dir: str,
    out_csv: str,
    out_npz: str,
    fps: float = 30.0,
    filter_vocab: bool = True,
    max_per_class: int = 0,
) -> Tuple[int, int]:
    """Process PopSign / Kaggle ASL Signs MediaPipe Holistic `.parquet` landmark directory."""
    train_csv = os.path.join(root_dir, "train.csv")
    if not os.path.exists(train_csv):
        raise FileNotFoundError(f"Expected train.csv inside {root_dir}")
    if os.path.exists(out_csv):
        os.remove(out_csv)

    raw_records: List[Dict] = []
    class_counts: Dict[str, int] = {}
    written = 0
    skipped = 0

    with open(train_csv, "r", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    with SeqCsvWriter(out_csv) as writer:
        for row in tqdm(rows, desc="PopSign landmarks"):
            raw_text = (row.get("sign") or "").strip().lower()
            if filter_vocab:
                label = POPSIGN_TO_VISUALINGO.get(raw_text)
                if label is None:
                    continue
            else:
                label = raw_text.replace(" ", "-")
            if max_per_class > 0 and class_counts.get(label, 0) >= max_per_class:
                continue

            pq_path = os.path.join(root_dir, row["path"])
            if not os.path.exists(pq_path):
                skipped += 1
                continue

            df = pq.read_table(pq_path, columns=["frame", "type", "landmark_index", "x", "y", "z"]).to_pandas()
            df = df[df["type"].isin(["left_hand", "right_hand"])]
            if df.empty:
                skipped += 1
                continue

            frames_sorted = sorted(df["frame"].unique())
            f0 = frames_sorted[0]
            timed: List[Tuple[float, Optional[List[float]]]] = []
            for fr_id in frames_sorted:
                sub = df[df["frame"] == fr_id]
                hands = []
                for h_type, h_name in (("left_hand", "Left"), ("right_hand", "Right")):
                    h_df = sub[sub["type"] == h_type].sort_values("landmark_index")
                    if len(h_df) == 21:
                        pts = h_df[["x", "y", "z"]].to_numpy(dtype=np.float64)
                        if np.isfinite(pts).all():
                            hands.append((pts, h_name))
                vec = frame_vector_v1(hands) if hands else None
                timed.append((((fr_id - f0) / fps) * 1000.0, vec))

            seg = segment_clip(timed)
            if seg is None:
                skipped += 1
                continue
            raw_frames, seg_dur = seg
            seq16 = sequence_v1(raw_frames, seg_dur, target_frames=SEQ_FRAMES)
            if seq16 is None:
                skipped += 1
                continue

            signer = str(row.get("participant_id", "unknown"))
            seq_id = str(row.get("sequence_id", written))
            src = f"popsign:{signer}:{seq_id}"
            writer.write(label, src, seq16)
            raw_records.append(
                {
                    "label": label,
                    "orig_label": raw_text,
                    "signer": signer,
                    "source": src,
                    "frames": np.asarray(raw_frames, dtype=np.float32),
                    "duration_ms": float(seg_dur),
                }
            )
            class_counts[label] = class_counts.get(label, 0) + 1
            written += 1

    np.savez_compressed(out_npz, records=np.array(raw_records, dtype=object))
    return written, skipped


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--format", choices=["images", "landmarks"], default="images")
    ap.add_argument("--input", default=os.path.join(ML_ROOT, "data", "raw", "popsign"))
    ap.add_argument("--out-dir", default=os.path.join(ML_ROOT, "data", "asl"))
    ap.add_argument("--all-labels", action="store_true", help="do not filter to VisuaLingo ASL vocabulary")
    ap.add_argument("--max-per-class", type=int, default=0)
    ap.add_argument("--max-rows", type=int, default=0)
    args = ap.parse_args(argv)

    os.makedirs(args.out_dir, exist_ok=True)
    out_csv = os.path.join(args.out_dir, "popsign_sequences.csv")
    out_npz = os.path.join(args.out_dir, "popsign_raw_sequences.npz")

    if args.format == "images":
        files = [args.input] if os.path.isfile(args.input) else sorted(glob.glob(os.path.join(args.input, "*.parquet")))
        if not files:
            print(f"No parquet shards found at {args.input}", file=sys.stderr)
            return 1
        written, skipped = process_image_parquet(
            files,
            out_csv,
            out_npz,
            filter_vocab=not args.all_labels,
            max_per_class=args.max_per_class,
            max_rows=args.max_rows,
        )
    else:
        written, skipped = process_landmark_dir(
            args.input,
            out_csv,
            out_npz,
            filter_vocab=not args.all_labels,
            max_per_class=args.max_per_class,
        )

    print(f"Prepared PopSign ASL: {written} sequences (skipped {skipped}) -> {out_csv}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
