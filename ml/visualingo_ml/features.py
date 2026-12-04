"""Feature extraction contract ``landmarks_v1``.

MUST stay byte-for-byte equivalent (in logic) with the TypeScript implementation
in the VisuaLingo app.

Input: 21 MediaPipe hand landmarks (x, y, z) in normalized image coordinates
from an UNMIRRORED frame, plus the MediaPipe handedness label ('Left'/'Right').

1. If handedness == 'Left', x = -x for every point (left hands look like right).
2. Subtract landmark 0 (wrist) from all points (x, y, z).
3. s = max Euclidean norm over all 21 points; if s > 0 divide every coord by s.
4. Flatten as [x0, y0, z0, x1, y1, z1, ..., x20, y20, z20] -> 63 floats.
"""
from __future__ import annotations

from typing import Iterable, Sequence

import numpy as np

FEATURE_SET = "landmarks_v1"
NUM_LANDMARKS = 21
NUM_FEATURES = NUM_LANDMARKS * 3
FEATURE_COLUMNS = [f"f{i}" for i in range(NUM_FEATURES)]


def _to_array(landmarks) -> np.ndarray:
    """Accept an (21,3) array-like, a flat 63 list, or objects with .x/.y/.z."""
    if isinstance(landmarks, np.ndarray):
        arr = landmarks.astype(np.float64)
    else:
        items = list(landmarks)
        if items and hasattr(items[0], "x"):
            arr = np.array([[p.x, p.y, p.z] for p in items], dtype=np.float64)
        else:
            arr = np.asarray(items, dtype=np.float64)
    arr = arr.reshape(-1, 3)
    if arr.shape != (NUM_LANDMARKS, 3):
        raise ValueError(f"expected {NUM_LANDMARKS} landmarks, got shape {arr.shape}")
    return arr


def landmarks_v1(landmarks, handedness: str) -> np.ndarray:
    """Compute the 63-float ``landmarks_v1`` feature vector."""
    pts = _to_array(landmarks).copy()
    if handedness == "Left":
        pts[:, 0] = -pts[:, 0]
    pts = pts - pts[0]
    s = float(np.max(np.sqrt(np.sum(pts * pts, axis=1))))
    if s > 0:
        pts = pts / s
    return pts.reshape(-1).astype(np.float32)


def batch_landmarks_v1(
    landmark_sets: Iterable, handedness: Sequence[str]
) -> np.ndarray:
    return np.stack([landmarks_v1(l, h) for l, h in zip(landmark_sets, handedness)])
