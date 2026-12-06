"""Dynamic sign features ``seq_v1`` and motion segmentation.

MUST stay logically identical to ``src/recognition/sequence.ts`` (verified by
``npm run test:core`` when ``ml/.venv`` exists).

Per frame (``frame_vector_v1``), up to two hands (unmirrored MediaPipe landmarks):
  A.shape(30) A.wx A.wy A.s | B.present | B.shape(30) B.wx B.wy B.s   -> 67 floats
  * shape = landmarks_v1 of the hand, keeping SEQ_POINTS (10 points x 3)
  * A = 'Right'-labelled hand when two hands (ties -> larger scale)
  * a single 'Left' hand mirrors positions (x -> 1 - x)
Per segment (``sequence_v1``):
  center positions on the mean A wrist, divide by mean A scale, linearly
  resample to SEQ_FRAMES frames, append clipped duration -> 805 floats.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import List, Optional, Sequence, Tuple

import numpy as np

from .features import landmarks_v1

SEQ_FEATURE_SET = "seq_v1"
SEQ_FORMAT = "visualingo-seq-v1"
SEQ_FRAMES = 12
SEQ_POINTS = (2, 4, 5, 8, 9, 12, 13, 16, 17, 20)
SHAPE_DIM = len(SEQ_POINTS) * 3  # 30
FRAME_DIM = SHAPE_DIM + 3 + 1 + SHAPE_DIM + 3  # 67
SEQ_DIM = SEQ_FRAMES * FRAME_DIM + 1  # 805
MAX_DURATION_MS = 4000.0

A_POS = SHAPE_DIM
B_PRESENT = SHAPE_DIM + 3
B_POS = SHAPE_DIM + 3 + 1 + SHAPE_DIM

Hand = Tuple[np.ndarray, str]  # (21x3 landmarks, handedness)


def _scale(pts: np.ndarray) -> float:
    rel = pts - pts[0]
    return float(np.max(np.sqrt(np.sum(rel * rel, axis=1))))


def _parts(hand: Hand, mirror: bool):
    pts = np.asarray(hand[0], dtype=np.float64).reshape(21, 3)
    full = landmarks_v1(pts, hand[1]).astype(np.float64)
    shape = []
    for i in SEQ_POINTS:
        shape.extend(full[i * 3 : i * 3 + 3].tolist())
    wx = float(pts[0, 0])
    return shape, (1.0 - wx if mirror else wx), float(pts[0, 1]), _scale(pts)


def order_hands(hands: Sequence[Hand]):
    valid = [h for h in hands if np.asarray(h[0]).size == 63]
    if not valid:
        return None, None, False
    if len(valid) == 1:
        return valid[0], None, valid[0][1] == "Left"
    h0, h1 = valid[0], valid[1]
    a, b = h0, h1
    r0, r1 = h0[1] == "Right", h1[1] == "Right"
    if r0 == r1:
        if _scale(np.asarray(h1[0], dtype=np.float64).reshape(21, 3)) > _scale(
            np.asarray(h0[0], dtype=np.float64).reshape(21, 3)
        ):
            a, b = h1, h0
    elif r1:
        a, b = h1, h0
    return a, b, False


def frame_vector_v1(hands: Sequence[Hand]) -> Optional[List[float]]:
    a, b, mirror = order_hands(hands)
    if a is None:
        return None
    shape, wx, wy, s = _parts(a, mirror)
    out = shape + [wx, wy, s]
    if b is not None:
        bshape, bwx, bwy, bs = _parts(b, mirror)
        out += [1.0] + bshape + [bwx, bwy, bs]
    else:
        out += [0.0] * (1 + SHAPE_DIM + 3)
    return out


def sequence_v1(raw_frames: Sequence[Sequence[float]], duration_ms: float) -> Optional[np.ndarray]:
    frames = [list(map(float, f)) for f in raw_frames if f is not None and len(f) == FRAME_DIM]
    n = len(frames)
    if n < 2:
        return None
    cx = sum(f[A_POS] for f in frames) / n
    cy = sum(f[A_POS + 1] for f in frames) / n
    m = sum(f[A_POS + 2] for f in frames) / n
    if not m > 0:
        m = 1.0
    norm = []
    for f in frames:
        g = list(f)
        g[A_POS] = (f[A_POS] - cx) / m
        g[A_POS + 1] = (f[A_POS + 1] - cy) / m
        g[A_POS + 2] = f[A_POS + 2] / m
        if f[B_PRESENT] > 0:
            g[B_POS] = (f[B_POS] - cx) / m
            g[B_POS + 1] = (f[B_POS + 1] - cy) / m
            g[B_POS + 2] = f[B_POS + 2] / m
        norm.append(g)
    out: List[float] = []
    for k in range(SEQ_FRAMES):
        pos = k * (n - 1) / (SEQ_FRAMES - 1)
        i0 = int(math.floor(pos))
        i1 = min(n - 1, i0 + 1)
        w = pos - i0
        f0, f1 = norm[i0], norm[i1]
        out.extend(f0[d] * (1 - w) + f1[d] * w for d in range(FRAME_DIM))
    out.append(min(max(float(duration_ms), 0.0), MAX_DURATION_MS) / MAX_DURATION_MS)
    return np.asarray(out, dtype=np.float64)


# ---------------------------------------------------------------------------
# Motion segmentation (mirror of MotionSegmenter in sequence.ts)
# ---------------------------------------------------------------------------
@dataclass
class SegmenterOptions:
    start_speed: float = 1.2
    stop_speed: float = 0.5
    start_frames: int = 2
    stop_ms: float = 260
    min_ms: float = 300
    max_ms: float = 2600
    pre_roll: int = 4


def frame_speed(prev: Tuple[float, List[float]], cur: Tuple[float, List[float]]) -> float:
    dt = (cur[0] - prev[0]) / 1000.0
    if dt <= 0:
        return 0.0
    s = (prev[1][A_POS + 2] + cur[1][A_POS + 2]) / 2 or 1.0
    dx = cur[1][A_POS] - prev[1][A_POS]
    dy = cur[1][A_POS + 1] - prev[1][A_POS + 1]
    return math.hypot(dx, dy) / s / dt


@dataclass
class MotionSegmenter:
    opts: SegmenterOptions = field(default_factory=SegmenterOptions)

    def __post_init__(self):
        self.reset()

    def reset(self) -> None:
        self._history: List[Tuple[float, List[float]]] = []
        self._active: Optional[List[Tuple[float, List[float]]]] = None
        self._fast = 0
        self._rest_since: Optional[float] = None
        self._last: Optional[Tuple[float, List[float]]] = None

    def _finish(self):
        if not self._active or len(self._active) < 3:
            return None
        duration = self._active[-1][0] - self._active[0][0]
        if duration < self.opts.min_ms:
            return None
        return [f[1] for f in self._active], duration

    def push(self, t: float, vec: Optional[List[float]]):
        """Returns (frames, duration_ms) when a segment closes, else None."""
        if vec is None:
            seg = self._finish()
            self.reset()
            return seg
        cur = (float(t), list(vec))
        speed = frame_speed(self._last, cur) if self._last is not None else 0.0
        self._last = cur
        o = self.opts
        if self._active is None:
            self._history.append(cur)
            if len(self._history) > o.pre_roll + o.start_frames:
                self._history.pop(0)
            self._fast = self._fast + 1 if speed >= o.start_speed else 0
            if self._fast >= o.start_frames:
                self._active = list(self._history)
                self._history = []
                self._rest_since = None
            return None
        self._active.append(cur)
        if speed < o.stop_speed:
            if self._rest_since is None:
                self._rest_since = t
        else:
            self._rest_since = None
        span = t - self._active[0][0]
        if (self._rest_since is not None and t - self._rest_since >= o.stop_ms) or span >= o.max_ms:
            seg = self._finish()
            self._active = None
            self._fast = 0
            self._rest_since = None
            return seg
        return None


def segment_clip(frames: Sequence[Tuple[float, Optional[List[float]]]], opts: Optional[SegmenterOptions] = None):
    """Run the segmenter over a whole clip; return the longest segment or, if no
    motion segment was found, the full clip (useful for pre-trimmed dataset videos)."""
    seg = MotionSegmenter(opts or SegmenterOptions())
    found = []
    for t, v in frames:
        r = seg.push(t, v)
        if r:
            found.append(r)
    r = seg.push(frames[-1][0] if frames else 0, None)
    if r:
        found.append(r)
    if found:
        return max(found, key=lambda x: x[1])
    usable = [(t, v) for t, v in frames if v is not None]
    if len(usable) < 2:
        return None
    return [v for _, v in usable], usable[-1][0] - usable[0][0]
