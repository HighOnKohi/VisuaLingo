"""Dynamic sign features ``seq_v1`` and motion segmentation.

MUST stay logically identical to ``src/recognition/sequence.ts`` (verified by
``npm run test:core`` when ``ml/.venv`` exists).

Default SEQ_FRAMES = 16 (validated by multi-signer ablation: 0.9786 vs 0.8857 at 12 frames).
Supports arbitrary target_frames (including 12) for backward compatibility.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import List, Optional, Sequence, Tuple

import numpy as np

from .features import landmarks_v1

SEQ_FEATURE_SET = "seq_v1"
SEQ_FORMAT = "visualingo-seq-v1"
SEQ_FRAMES = 16
SEQ_POINTS = (2, 4, 5, 8, 9, 12, 13, 16, 17, 20)
SHAPE_DIM = len(SEQ_POINTS) * 3  # 30
FRAME_DIM = SHAPE_DIM + 3 + 1 + SHAPE_DIM + 3  # 67
SEQ_DIM = SEQ_FRAMES * FRAME_DIM + 1  # 1073 at 16 frames
MAX_DURATION_MS = 4000.0

A_POS = SHAPE_DIM
B_PRESENT = SHAPE_DIM + 3
B_POS = SHAPE_DIM + 3 + 1 + SHAPE_DIM

Hand = Tuple[np.ndarray, str]  # (21x3 landmarks, handedness)


def seq_dim_for_frames(frames: int) -> int:
    return frames * FRAME_DIM + 1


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


def sequence_v1(
    raw_frames: Sequence[Sequence[float]],
    duration_ms: float,
    target_frames: int = SEQ_FRAMES,
) -> Optional[np.ndarray]:
    frames = [list(map(float, f)) for f in raw_frames if f is not None and len(f) == FRAME_DIM]
    n = len(frames)
    if n < 2 or target_frames < 2:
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
    for k in range(target_frames):
        pos = k * (n - 1) / (target_frames - 1)
        i0 = int(math.floor(pos))
        i1 = min(n - 1, i0 + 1)
        w = pos - i0
        f0, f1 = norm[i0], norm[i1]
        out.extend(f0[d] * (1 - w) + f1[d] * w for d in range(FRAME_DIM))
    out.append(min(max(float(duration_ms), 0.0), MAX_DURATION_MS) / MAX_DURATION_MS)
    return np.asarray(out, dtype=np.float64)


def sequence_v1_timed(
    raw_frames: Sequence[Sequence[float]],
    timestamps: Optional[Sequence[float]],
    duration_ms: float,
    target_frames: int = SEQ_FRAMES,
) -> Optional[np.ndarray]:
    """Timestamp-aware trajectory normalization & linear time resampling.

    Matches TypeScript ``sequenceV1Timed`` bit-for-bit. When timestamps are missing,
    mismatched, or non-monotonic, falls back to ``sequence_v1``.
    """
    if timestamps is None or len(timestamps) != len(raw_frames):
        return sequence_v1(raw_frames, duration_ms, target_frames)

    frames: List[List[float]] = []
    ts: List[float] = []
    for f, t_val in zip(raw_frames, timestamps):
        if f is not None and len(f) == FRAME_DIM and math.isfinite(float(t_val)):
            frames.append([float(v) for v in f])
            ts.append(float(t_val))

    n = len(frames)
    if n < 2 or target_frames < 2:
        return None

    t0 = ts[0]
    t_last = ts[-1]
    non_decreasing = t_last > t0 and all(ts[i] >= ts[i - 1] for i in range(1, n))
    if not non_decreasing:
        return sequence_v1(frames, duration_ms, target_frames)

    cx = sum(f[A_POS] for f in frames) / n
    cy = sum(f[A_POS + 1] for f in frames) / n
    m = sum(f[A_POS + 2] for f in frames) / n
    if not m > 0:
        m = 1.0

    norm: List[List[float]] = []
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

    total_span = t_last - t0
    out: List[float] = []
    cursor = 0
    for k in range(target_frames):
        target_t = t0 + (k * total_span) / (target_frames - 1)
        while cursor < n - 2 and ts[cursor + 1] < target_t:
            cursor += 1
        i0 = cursor
        i1 = min(n - 1, cursor + 1)
        seg_dt = ts[i1] - ts[i0]
        w = max(0.0, min(1.0, (target_t - ts[i0]) / seg_dt)) if seg_dt > 1e-6 else 0.0
        f0, f1 = norm[i0], norm[i1]
        out.extend(f0[d] * (1.0 - w) + f1[d] * w for d in range(FRAME_DIM))

    out.append(min(max(float(duration_ms), 0.0), MAX_DURATION_MS) / MAX_DURATION_MS)
    return np.asarray(out, dtype=np.float64)


# ---------------------------------------------------------------------------
# Motion segmentation (mirror of MotionSegmenter in sequence.ts)
# ---------------------------------------------------------------------------
@dataclass
class SegmenterOptions:
    start_speed: float = 0.85
    stop_speed: float = 0.36
    start_frames: int = 2
    stop_ms: float = 320
    min_ms: float = 260
    max_ms: float = 2800
    min_frames: int = 6
    max_dropout_ms: float = 220
    min_path: float = 0.55
    pre_roll: int = 4


_TIP_SHAPE_OFFSETS = (3, 9, 15, 21, 27)


def _mean_tip_shift(prev: Sequence[float], cur: Sequence[float], shape_base: int) -> float:
    total = 0.0
    for o in _TIP_SHAPE_OFFSETS:
        i = shape_base + o
        total += math.sqrt(
            (cur[i] - prev[i]) ** 2 + (cur[i + 1] - prev[i + 1]) ** 2 + (cur[i + 2] - prev[i + 2]) ** 2
        )
    return total / len(_TIP_SHAPE_OFFSETS)


def frame_speed(prev: Tuple[float, List[float]], cur: Tuple[float, List[float]]) -> float:
    dt = (cur[0] - prev[0]) / 1000.0
    if dt <= 0:
        return 0.0
    pv, cv = prev[1], cur[1]
    s = (pv[A_POS + 2] + cv[A_POS + 2]) / 2 or 1.0
    wrist_a = math.hypot(cv[A_POS] - pv[A_POS], cv[A_POS + 1] - pv[A_POS + 1]) / s / dt
    scale_a = (abs(cv[A_POS + 2] - pv[A_POS + 2]) / s / dt) * 1.4
    shape_a = (_mean_tip_shift(pv, cv, 0) / dt) * 0.75
    best = max(wrist_a, scale_a, wrist_a * 0.7 + shape_a)
    if pv[B_PRESENT] > 0.5 and cv[B_PRESENT] > 0.5:
        wrist_b = math.hypot(cv[B_POS] - pv[B_POS], cv[B_POS + 1] - pv[B_POS + 1]) / s / dt
        scale_b = (abs(cv[B_POS + 2] - pv[B_POS + 2]) / s / dt) * 1.4
        shape_b = (_mean_tip_shift(pv, cv, B_PRESENT + 1) / dt) * 0.75
        best = max(best, wrist_b, scale_b, wrist_b * 0.7 + shape_b)
    return best


def segment_motion_stats(frames: Sequence[Sequence[float]]) -> Tuple[float, float, float, float]:
    """Return (path, span, scale_range, shape_path) matching sequence.ts."""
    if len(frames) < 2:
        return 0.0, 0.0, 0.0, 0.0
    scales = [f[A_POS + 2] for f in frames]
    mean_s = sum(scales) / len(scales) or 1.0
    scale_range = (max(scales) - min(scales)) / mean_s

    path_a = path_b = shape_a = shape_b = 0.0
    ax = [f[A_POS] for f in frames]
    ay = [f[A_POS + 1] for f in frames]
    bx = [f[B_POS] for f in frames if f[B_PRESENT] > 0.5]
    by = [f[B_POS + 1] for f in frames if f[B_PRESENT] > 0.5]
    for i in range(1, len(frames)):
        f, p = frames[i], frames[i - 1]
        path_a += math.hypot(f[A_POS] - p[A_POS], f[A_POS + 1] - p[A_POS + 1]) / mean_s
        shape_a += _mean_tip_shift(p, f, 0)
        if f[B_PRESENT] > 0.5 and p[B_PRESENT] > 0.5:
            path_b += math.hypot(f[B_POS] - p[B_POS], f[B_POS + 1] - p[B_POS + 1]) / mean_s
            shape_b += _mean_tip_shift(p, f, B_PRESENT + 1)
    span_a = math.hypot(max(ax) - min(ax), max(ay) - min(ay)) / mean_s
    span_b = math.hypot(max(bx) - min(bx), max(by) - min(by)) / mean_s if len(bx) >= 2 else 0.0
    return max(path_a, path_b), max(span_a, span_b), scale_range, max(shape_a, shape_b)


def has_deliberate_motion(stats: Tuple[float, float, float, float], min_path: float) -> bool:
    path, span, scale_range, shape_path = stats
    return (
        (path >= min_path and span >= 0.25)
        or (scale_range >= 0.24 and path >= 0.25)
        or shape_path >= 0.9
    )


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
        self._dropout_since: Optional[float] = None
        self._last: Optional[Tuple[float, List[float]]] = None

    def _finish(self, due_to_dropout: bool = False):
        if not self._active or len(self._active) < self.opts.min_frames:
            return None
        duration = self._active[-1][0] - self._active[0][0]
        min_req = max(self.opts.min_ms, 480.0) if due_to_dropout else self.opts.min_ms
        if duration < min_req:
            return None
        raw = [f[1] for f in self._active]
        stats = segment_motion_stats(raw)
        if not has_deliberate_motion(stats, self.opts.min_path):
            return None
        return raw, duration

    def push(self, t: float, vec: Optional[List[float]]):
        """Returns (frames, duration_ms) when a segment closes, else None."""
        o = self.opts
        if vec is None:
            if self._active is None:
                if self._dropout_since is None:
                    self._dropout_since = t
                if t - self._dropout_since > o.max_dropout_ms:
                    self.reset()
                return None
            if self._dropout_since is None:
                self._dropout_since = t
            if t - self._dropout_since > o.max_dropout_ms:
                seg = self._finish(due_to_dropout=True)
                self.reset()
                return seg
            return None

        self._dropout_since = None
        cur = (float(t), list(vec))
        speed = frame_speed(self._last, cur) if self._last is not None else 0.0
        self._last = cur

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
            seg = self._finish(due_to_dropout=False)
            self._active = None
            self._fast = 0
            self._rest_since = None
            return seg
        return None

    def flush(self):
        seg = self._finish(due_to_dropout=False)
        self.reset()
        return seg


def segment_clip(frames: Sequence[Tuple[float, Optional[List[float]]]], opts: Optional[SegmenterOptions] = None):
    """Run the segmenter over a whole clip; return the longest segment or, if no
    motion segment was found, the full clip (useful for pre-trimmed dataset videos)."""
    seg = MotionSegmenter(opts or SegmenterOptions())
    found = []
    for t, v in frames:
        r = seg.push(t, v)
        if r:
            found.append(r)
    r = seg.flush()
    if r:
        found.append(r)
    if found:
        return max(found, key=lambda x: x[1])
    usable = [(t, v) for t, v in frames if v is not None]
    if len(usable) < 2:
        return None
    return [v for _, v in usable], usable[-1][0] - usable[0][0]
