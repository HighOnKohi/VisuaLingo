#!/usr/bin/env python
"""Webcam data collection for Filipino Sign Language (FSL).

    python collect.py --language fsl --label A --samples 200 --signer signer1

Controls:
  - SPACE : start / pause recording
  - u     : undo last captured sample from this session
  - q/ESC : save & quit

Features are computed from the UNMIRRORED camera frame; only the preview window
is mirrored (selfie view) for comfort. `--min-delta` rejects near-identical consecutive
frames so datasets retain real pose diversity.
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from typing import List

import cv2
import numpy as np

from visualingo_ml.dataset import CsvWriter, default_csv_path
from visualingo_ml.features import landmarks_v1
from visualingo_ml.landmarker import HAND_CONNECTIONS, HandLandmarker


def draw(frame_bgr, landmarks):
    h, w = frame_bgr.shape[:2]
    pts = [(int(x * w), int(y * h)) for x, y, _ in landmarks]
    for a, b in HAND_CONNECTIONS:
        cv2.line(frame_bgr, pts[a], pts[b], (0, 255, 0), 2)
    for p in pts:
        cv2.circle(frame_bgr, p, 3, (0, 0, 255), -1)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--language", default="fsl", choices=["fsl"])
    ap.add_argument("--label", required=True, help="e.g. A, 5, i-love-you")
    ap.add_argument("--samples", type=int, default=200)
    ap.add_argument("--source", "--signer", dest="source", default="webcam", help="signer/session tag (for --group-by-source)")
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--interval", type=float, default=0.08, help="min seconds between saved samples")
    ap.add_argument("--min-delta", type=float, default=0.04, help="min L2 pose change from previous saved sample (0=off)")
    ap.add_argument("--out", help="CSV path (default data/<language>/landmarks.csv)")
    ap.add_argument("--autostart", action="store_true", help="start recording immediately")
    args = ap.parse_args(argv)

    cap = cv2.VideoCapture(args.camera)
    if not cap.isOpened():
        print(f"Cannot open camera {args.camera}", file=sys.stderr)
        return 1
    out = args.out or default_csv_path(args.language)
    recording = args.autostart
    last = 0.0
    t0 = time.monotonic()
    skipped_dups = 0
    captured: List[tuple[str, np.ndarray]] = []
    win = f"VisuaLingo collect [{args.language}:{args.label}]"

    with HandLandmarker(mode="video", num_hands=1) as lm:
        while len(captured) < args.samples:
            ok, frame = cap.read()
            if not ok:
                break
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)  # unmirrored
            ts = int((time.monotonic() - t0) * 1000)
            hands = lm.detect(rgb, timestamp_ms=ts)
            if hands:
                h = hands[0]
                draw(frame, h.landmarks)
                now = time.monotonic()
                if recording and now - last >= args.interval:
                    vec = landmarks_v1(h.landmarks, h.handedness)
                    is_dup = (
                        args.min_delta > 0
                        and len(captured) > 0
                        and float(np.linalg.norm(vec - captured[-1][1])) < args.min_delta
                    )
                    if is_dup:
                        skipped_dups += 1
                    else:
                        captured.append((h.handedness, vec))
                    last = now
            preview = cv2.flip(frame, 1)  # mirror for display only
            status = "REC" if recording else "PAUSED (space)"
            hand_txt = hands[0].handedness if hands else "no hand"
            cv2.putText(
                preview,
                f"{args.label}  {len(captured)}/{args.samples}  {status}  {hand_txt}  dupsSkip={skipped_dups}",
                (10, 30),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.7,
                (0, 0, 255) if recording else (255, 255, 255),
                2,
            )
            cv2.putText(
                preview,
                "SPACE: rec/pause | u: undo last | q: save & quit",
                (10, preview.shape[0] - 14),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.55,
                (210, 210, 210),
                1,
            )
            cv2.imshow(win, preview)
            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27):
                break
            if key == ord(" "):
                recording = not recording
            elif key == ord("u") and captured:
                captured.pop()
                print(f"Undid last sample (session count: {len(captured)})")
    cap.release()
    cv2.destroyAllWindows()

    if captured:
        with CsvWriter(out) as writer:
            for handed, vec in captured:
                writer.write(args.label, handed, vec, source=args.source)
    print(f"Saved {len(captured)} samples for '{args.label}' (skipped {skipped_dups} duplicates) -> {os.path.abspath(out)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
