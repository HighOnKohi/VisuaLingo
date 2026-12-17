"""Dataset quality inspection & audit utilities for static (`landmarks_v1`) and sequence (`seq_v1`) CSVs."""
from __future__ import annotations

import csv
import math
from collections import Counter, defaultdict
from typing import Any, Dict, List

import numpy as np

from .evaluation import check_dataset_balance
from .features import FEATURE_COLUMNS
from .sequence import FRAME_DIM, MAX_DURATION_MS, SHAPE_DIM

_STATIC_DIM = len(FEATURE_COLUMNS)  # 63


def _finite_vector(values: List[str]) -> List[float] | None:
    try:
        arr = [float(v) for v in values]
    except ValueError:
        return None
    if any(not math.isfinite(x) for x in arr):
        return None
    return arr


def inspect_static_csv(path: str, dup_threshold: float = 0.03) -> Dict[str, Any]:
    """Audit a static landmarks CSV for missing values, duplicate poses, class balance, and signer coverage."""
    class_counts: Counter[str] = Counter()
    signers_by_class: Dict[str, set[str]] = defaultdict(set)
    handedness_counts: Counter[str] = Counter()
    malformed_rows = 0
    nan_or_inf_rows = 0
    zero_rows = 0
    near_duplicate_rows = 0
    total_valid_rows = 0

    last_vec_by_group: Dict[tuple[str, str], np.ndarray] = {}

    with open(path, "r", encoding="utf-8", newline="") as f:
        reader = csv.reader(f)
        header = next(reader, None)
        if not header:
            return {
                "kind": "static",
                "path": path,
                "valid_rows": 0,
                "malformed_rows": 0,
                "nan_or_inf_rows": 0,
                "zero_rows": 0,
                "near_duplicate_rows": 0,
                "class_counts": {},
                "handedness_counts": {},
                "single_signer_classes": [],
                "warnings": ["CSV file is empty or missing header."],
            }

        has_source = "source" in header
        prefix_len = 3 if has_source else 2
        expected_len = prefix_len + _STATIC_DIM

        for row in reader:
            if not row:
                continue
            if len(row) != expected_len:
                malformed_rows += 1
                continue
            label = row[0].strip()
            handed = row[1].strip() or "Unknown"
            source = row[2].strip() if has_source else "default"
            vec_list = _finite_vector(row[prefix_len:])
            if vec_list is None:
                nan_or_inf_rows += 1
                continue
            vec = np.asarray(vec_list, dtype=np.float64)
            if float(np.linalg.norm(vec)) < 1e-6:
                zero_rows += 1
                continue

            total_valid_rows += 1
            class_counts[label] += 1
            handedness_counts[handed] += 1
            signers_by_class[label].add(source)

            grp = (label, source)
            prev = last_vec_by_group.get(grp)
            if prev is not None and float(np.linalg.norm(vec - prev)) < dup_threshold:
                near_duplicate_rows += 1
            last_vec_by_group[grp] = vec

    warnings = check_dataset_balance(
        [lbl for lbl, cnt in class_counts.items() for _ in range(cnt)]
    )
    single_signer_classes = sorted(
        lbl for lbl, srcs in signers_by_class.items() if len(srcs) < 2
    )
    if single_signer_classes:
        warnings.append(
            f"{len(single_signer_classes)} classes have only 1 signer/source tag (risk of overfitting if split randomly)."
        )
    if near_duplicate_rows > 0:
        dup_pct = 100.0 * near_duplicate_rows / max(1, total_valid_rows)
        if dup_pct >= 15.0:
            warnings.append(
                f"{near_duplicate_rows} ({dup_pct:.1f}%) consecutive poses have L2 diff < {dup_threshold:.3f}; collect with more pose variation or --min-delta."
            )
    if nan_or_inf_rows > 0 or zero_rows > 0 or malformed_rows > 0:
        warnings.append(
            f"Data integrity issues found: malformed={malformed_rows}, nan_or_inf={nan_or_inf_rows}, zero_vectors={zero_rows}."
        )

    return {
        "kind": "static",
        "path": path,
        "valid_rows": total_valid_rows,
        "malformed_rows": malformed_rows,
        "nan_or_inf_rows": nan_or_inf_rows,
        "zero_rows": zero_rows,
        "near_duplicate_rows": near_duplicate_rows,
        "class_counts": dict(sorted(class_counts.items())),
        "handedness_counts": dict(sorted(handedness_counts.items())),
        "single_signer_classes": single_signer_classes,
        "warnings": warnings,
    }


def _sequence_path_amplitude(vec: np.ndarray, frames: int) -> float:
    A_POS = SHAPE_DIM
    path = 0.0
    for t in range(1, frames):
        p0 = vec[(t - 1) * FRAME_DIM : t * FRAME_DIM]
        p1 = vec[t * FRAME_DIM : (t + 1) * FRAME_DIM]
        path += float(math.hypot(p1[A_POS] - p0[A_POS], p1[A_POS + 1] - p0[A_POS + 1]))
    return path


def inspect_sequence_csv(path: str, min_path: float = 0.05) -> Dict[str, Any]:
    """Audit a sequence CSV (`seq_v1`) for class balance, malformed rows, zero-motion clips, durations, and signers."""
    class_counts: Counter[str] = Counter()
    signers_by_class: Dict[str, set[str]] = defaultdict(set)
    durations_ms: List[float] = []
    malformed_rows = 0
    nan_or_inf_rows = 0
    low_motion_clips = 0
    duration_outliers = 0
    two_hand_clips = 0
    total_valid_rows = 0

    with open(path, "r", encoding="utf-8", newline="") as f:
        reader = csv.reader(f)
        header = next(reader, None)
        if not header:
            return {
                "kind": "sequence",
                "path": path,
                "valid_clips": 0,
                "frames_per_clip": 0,
                "malformed_rows": 0,
                "nan_or_inf_rows": 0,
                "low_motion_clips": 0,
                "duration_outliers": 0,
                "two_hand_clips": 0,
                "class_counts": {},
                "single_signer_classes": [],
                "warnings": ["CSV file is empty or missing header."],
            }

        feat_cols = [c for c in header if c.startswith("s") and c[1:].isdigit()]
        has_source = "source" in header
        prefix_len = 2 if has_source else 1
        expected_len = len(header)
        frames_per_clip = (len(feat_cols) - 1) // FRAME_DIM if feat_cols else 0
        if len(feat_cols) < 2 * FRAME_DIM + 1 or (len(feat_cols) - 1) % FRAME_DIM != 0:
            return {
                "kind": "sequence",
                "path": path,
                "valid_clips": 0,
                "frames_per_clip": 0,
                "malformed_rows": 0,
                "nan_or_inf_rows": 0,
                "low_motion_clips": 0,
                "duration_outliers": 0,
                "two_hand_clips": 0,
                "class_counts": {},
                "single_signer_classes": [],
                "warnings": [f"Unexpected sequence feature column count ({len(feat_cols)})."],
            }

        b_present_off = SHAPE_DIM + 3
        for row in reader:
            if not row:
                continue
            if len(row) != expected_len:
                malformed_rows += 1
                continue
            label = row[0].strip()
            source = row[1].strip() if has_source else "default"
            vec_list = _finite_vector(row[prefix_len:])
            if vec_list is None:
                nan_or_inf_rows += 1
                continue

            vec = np.asarray(vec_list, dtype=np.float64)
            dur_ms = float(vec[-1] * MAX_DURATION_MS)
            durations_ms.append(dur_ms)
            if dur_ms < 150.0 or dur_ms > 3950.0:
                duration_outliers += 1

            path_amp = _sequence_path_amplitude(vec, frames_per_clip)
            if path_amp < min_path and not label.startswith("_"):
                low_motion_clips += 1

            if any(vec[t * FRAME_DIM + b_present_off] > 0.5 for t in range(frames_per_clip)):
                two_hand_clips += 1

            total_valid_rows += 1
            class_counts[label] += 1
            signers_by_class[label].add(source)

    warnings = check_dataset_balance(
        [lbl for lbl, cnt in class_counts.items() for _ in range(cnt)],
        min_recommended=10,
    )
    single_signer_classes = sorted(
        lbl for lbl, srcs in signers_by_class.items() if len(srcs) < 2
    )
    if single_signer_classes:
        warnings.append(
            f"{len(single_signer_classes)} sequence classes have only 1 signer/source tag; use --group-by-source with >= 2 signers."
        )
    if low_motion_clips > 0:
        warnings.append(f"{low_motion_clips} non-background clips have normalized wrist path < {min_path:.2f}.")
    if duration_outliers > 0:
        warnings.append(f"{duration_outliers} clips have outlier durations (< 150ms or > 3950ms).")
    if nan_or_inf_rows > 0 or malformed_rows > 0:
        warnings.append(
            f"Data integrity issues found: malformed={malformed_rows}, nan_or_inf={nan_or_inf_rows}."
        )

    return {
        "kind": "sequence",
        "path": path,
        "valid_clips": total_valid_rows,
        "frames_per_clip": frames_per_clip,
        "malformed_rows": malformed_rows,
        "nan_or_inf_rows": nan_or_inf_rows,
        "low_motion_clips": low_motion_clips,
        "duration_outliers": duration_outliers,
        "two_hand_clips": two_hand_clips,
        "median_duration_ms": round(float(np.median(durations_ms)), 1) if durations_ms else 0.0,
        "class_counts": dict(sorted(class_counts.items())),
        "single_signer_classes": single_signer_classes,
        "warnings": warnings,
    }


def format_quality_report(report: Dict[str, Any]) -> str:
    kind = report.get("kind", "dataset").upper()
    lines = [f"[{kind} DATASET] {report.get('path')}"]
    if report.get("kind") == "static":
        lines.append(
            f"  rows={report['valid_rows']} classes={len(report['class_counts'])} "
            f"near_dups={report['near_duplicate_rows']} malformed={report['malformed_rows']} "
            f"nan_inf={report['nan_or_inf_rows']} zeros={report['zero_rows']}"
        )
        lines.append(f"  handedness={report.get('handedness_counts', {})}")
    else:
        lines.append(
            f"  clips={report.get('valid_clips', 0)} frames_per_clip={report.get('frames_per_clip', 0)} "
            f"classes={len(report.get('class_counts', {}))} two_hand={report.get('two_hand_clips', 0)} "
            f"low_motion={report.get('low_motion_clips', 0)} dur_outliers={report.get('duration_outliers', 0)} "
            f"median_dur={report.get('median_duration_ms', 0.0)}ms"
        )
    if report.get("warnings"):
        lines.append("  Warnings:")
        for w in report["warnings"]:
            lines.append(f"    - {w}")
    else:
        lines.append("  Status: CLEAN (no quality warnings)")
    return "\n".join(lines)
