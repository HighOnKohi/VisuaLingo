"""Evaluation metrics, confusion matrix, class balance & _none FPR diagnostics."""
from __future__ import annotations

from typing import Any, Dict, List, Sequence

import numpy as np
from sklearn.metrics import accuracy_score, confusion_matrix, precision_recall_fscore_support


def evaluate_predictions(
    y_true: Sequence[str],
    y_pred: Sequence[str],
    labels: Sequence[str] | None = None,
) -> Dict[str, Any]:
    yt = np.asarray(y_true).astype(str)
    yp = np.asarray(y_pred).astype(str)
    classes = list(labels) if labels is not None else sorted(set(yt.tolist()) | set(yp.tolist()))

    acc = float(accuracy_score(yt, yp)) if len(yt) else 0.0
    prec, rec, f1, supp = precision_recall_fscore_support(
        yt, yp, labels=classes, zero_division=0
    )
    cm = confusion_matrix(yt, yp, labels=classes)

    per_class: Dict[str, Dict[str, Any]] = {}
    for idx, cls in enumerate(classes):
        per_class[cls] = {
            "precision": round(float(prec[idx]), 4),
            "recall": round(float(rec[idx]), 4),
            "f1": round(float(f1[idx]), 4),
            "support": int(supp[idx]),
        }

    # Top confused off-diagonal pairs
    confusions: List[Dict[str, Any]] = []
    for i, actual in enumerate(classes):
        for j, predicted in enumerate(classes):
            if i != j and cm[i, j] > 0:
                confusions.append(
                    {"actual": actual, "predicted": predicted, "count": int(cm[i, j])}
                )
    confusions.sort(key=lambda x: x["count"], reverse=True)

    # Background (_none / _*) false-positive rate (non-sign classified as a real sign)
    bg_mask = np.array([lbl.startswith("_") for lbl in yt])
    bg_fpr = None
    if bg_mask.any():
        bg_fp = np.sum([not p.startswith("_") for p in yp[bg_mask]])
        bg_fpr = round(float(bg_fp / bg_mask.sum()), 4)

    active_f1 = [float(f1[i]) for i in range(len(classes)) if supp[i] > 0]
    macro_f1 = round(float(np.mean(active_f1)), 4) if active_f1 else 0.0

    return {
        "accuracy": round(acc, 4),
        "macro_f1": macro_f1,
        "background_fpr": bg_fpr,
        "labels": classes,
        "per_class": per_class,
        "confusion_matrix": cm.tolist(),
        "top_confusions": confusions[:8],
    }


def check_dataset_balance(y: Sequence[str], min_recommended: int = 20) -> List[str]:
    vals, counts = np.unique(np.asarray(y).astype(str), return_counts=True)
    warnings: List[str] = []
    if len(vals) == 0:
        return ["Dataset is empty."]
    low = [(str(v), int(c)) for v, c in zip(vals, counts) if c < min_recommended]
    if low:
        warnings.append(f"Classes with < {min_recommended} samples: {low}")
    if counts.min() > 0 and counts.max() / counts.min() > 3.0:
        warnings.append(
            f"Class imbalance detected (max={int(counts.max())}, min={int(counts.min())}, "
            f"ratio={counts.max() / counts.min():.1f}x)."
        )
    if not any(str(v).startswith("_") for v in vals):
        warnings.append("No background class (e.g. `_none`) present; false positives on idle/random motion are more likely.")
    return warnings


def format_evaluation_report(ev: Dict[str, Any]) -> str:
    lines = [
        f"accuracy={ev['accuracy']:.4f}  macro_f1={ev['macro_f1']:.4f}"
        + (f"  bg_fpr={ev['background_fpr']:.4f}" if ev["background_fpr"] is not None else ""),
        "Per-class (precision / recall / f1 / support):",
    ]
    for cls, m in ev["per_class"].items():
        lines.append(
            f"  {cls:14s}  P={m['precision']:.3f}  R={m['recall']:.3f}  F1={m['f1']:.3f}  n={m['support']}"
        )
    if ev["top_confusions"]:
        lines.append("Top confusions (actual -> predicted):")
        for c in ev["top_confusions"]:
            lines.append(f"  {c['actual']} -> {c['predicted']}: {c['count']}")
    return "\n".join(lines)
