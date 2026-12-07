#!/usr/bin/env python
"""Webcam dynamic-sign sequence collector for FSL (1 or 2 hands).

    python collect_sequences.py --language fsl --label hello --samples 30 --source signer1
    python collect_sequences.py --language fsl --label kumusta --samples 30 --auto

Modes:
  * Manual (default): press SPACE to start a sign clip, press SPACE again to save it.
  * Auto (--auto): uses the same MotionSegmenter as the app to auto-capture each movement.

Tip: Also collect a `_none` background class (reaching, scratching, random arm movement)
so the trained model rejects non-signs cleanly instead of forcing them into vocabulary words.
Features are computed from the UNMIRRORED frame; only the preview window is mirrored.
"""
from __future__ import annotations

import argparse
import sys
import time

import cv2

from visualingo_ml.landmarker import HAND_CONNECTIONS, HandLandmarker
from visualingo_ml.seq_dataset import SeqCsvWriter, default_seq_csv_path
from visualingo_ml.sequence import MotionSegmenter, frame_vector_v1, sequence_v1


def draw(frame_bgr, landmarks, color=(0, 255, 0)):
    h, w = frame_bgr.shape[:2]
    pts = [(int(x * w), int(y * h)) for x, y, _ in landmarks]
    for a, b in HAND_CONNECTIONS:
        cv2.line(frame_bgr, pts[a], pts[b], color, 2)
    for p in pts:
        cv2.circle(frame_bgr, p, 3, (0, 0, 255), -1)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--language", default="fsl", choices=["fsl"])
    ap.add_argument("--label", required=True, help="e.g. hello, thank-you, help, _none")
    ap.add_argument("--samples", type=int, default=30, help="number of clips to record")
    ap.add_argument("--source", default="webcam", help="signer/session tag (for --group-by-source)")
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--out", help="CSV path (default data/<language>/sequences.csv)")
    ap.add_argument("--auto", action="store_true", help="auto-segment movements with MotionSegmenter")
    args = ap.parse_args(argv)

    cap = cv2.VideoCapture(args.camera)
    if not cap.isOpened():
        print(f"Cannot open camera {args.camera}", file=sys.stderr)
        return 1

    out = args.out or default_seq_csv_path(args.language)
    saved = 0
    recording = False
    clip_frames = []
    clip_start_ms = 0.0
    segmenter = MotionSegmenter()
    t0 = time.monotonic()
    win = f"VisuaLingo collect_sequences [{args.language}:{args.label}]"

    with HandLandmarker(mode="video", num_hands=2) as lm, SeqCsvWriter(out) as writer:
        while saved < args.samples:
            ok, frame = cap.read()
            if not ok:
                break
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)  # unmirrored
            ts_ms = (time.monotonic() - t0) * 1000.0
            hands = lm.detect(rgb, timestamp_ms=int(ts_ms))

            for idx, h in enumerate(hands):
                draw(frame, h.landmarks, (0, 255, 0) if idx == 0 else (255, 130, 206))

            vec = frame_vector_v1([(h.landmarks, h.handedness) for h in hands]) if hands else None

            if args.auto:
                seg = segmenter.push(ts_ms, vec)
                if seg is not None:
                    raw_frames, dur_ms = seg
                    seq = sequence_v1(raw_frames, dur_ms)
                    if seq is not None:
                        writer.write(args.label, args.source, seq)
                        saved += 1
            elif recording and vec is not None:
                if not clip_frames:
                    clip_start_ms = ts_ms
                clip_frames.append(vec)

            preview = cv2.flip(frame, 1)  # mirror display only
            if args.auto:
                status = "AUTO (moving)" if segmenter._active is not None else "AUTO (ready)"
            else:
                status = f"REC ({len(clip_frames)}f)" if recording else "READY (SPACE)"
            cv2.putText(
                preview,
                f"{args.label}  {saved}/{args.samples}  {status}  hands={len(hands)}",
                (10, 30),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.7,
                (0, 0, 255) if (recording or segmenter._active is not None) else (255, 255, 255),
                2,
            )
            cv2.imshow(win, preview)

            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27):
                break
            if not args.auto and key == ord(" "):
                if not recording:
                    clip_frames = []
                    clip_start_ms = ts_ms
                    recording = True
                else:
                    recording = False
                    dur_ms = max(0.0, ts_ms - clip_start_ms)
                    seq = sequence_v1(clip_frames, dur_ms)
                    if seq is not None and len(clip_frames) >= 4:
                        writer.write(args.label, args.source, seq)
                        saved += 1
                    else:
                        print("Clip too short (<4 hand frames), discarded.")
                    clip_frames = []

    cap.release()
    cv2.destroyAllWindows()
    print(f"Saved {saved} sequence clips for '{args.label}' -> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
