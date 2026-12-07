"""Tests for seq_v1 dynamic-sign features, segmentation, training, and CLI export."""
import json
import os
import subprocess
import sys

import numpy as np

from visualingo_ml.model_io import export_seq_mlp, forward, load_seq_model, save_model
from visualingo_ml.seq_dataset import SeqCsvWriter, read_seq_csv
from visualingo_ml.seq_training import augment_sequences, train_seq_mlp
from visualingo_ml.sequence import (
    B_PRESENT,
    FRAME_DIM,
    SEQ_DIM,
    SEQ_FRAMES,
    MotionSegmenter,
    frame_vector_v1,
    order_hands,
    segment_clip,
    sequence_v1,
)

ML_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def make_hand(wx=0.5, wy=0.5, scale=0.12, open_hand=True, seed=0):
    rng = np.random.default_rng(seed)
    pts = np.zeros((21, 3), dtype=np.float64)
    # Wrist at (wx, wy, 0); fingers point upward (-y) with configurable extension
    for fi, base_idx in enumerate([1, 5, 9, 13, 17]):
        x_off = (fi - 2) * 0.22 * scale
        for j in range(4):
            mult = (0.35 + j * 0.22) if open_hand else (0.35 + min(j, 1) * 0.12)
            pts[base_idx + j] = [wx + x_off, wy - mult * scale, rng.normal(0, 0.002)]
    pts[0] = [wx, wy, 0.0]
    return pts


def test_frame_and_sequence_dimensions():
    h_r = (make_hand(0.4, 0.5, 0.12, True, 1), "Right")
    h_l = (make_hand(0.6, 0.5, 0.10, False, 2), "Left")
    v1 = frame_vector_v1([h_r])
    v2 = frame_vector_v1([h_r, h_l])
    assert len(v1) == FRAME_DIM
    assert len(v2) == FRAME_DIM
    assert v1[B_PRESENT] == 0.0
    assert v2[B_PRESENT] == 1.0

    # Two-hand ordering picks Right hand as primary A regardless of input order
    a1, b1, m1 = order_hands([h_r, h_l])
    a2, b2, m2 = order_hands([h_l, h_r])
    assert not m1 and not m2
    assert a1[1] == "Right" and a2[1] == "Right"
    assert b1[1] == "Left" and b2[1] == "Left"

    seq = sequence_v1([v1, v2, v1], 900.0)
    assert seq is not None
    assert seq.shape == (SEQ_DIM,)
    assert np.isclose(seq[-1], 900.0 / 4000.0)


def test_single_hand_left_right_mirror_invariance():
    frames_r = []
    frames_l = []
    for k in range(8):
        pts_r = make_hand(wx=0.35 + k * 0.03, wy=0.5, scale=0.12, open_hand=True, seed=k)
        pts_l = pts_r.copy()
        pts_l[:, 0] = 1.0 - pts_l[:, 0]
        frames_r.append(frame_vector_v1([(pts_r, "Right")]))
        frames_l.append(frame_vector_v1([(pts_l, "Left")]))
    sr = sequence_v1(frames_r, 800.0)
    sl = sequence_v1(frames_l, 800.0)
    assert np.allclose(sr, sl, atol=1e-6)


def test_motion_segmenter_detects_moving_clip():
    seg = MotionSegmenter()
    found = []
    t = 0.0
    # 5 idle frames -> 12 moving frames -> 14 rest frames at 30fps (33ms step)
    for k in range(31):
        if k < 5:
            wx = 0.5
        elif k < 17:
            wx = 0.5 + (k - 4) * 0.015  # fast horizontal wave
        else:
            wx = 0.5 + 12 * 0.015
        v = frame_vector_v1([(make_hand(wx=wx, wy=0.5, scale=0.1), "Right")])
        r = seg.push(t, v)
        if r is not None:
            found.append(r)
        t += 33.0
    assert len(found) == 1
    frames, dur = found[0]
    assert len(frames) >= 10
    assert dur >= 320.0

    # Brief 2-frame (66ms) tracking dropout mid-wave must NOT split or abort the segment
    seg_drop = MotionSegmenter()
    found_drop = []
    for k in range(32):
        t = k * 33.0
        if k in (10, 11):
            r = seg_drop.push(t, None)
        else:
            wx = 0.5 if k < 5 else (0.5 + (k - 4) * 0.015 if k < 17 else 0.5 + 12 * 0.015)
            r = seg_drop.push(t, frame_vector_v1([(make_hand(wx=wx, wy=0.5, scale=0.1), "Right")]))
        if r is not None:
            found_drop.append(r)
    assert len(found_drop) == 1

    # segment_clip fallback works even for a pre-trimmed static/slow clip
    slow = [(i * 50.0, frame_vector_v1([(make_hand(0.5, 0.5, 0.1), "Right")])) for i in range(6)]
    res = segment_clip(slow)
    assert res is not None and len(res[0]) == 6


def make_synthetic_sequences(n_per_class=25, seed=0):
    rng = np.random.default_rng(seed)
    rows = []
    classes = ["hello", "yes", "help", "_none"]
    for label in classes:
        for i in range(n_per_class):
            frames = []
            for k in range(SEQ_FRAMES):
                u = k / (SEQ_FRAMES - 1)
                if label == "hello":
                    wx = 0.4 + 0.25 * np.sin(u * 2 * np.pi) + rng.normal(0, 0.005)
                    wy = 0.45 + rng.normal(0, 0.005)
                    frames.append(frame_vector_v1([(make_hand(wx, wy, 0.12, True, i), "Right")]))
                elif label == "yes":
                    wx = 0.5 + rng.normal(0, 0.005)
                    wy = 0.5 + 0.12 * np.sin(u * 4 * np.pi) + rng.normal(0, 0.005)
                    frames.append(frame_vector_v1([(make_hand(wx, wy, 0.12, False, i), "Right")]))
                elif label == "help":
                    wy = 0.65 - 0.25 * u + rng.normal(0, 0.005)
                    h1 = (make_hand(0.5, wy - 0.05, 0.11, False, i), "Right")
                    h2 = (make_hand(0.5, wy + 0.05, 0.11, True, i + 100), "Left")
                    frames.append(frame_vector_v1([h1, h2]))
                else:
                    wx = 0.5 + rng.normal(0, 0.02)
                    wy = 0.5 + rng.normal(0, 0.02)
                    frames.append(frame_vector_v1([(make_hand(wx, wy, 0.12, bool(i % 2), i), "Right")]))
            seq = sequence_v1(frames, 900.0 + rng.uniform(-100, 100))
            rows.append((label, f"signer{i % 3}", seq))
    return rows


def test_seq_training_and_cli(tmp_path):
    csv_path = tmp_path / "sequences.csv"
    with SeqCsvWriter(str(csv_path)) as w:
        for lbl, src, seq in make_synthetic_sequences():
            w.write(lbl, src, seq)

    X, y, df = read_seq_csv(str(csv_path))
    assert X.shape == (100, SEQ_DIM)
    assert list(df.columns[:3]) == ["label", "source", "s0"]

    aug = augment_sequences(X[:5], 2, np.random.default_rng(0))
    assert aug.shape == (10, SEQ_DIM)

    clf, metrics = train_seq_mlp(X, y, hidden=(32, 16), augment=2, verbose=False)
    assert metrics["val_accuracy"] > 0.85

    model = export_seq_mlp(clf, "fsl", list(clf.classes_), metrics)
    out = tmp_path / "fsl-seq-export.json"
    save_model(model, str(out))
    loaded = load_seq_model(str(out))
    assert loaded["format"] == "visualingo-seq-v1"
    assert loaded["features"] == "seq_v1"
    assert loaded["frames"] == SEQ_FRAMES

    probs = forward(loaded, X)
    assert np.allclose(probs.sum(1), 1.0)
    assert (np.asarray(loaded["labels"])[probs.argmax(1)] == clf.predict(X)).all()

    # CLI end-to-end check
    cli_out = tmp_path / "fsl-seq.json"
    subprocess.run(
        [
            sys.executable,
            "train_sequences.py",
            "--language",
            "fsl",
            "--csv",
            str(csv_path),
            "--out",
            str(cli_out),
            "--hidden",
            "32,16",
            "--augment",
            "1",
            "--group-by-source",
        ],
        cwd=ML_ROOT,
        check=True,
    )
    cli_model = json.loads(cli_out.read_text(encoding="utf-8"))
    assert cli_model["format"] == "visualingo-seq-v1"
    assert cli_model["language"] == "fsl"
