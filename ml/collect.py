#!/usr/bin/env python
"""Webcam data collection for Filipino Sign Language (FSL).

    python collect.py --language fsl --label A --samples 200

Controls: SPACE start/pause recording, q / ESC quit.
Features are computed from the UNMIRRORED camera frame; only the preview window
is mirrored (selfie view) for comfort.
"""
from __future__ import annotations

import argparse
import sys
import time

import cv2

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
    ap.add_argument("--label", required=True, help="e.g. A, 5, hello")
    ap.add_argument("--samples", type=int, default=200)
    ap.add_argument("--source", default="webcam", help="signer/session tag (for --group-by-source)")
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--interval", type=float, default=0.05, help="min seconds between saved samples")
    ap.add_argument("--out", help="CSV path (default data/<language>/landmarks.csv)")
    ap.add_argument("--autostart", action="store_true", help="start recording immediately")
    args = ap.parse_args(argv)

    cap = cv2.VideoCapture(args.camera)
    if not cap.isOpened():
        print(f"Cannot open camera {args.camera}", file=sys.stderr)
        return 1
    out = args.out or default_csv_path(args.language)
    saved = 0
    recording = args.autostart
    last = 0.0
    t0 = time.monotonic()
    win = f"VisuaLingo collect [{args.language}:{args.label}]"
    with HandLandmarker(mode="video", num_hands=1) as lm, CsvWriter(out) as writer:
        while saved < args.samples:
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
                    writer.write(args.label, h.handedness, landmarks_v1(h.landmarks, h.handedness), source=args.source)
                    saved += 1
                    last = now
            preview = cv2.flip(frame, 1)  # mirror for display only
            status = "REC" if recording else "PAUSED (space)"
            hand_txt = hands[0].handedness if hands else "no hand"
            cv2.putText(preview, f"{args.label}  {saved}/{args.samples}  {status}  {hand_txt}",
                        (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8,
                        (0, 0, 255) if recording else (255, 255, 255), 2)
            cv2.imshow(win, preview)
            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27):
                break
            if key == ord(" "):
                recording = not recording
    cap.release()
    cv2.destroyAllWindows()
    print(f"Saved {saved} samples for '{args.label}' -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
