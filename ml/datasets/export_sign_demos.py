#!/usr/bin/env python
"""Export compact 21-landmark hand-skeleton demos for every trained ASL & FSL sign.

Extracts ONE canonical (medoid) landmark pose/trajectory per trained sign directly
from the verified MIT / CC BY 4.0 datasets already downloaded under `ml/data/raw/`:
  - ASL static (24 letters A-Y excl. J,Z): `sid220/asl-now-fingerspelling` (MIT)
  - FSL dynamic (19 signs): `FSL-105` (CC BY 4.0) + `Transactional FSL` (CC BY 4.0)

Output: `<repo>/assets/demos/sign-demos.json` (~70-90 KiB), used offline by
`SignDemoPlayer.tsx` so users can visually see exact handshapes, hand count (1 vs 2),
and movement paths directly inside VisuaLingo without external video hosting.
"""
from __future__ import annotations

import glob
import json
import os
import sys
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

ML_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO_ROOT = os.path.dirname(ML_ROOT)
sys.path.insert(0, ML_ROOT)

from visualingo_ml.features import landmarks_v1
from visualingo_ml.landmarker import HandLandmarker
from visualingo_ml.sequence import frame_vector_v1, segment_clip, sequence_v1

# Reuse mappings from our preprocessors
from datasets.prepare_fsl105 import FSL105_BEGINNER_MAP, normalize_zip_path, read_split_csv
from datasets.prepare_transactional_fsl import TRANSACTIONAL_WORD_MAP, find_recorded_data_dir, npy_to_timed_vectors

# Prefer Transactional FSL for signs present in Transactional FSL (cleaner studio framing & 21-pt Holistic),
# and FSL-105 for the remaining 9 FSL-105 beginner signs.
PREFER_TRANSACTIONAL = {
    "hello",
    "thank-you",
    "please",
    "yes",
    "no",
    "welcome",
    "wait",
    "again",
    "how-much",
    "how-many",
}


def normalize_frames_to_viewport(
    frames: List[Dict[str, Optional[np.ndarray]]], pad: float = 0.12
) -> List[Dict[str, Any]]:
    """Center and aspect-preserve-scale all 2D (x, y) landmarks across frames into [pad .. 1-pad]."""
    pts_all = []
    for fr in frames:
        if fr["a"] is not None:
            pts_all.append(fr["a"][:, :2])
        if fr.get("b") is not None:
            pts_all.append(fr["b"][:, :2])
    if not pts_all:
        return []
    cat = np.vstack(pts_all)
    min_xy = cat.min(axis=0)
    max_xy = cat.max(axis=0)
    span = float(max(max_xy[0] - min_xy[0], max_xy[1] - min_xy[1], 1e-4))
    cx = float((min_xy[0] + max_xy[0]) * 0.5)
    cy = float((min_xy[1] + max_xy[1]) * 0.5)
    scale = (1.0 - 2.0 * pad) / span

    def _norm(arr: np.ndarray) -> List[List[float]]:
        nx = (arr[:, 0] - cx) * scale + 0.5
        ny = (arr[:, 1] - cy) * scale + 0.5
        return [[round(float(x), 3), round(float(y), 3)] for x, y in zip(nx, ny)]

    out: List[Dict[str, Any]] = []
    for fr in frames:
        item: Dict[str, Any] = {"a": _norm(fr["a"])}
        if fr.get("b") is not None:
            item["b"] = _norm(fr["b"])
        out.append(item)
    return out


def resample_skeleton_frames(
    frames: List[Dict[str, Optional[np.ndarray]]], target: int = 12
) -> List[Dict[str, Optional[np.ndarray]]]:
    n = len(frames)
    if n == 0:
        return []
    if n == 1:
        return [frames[0]]
    idxs = np.linspace(0, n - 1, target)
    out: List[Dict[str, Optional[np.ndarray]]] = []
    for pos in idxs:
        i0 = int(np.floor(pos))
        i1 = min(n - 1, i0 + 1)
        w = float(pos - i0)
        a0, a1 = frames[i0]["a"], frames[i1]["a"]
        a = a0 * (1.0 - w) + a1 * w
        b0, b1 = frames[i0].get("b"), frames[i1].get("b")
        if b0 is not None and b1 is not None:
            b = b0 * (1.0 - w) + b1 * w
        else:
            b = b0 if w < 0.5 else b1
        out.append({"a": a, "b": b})
    return out


def export_asl_static_demos() -> Tuple[Dict[str, Any], Dict[str, np.ndarray]]:
    root = os.path.join(ML_ROOT, "data", "raw", "asl_now")
    demos: Dict[str, Any] = {}
    raw_medoids: Dict[str, np.ndarray] = {}
    for letter in sorted("ABCDEFGHIKLMNOPQRSTUVWXY"):
        files = sorted(glob.glob(os.path.join(root, letter, "*.json")))
        vecs = []
        raw_pts = []
        for fp in files:
            try:
                raw = json.load(open(fp, "r", encoding="utf-8"))
                if not isinstance(raw, list) or len(raw) != 21:
                    continue
                pts = np.array([[float(p["x"]), float(p["y"]), float(p["z"])] for p in raw], dtype=np.float64)
                if not np.isfinite(pts).all():
                    continue
                vecs.append(landmarks_v1(pts, "Right"))
                raw_pts.append(pts)
            except Exception:
                continue
        if not vecs:
            continue
        mat = np.vstack(vecs)
        med = np.median(mat, axis=0)
        best_i = int(np.argmin(np.linalg.norm(mat - med, axis=1)))
        raw_medoids[letter] = raw_pts[best_i]
        norm_frames = normalize_frames_to_viewport([{"a": raw_pts[best_i], "b": None}], pad=0.14)
        demos[letter] = {
            "kind": "static",
            "hands": 1,
            "durationMs": 0,
            "frames": norm_frames,
            "source": "ASL-Now (MIT)",
        }
    return demos, raw_medoids


def _center_unit_hand(pts: np.ndarray) -> np.ndarray:
    """Return 2D/3D hand centered on wrist and scaled so max radius = 1."""
    rel = pts - pts[0]
    s = float(np.max(np.linalg.norm(rel, axis=1))) or 1.0
    return rel / s


def _transform_hand(unit_pts: np.ndarray, wx: float, wy: float, scale: float, flip_x: bool = False) -> np.ndarray:
    out = unit_pts.copy()
    if flip_x:
        out[:, 0] = -out[:, 0]
    out *= scale
    out[:, 0] += wx
    out[:, 1] += wy
    return out


def build_shared_extra_demos(
    raw_medoids: Dict[str, np.ndarray],
    number_demos: Dict[str, Any],
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """
    Build consistent 21-point hand-skeleton demos for:
      - Shared manual alphabet dynamic letters (J, Z) + numbers (0, 1..9, 10) + I-LOVE-YOU
      - ASL-only 7 dynamic starter signs (hello, thank-you, please, sorry, yes, help, more)
    Derived strictly from MIT ASL-Now & CC BY 4.0 Transactional FSL base handshapes.
    """
    shared: Dict[str, Any] = {}
    asl_only: Dict[str, Any] = {}

    # Shared numbers 0..9 (1..9 from Transactional FSL CC BY 4.0; 0 = O handshape)
    for num, demo in number_demos.items():
        shared[num] = dict(demo)
    if "O" in raw_medoids:
        shared["0"] = {
            "kind": "static",
            "hands": 1,
            "durationMs": 0,
            "frames": normalize_frames_to_viewport([{"a": raw_medoids["O"], "b": None}], pad=0.14),
            "source": "Manual Alphabet (ASL-Now MIT)",
        }

    # Shared 10: thumbs-up (A) with small side-to-side shake
    if "A" in raw_medoids:
        uA = _center_unit_hand(raw_medoids["A"])
        frames_10 = [
            {"a": _transform_hand(uA, 0.5 + 0.06 * np.sin(t * 2 * np.pi), 0.62, 0.24), "b": None}
            for t in np.linspace(0, 1, 12)
        ]
        shared["10"] = {
            "kind": "dynamic",
            "hands": 1,
            "durationMs": 1000,
            "frames": normalize_frames_to_viewport(frames_10, pad=0.13),
            "source": "ASL-Now (MIT) + Motion Guide",
        }

    # Shared J (I handshape tracing J curve) and Z (D handshape tracing Z path)
    if "I" in raw_medoids:
        uI = _center_unit_hand(raw_medoids["I"])
        j_frames = []
        for t in np.linspace(0, 1, 12):
            if t < 0.55:
                p = t / 0.55
                wx, wy = 0.56, 0.40 + 0.28 * p
            else:
                p = (t - 0.55) / 0.45
                ang = p * np.pi
                wx = 0.46 + 0.10 * np.cos(ang)
                wy = 0.68 + 0.09 * np.sin(ang)
            j_frames.append({"a": _transform_hand(uI, wx, wy, 0.20), "b": None})
        shared["J"] = {
            "kind": "dynamic",
            "hands": 1,
            "durationMs": 1150,
            "frames": normalize_frames_to_viewport(j_frames, pad=0.12),
            "source": "Manual Alphabet (ASL-Now MIT)",
        }

    if "D" in raw_medoids:
        uD = _center_unit_hand(raw_medoids["D"])
        z_waypoints = [(0.34, 0.42), (0.66, 0.42), (0.34, 0.72), (0.66, 0.72)]
        z_frames = []
        for t in np.linspace(0, 1, 12):
            seg_f = t * 3.0
            si = min(2, int(np.floor(seg_f)))
            w = seg_f - si
            x0, y0 = z_waypoints[si]
            x1, y1 = z_waypoints[si + 1]
            z_frames.append({"a": _transform_hand(uD, x0 + (x1 - x0) * w, y0 + (y1 - y0) * w, 0.19), "b": None})
        shared["Z"] = {
            "kind": "dynamic",
            "hands": 1,
            "durationMs": 1250,
            "frames": normalize_frames_to_viewport(z_frames, pad=0.12),
            "source": "Manual Alphabet (ASL-Now MIT)",
        }

    # Shared I-LOVE-YOU (composite of ASL-Now MIT 'Y' thumb+pinky + 'L' extended index finger)
    if "Y" in raw_medoids and "L" in raw_medoids:
        uY = _center_unit_hand(raw_medoids["Y"])
        uL = _center_unit_hand(raw_medoids["L"])
        ily = uY.copy()
        # Graft index finger segments (5..8) anchored at Y's index MCP (5) so proportions match cleanly
        ily[5:9] = uY[5] + (uL[5:9] - uL[5])
        shared["i-love-you"] = {
            "kind": "static",
            "hands": 1,
            "durationMs": 0,
            "frames": normalize_frames_to_viewport([{"a": ily, "b": None}], pad=0.14),
            "source": "ASL-Now (MIT)",
        }

    # --- ASL-only 7 dynamic starter signs (NEVER reused for FSL word signs!) ---
    if all(k in raw_medoids for k in ("B", "A", "S", "O")):
        uB = _center_unit_hand(raw_medoids["B"])
        uA = _center_unit_hand(raw_medoids["A"])
        uS = _center_unit_hand(raw_medoids["S"])
        uO = _center_unit_hand(raw_medoids["O"])

        # 1. HELLO: flat open palm moving outward in a smooth salute arc
        hello_frames = []
        for t in np.linspace(0, 1, 12):
            ease = t * t * (3.0 - 2.0 * t)
            wx = 0.34 + 0.36 * ease
            wy = 0.56 - 0.06 * np.sin(ease * np.pi)
            hello_frames.append({"a": _transform_hand(uB, wx, wy, 0.21 + 0.02 * ease), "b": None})
        asl_only["hello"] = {
            "kind": "dynamic",
            "hands": 1,
            "durationMs": 1100,
            "frames": normalize_frames_to_viewport(hello_frames, pad=0.12),
            "source": "ASL-Now (MIT) + Motion Guide",
        }

        # 2. THANK-YOU: flat open palm moving forward & slightly downward from chin
        ty_frames = []
        for t in np.linspace(0, 1, 12):
            ease = t * t * (3.0 - 2.0 * t)
            wx = 0.48 + 0.04 * ease
            wy = 0.44 + 0.26 * ease
            ty_frames.append({"a": _transform_hand(uB, wx, wy, 0.18 + 0.07 * ease), "b": None})
        asl_only["thank-you"] = {
            "kind": "dynamic",
            "hands": 1,
            "durationMs": 1100,
            "frames": normalize_frames_to_viewport(ty_frames, pad=0.12),
            "source": "ASL-Now (MIT) + Motion Guide",
        }

        # 3. PLEASE: flat open palm circling gently on chest
        please_frames = []
        for t in np.linspace(0, 1, 12):
            ang = t * 2.0 * np.pi
            wx = 0.50 + 0.14 * np.cos(ang)
            wy = 0.58 + 0.14 * np.sin(ang)
            please_frames.append({"a": _transform_hand(uB, wx, wy, 0.20), "b": None})
        asl_only["please"] = {
            "kind": "dynamic",
            "hands": 1,
            "durationMs": 1300,
            "frames": normalize_frames_to_viewport(please_frames, pad=0.12),
            "source": "ASL-Now (MIT) + Motion Guide",
        }

        # 4. SORRY: closed A fist circling gently on chest
        sorry_frames = []
        for t in np.linspace(0, 1, 12):
            ang = t * 2.0 * np.pi
            wx = 0.50 + 0.13 * np.cos(ang)
            wy = 0.58 + 0.13 * np.sin(ang)
            sorry_frames.append({"a": _transform_hand(uA, wx, wy, 0.20), "b": None})
        asl_only["sorry"] = {
            "kind": "dynamic",
            "hands": 1,
            "durationMs": 1300,
            "frames": normalize_frames_to_viewport(sorry_frames, pad=0.12),
            "source": "ASL-Now (MIT) + Motion Guide",
        }

        # 5. YES: closed S fist nodding up and down twice
        yes_frames = []
        for t in np.linspace(0, 1, 12):
            wy = 0.58 + 0.13 * np.sin(t * 4.0 * np.pi)
            yes_frames.append({"a": _transform_hand(uS, 0.50, wy, 0.21), "b": None})
        asl_only["yes"] = {
            "kind": "dynamic",
            "hands": 1,
            "durationMs": 1150,
            "frames": normalize_frames_to_viewport(yes_frames, pad=0.12),
            "source": "ASL-Now (MIT) + Motion Guide",
        }

        # 6. HELP: 2 hands — A thumbs-up fist resting on open palm, lifting upward together
        help_frames = []
        for t in np.linspace(0, 1, 12):
            ease = t * t * (3.0 - 2.0 * t)
            wy = 0.72 - 0.26 * ease
            help_frames.append(
                {
                    "a": _transform_hand(uA, 0.52, wy - 0.08, 0.17),
                    "b": _transform_hand(uB, 0.45, wy + 0.07, 0.17, flip_x=True),
                }
            )
        asl_only["help"] = {
            "kind": "dynamic",
            "hands": 2,
            "durationMs": 1150,
            "frames": normalize_frames_to_viewport(help_frames, pad=0.11),
            "source": "ASL-Now (MIT) + Motion Guide",
        }

        # 7. MORE: 2 hands — flattened O hands tapping fingertips together twice
        more_frames = []
        for t in np.linspace(0, 1, 12):
            sep = 0.11 + 0.11 * (0.5 + 0.5 * np.cos(t * 4.0 * np.pi))
            more_frames.append(
                {
                    "a": _transform_hand(uO, 0.50 + sep, 0.60, 0.18),
                    "b": _transform_hand(uO, 0.50 - sep, 0.60, 0.18, flip_x=True),
                }
            )
        asl_only["more"] = {
            "kind": "dynamic",
            "hands": 2,
            "durationMs": 1200,
            "frames": normalize_frames_to_viewport(more_frames, pad=0.11),
            "source": "ASL-Now (MIT) + Motion Guide",
        }

    return shared, asl_only


def extract_transactional_demo(label: str, data_dir: str) -> Optional[Dict[str, Any]]:
    inv = {v: k for k, v in TRANSACTIONAL_WORD_MAP.items()}
    folder = inv.get(label)
    if not folder:
        return None
    files = sorted(glob.glob(os.path.join(data_dir, folder, "*.npy")))
    candidates = []
    for fp in files:
        arr = np.load(fp, allow_pickle=True)
        if arr.ndim != 2 or arr.shape[1] != 225:
            continue
        timed = npy_to_timed_vectors(arr, fps=25.0)
        seg = segment_clip(timed)
        if seg is None:
            continue
        seq_vec = sequence_v1(seg[0], seg[1], target_frames=12)
        if seq_vec is None:
            continue
        candidates.append((fp, seq_vec, seg[1]))
    if not candidates:
        return None
    mat = np.vstack([c[1] for c in candidates])
    med = np.median(mat, axis=0)
    best_i = int(np.argmin(np.linalg.norm(mat - med, axis=1)))
    best_fp, _, best_dur = candidates[best_i]

    arr = np.load(best_fp, allow_pickle=True)
    skel_frames: List[Dict[str, Optional[np.ndarray]]] = []
    for i in range(arr.shape[0]):
        lh = arr[i, 99:162].reshape(21, 3)
        rh = arr[i, 162:225].reshape(21, 3)
        has_l = np.abs(lh).sum() > 1e-6 and np.isfinite(lh).all()
        has_r = np.abs(rh).sum() > 1e-6 and np.isfinite(rh).all()
        if has_r and has_l:
            skel_frames.append({"a": rh, "b": lh})
        elif has_r:
            skel_frames.append({"a": rh, "b": None})
        elif has_l:
            skel_frames.append({"a": lh, "b": None})
    if len(skel_frames) < 2:
        return None

    # Trim leading/trailing static idle padding slightly so animation loops smoothly on active gesture
    n = len(skel_frames)
    trim = max(0, int(n * 0.08))
    active = skel_frames[trim : n - trim] if n - 2 * trim >= 6 else skel_frames
    sampled = resample_skeleton_frames(active, target=12)
    two_hand_ratio = sum(1 for f in sampled if f.get("b") is not None) / len(sampled)
    if two_hand_ratio < 0.35:
        for f in sampled:
            f["b"] = None
    hands = 2 if two_hand_ratio >= 0.35 else 1
    return {
        "kind": "dynamic",
        "hands": hands,
        "durationMs": int(round(max(900, min(2200, best_dur)))),
        "frames": normalize_frames_to_viewport(sampled, pad=0.11),
        "source": "Transactional FSL (CC BY 4.0)",
    }


def extract_fsl105_demos(needed_labels: List[str]) -> Dict[str, Any]:
    npz_path = os.path.join(ML_ROOT, "data", "fsl", "fsl105_raw_sequences.npz")
    clips_dir = os.path.join(ML_ROOT, "data", "raw", "fsl105", "selected_clips")
    train_csv = os.path.join(ML_ROOT, "data", "raw", "fsl105", "train.csv")

    d105 = np.load(npz_path, allow_pickle=True)
    train_recs = list(d105["train"])

    # Map source filename -> full local clip path
    clip_lookup: Dict[str, str] = {}
    for member, mapped, orig in read_split_csv(train_csv, include_negatives=False):
        parts = member.split("/")
        tail2 = "/".join(parts[-2:]) if len(parts) >= 2 else member
        local_path = os.path.join(clips_dir, tail2.replace("/", os.sep))
        src_key = f"fsl105:{orig}:{os.path.basename(local_path)}"
        if os.path.exists(local_path):
            clip_lookup[src_key] = local_path

    demos: Dict[str, Any] = {}
    with HandLandmarker(mode="image", num_hands=2) as lm:
        for lbl in needed_labels:
            recs = [r for r in train_recs if str(r["label"]) == lbl and str(r["source"]) in clip_lookup]
            if not recs:
                continue
            vecs = [sequence_v1(r["frames"], float(r["duration_ms"]), target_frames=12) for r in recs]
            valid = [(r, v) for r, v in zip(recs, vecs) if v is not None]
            if not valid:
                continue
            mat = np.vstack([v for _, v in valid])
            med = np.median(mat, axis=0)
            best_rec = valid[int(np.argmin(np.linalg.norm(mat - med, axis=1)))][0]
            vid_path = clip_lookup[str(best_rec["source"])]

            cap = cv2.VideoCapture(vid_path)
            fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
            stride = max(1, int(round(fps / 15.0)))
            skel_frames: List[Dict[str, Optional[np.ndarray]]] = []
            idx = 0
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                if idx % stride == 0:
                    h, w = frame.shape[:2]
                    if w > 480:
                        frame = cv2.resize(frame, (480, int(round(h * 480.0 / w))), interpolation=cv2.INTER_AREA)
                    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    hands_det = lm.detect(rgb)
                    if hands_det:
                        # Primary = Right (or first)
                        right = [hd.landmarks for hd in hands_det if hd.handedness == "Right"]
                        left = [hd.landmarks for hd in hands_det if hd.handedness == "Left"]
                        if right and left:
                            skel_frames.append({"a": right[0], "b": left[0]})
                        elif len(hands_det) >= 2:
                            skel_frames.append({"a": hands_det[0].landmarks, "b": hands_det[1].landmarks})
                        else:
                            skel_frames.append({"a": hands_det[0].landmarks, "b": None})
                idx += 1
            cap.release()
            if len(skel_frames) < 2:
                continue

            sampled = resample_skeleton_frames(skel_frames, target=12)
            two_hand_ratio = sum(1 for f in sampled if f.get("b") is not None) / len(sampled)
            if two_hand_ratio < 0.35:
                for f in sampled:
                    f["b"] = None
            hands = 2 if two_hand_ratio >= 0.35 else 1
            demos[lbl] = {
                "kind": "dynamic",
                "hands": hands,
                "durationMs": int(round(max(1000, min(2000, float(best_rec["duration_ms"]))))),
                "frames": normalize_frames_to_viewport(sampled, pad=0.11),
                "source": "FSL-105 (CC BY 4.0)",
            }
    return demos


def extract_fsl_number_demos(data_dir: str) -> Dict[str, Any]:
    """Extract 1 canonical 21-point static handshape per FSL number 1..9 from Transactional FSL."""
    from datasets.prepare_transactional_fsl import TRANSACTIONAL_NUMBER_MAP

    inv = {v: k for k, v in TRANSACTIONAL_NUMBER_MAP.items() if v != "10"}
    demos: Dict[str, Any] = {}
    for num, folder in sorted(inv.items()):
        files = sorted(glob.glob(os.path.join(data_dir, folder, "*.npy")))
        vecs = []
        raw_pts = []
        for fp in files:
            arr = np.load(fp, allow_pickle=True)
            if arr.ndim != 2 or arr.shape[1] != 225:
                continue
            mid_pts = None
            mid_hand = "Right"
            valid = []
            for i in range(arr.shape[0]):
                lh = arr[i, 99:162].reshape(21, 3)
                rh = arr[i, 162:225].reshape(21, 3)
                if np.abs(rh).sum() > 1e-6 and np.isfinite(rh).all():
                    valid.append((rh, "Right"))
                elif np.abs(lh).sum() > 1e-6 and np.isfinite(lh).all():
                    valid.append((lh, "Left"))
            if not valid:
                continue
            mid_pts, mid_hand = valid[len(valid) // 2]
            vecs.append(landmarks_v1(mid_pts, mid_hand))
            raw_pts.append(mid_pts)
        if not vecs:
            continue
        mat = np.vstack(vecs)
        med = np.median(mat, axis=0)
        best_i = int(np.argmin(np.linalg.norm(mat - med, axis=1)))
        demos[num] = {
            "kind": "static",
            "hands": 1,
            "durationMs": 0,
            "frames": normalize_frames_to_viewport([{"a": raw_pts[best_i], "b": None}], pad=0.14),
            "source": "Transactional FSL (CC BY 4.0)",
        }
    return demos


def main() -> int:
    asl_static_demos, raw_medoids = export_asl_static_demos()

    # Determine exact active labels from assets/models/fsl-seq.json
    fsl_model = json.load(open(os.path.join(REPO_ROOT, "assets", "models", "fsl-seq.json"), "r", encoding="utf-8"))
    fsl_labels = [l for l in fsl_model.get("labels", []) if not l.startswith("_")]

    tx_dir = find_recorded_data_dir(os.path.join(ML_ROOT, "data", "raw", "transactional_fsl", "extracted"))
    number_demos = extract_fsl_number_demos(tx_dir) if tx_dir else {}
    shared_extra, asl_starter_dyn = build_shared_extra_demos(raw_medoids, number_demos)

    # Assemble ASL demos (A-Z, 0-10, ILY, + 7 ASL dynamic starter motions)
    asl_demos: Dict[str, Any] = {}
    asl_demos.update(asl_static_demos)
    asl_demos.update(shared_extra)
    asl_demos.update(asl_starter_dyn)

    # Assemble FSL demos (shared manual alphabet A-Z + 0-10 + ILY + 19 trained FSL dynamic signs)
    fsl_demos: Dict[str, Any] = {}
    for letter, demo in asl_static_demos.items():
        fsl_demos[letter] = {**demo, "source": "Manual Alphabet (ASL-Now MIT)"}
    fsl_demos.update(shared_extra)

    need_105: List[str] = []
    for lbl in fsl_labels:
        if lbl in PREFER_TRANSACTIONAL and tx_dir:
            demo = extract_transactional_demo(lbl, tx_dir)
            if demo is not None:
                fsl_demos[lbl] = demo
                continue
        need_105.append(lbl)

    if need_105:
        fsl_demos.update(extract_fsl105_demos(need_105))

    payload = {
        "version": 2,
        "asl": asl_demos,
        "fsl": fsl_demos,
    }
    out_path = os.path.join(REPO_ROOT, "assets", "demos", "sign-demos.json")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))

    size_kib = os.path.getsize(out_path) / 1024.0
    print(f"Exported {len(asl_demos)} ASL demos + {len(fsl_demos)} FSL demos -> {out_path} ({size_kib:.1f} KiB)")
    print("ASL keys:", sorted(asl_demos.keys()))
    print("FSL keys:", sorted(fsl_demos.keys()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
