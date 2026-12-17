"""Tests for timestamp-aware sequence resampling & dataset quality inspection."""
from __future__ import annotations

import csv
import numpy as np

from visualingo_ml.features import FEATURE_COLUMNS
from visualingo_ml.quality import inspect_sequence_csv, inspect_static_csv
from visualingo_ml.seq_dataset import SEQ_HEADER
from visualingo_ml.sequence import FRAME_DIM, SEQ_DIM, SHAPE_DIM, sequence_v1, sequence_v1_timed


def _fake_frame(wx: float, wy: float = 0.5, scale: float = 0.12) -> list[float]:
    vec = [0.01 * ((i % 5) + 1) for i in range(FRAME_DIM)]
    vec[SHAPE_DIM] = wx
    vec[SHAPE_DIM + 1] = wy
    vec[SHAPE_DIM + 2] = scale
    vec[SHAPE_DIM + 3] = 0.0  # single-hand
    return vec


def test_sequence_v1_timed_matches_uniform_and_corrects_drops():
    frames = [_fake_frame(0.2 + 0.1 * k) for k in range(6)]
    uniform_ts = [k * 100.0 for k in range(6)]
    a = sequence_v1(frames, 500.0, target_frames=16)
    b = sequence_v1_timed(frames, uniform_ts, 500.0, target_frames=16)
    assert a is not None and b is not None
    np.testing.assert_allclose(a, b, atol=1e-9)

    # Dropped burst: first frame at 0ms, long gap until 800ms..1000ms
    dropped_frames = [_fake_frame(0.1), _fake_frame(0.7), _fake_frame(0.8)]
    dropped_ts = [0.0, 800.0, 1000.0]
    timed = sequence_v1_timed(dropped_frames, dropped_ts, 1000.0, target_frames=6)
    untimed = sequence_v1(dropped_frames, 1000.0, target_frames=6)
    assert timed is not None and untimed is not None
    # At k=1 (t=200ms, 25% of the 800ms gap between 0.1 and 0.7), wx should sit earlier than uniform k=1
    assert timed[1 * FRAME_DIM + SHAPE_DIM] < untimed[1 * FRAME_DIM + SHAPE_DIM]


def test_inspect_static_csv_flags_duplicates_and_bad_rows(tmp_path):
    p = tmp_path / "static.csv"
    header = ["label", "handedness", "source"] + FEATURE_COLUMNS
    row_a1 = ["A", "Right", "signer1"] + ["0.1"] * len(FEATURE_COLUMNS)
    row_a_dup = ["A", "Right", "signer1"] + ["0.1001"] * len(FEATURE_COLUMNS)
    row_bad = ["B", "Right", "signer2"] + ["nan"] * len(FEATURE_COLUMNS)
    row_zero = ["B", "Right", "signer2"] + ["0.0"] * len(FEATURE_COLUMNS)
    row_short = ["B", "Right", "signer2"] + ["0.1"] * 5

    with open(p, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerow(row_a1)
        w.writerow(row_a_dup)
        w.writerow(row_bad)
        w.writerow(row_zero)
        w.writerow(row_short)

    rep = inspect_static_csv(str(p), dup_threshold=0.05)
    assert rep["valid_rows"] == 2
    assert rep["near_duplicate_rows"] == 1
    assert rep["nan_or_inf_rows"] == 1
    assert rep["zero_rows"] == 1
    assert rep["malformed_rows"] == 1
    assert any("Data integrity issues" in w for w in rep["warnings"])


def test_inspect_sequence_csv_flags_low_motion_and_missing_none(tmp_path):
    p = tmp_path / "seq.csv"
    moving = [_fake_frame(0.2 + 0.04 * k) for k in range(16)]
    still = [_fake_frame(0.5) for _ in range(16)]
    seq_ok = sequence_v1(moving, 900.0, target_frames=16)
    seq_low = sequence_v1(still, 80.0, target_frames=16)  # short duration + zero motion
    assert seq_ok is not None and seq_low is not None and len(seq_ok) == SEQ_DIM

    with open(p, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(SEQ_HEADER)
        w.writerow(["hello", "signer1"] + [f"{v:.6f}" for v in seq_ok])
        w.writerow(["yes", "signer1"] + [f"{v:.6f}" for v in seq_low])

    rep = inspect_sequence_csv(str(p))
    assert rep["valid_clips"] == 2
    assert rep["low_motion_clips"] == 1
    assert rep["duration_outliers"] == 1
    assert any("_none" in w for w in rep["warnings"])
