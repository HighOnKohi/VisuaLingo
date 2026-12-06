"""Export/load the ``visualingo-mlp-v1`` JSON model format and a pure-numpy forward pass."""
from __future__ import annotations

import json
import os
import shutil
from datetime import datetime, timezone
from typing import Any, Dict, List, Sequence

import numpy as np

from .features import FEATURE_SET

FORMAT = "visualingo-mlp-v1"
DECIMALS = 5


def _round(arr: np.ndarray) -> List:
    return np.round(np.asarray(arr, dtype=np.float64), DECIMALS).tolist()


def export_mlp(
    clf,
    language: str,
    labels: Sequence[str],
    metrics: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Convert a fitted sklearn MLPClassifier (relu hidden layers) to the JSON dict.

    ``labels`` must be ordered like ``clf.classes_`` (index i -> output i).
    """
    if getattr(clf, "activation", "relu") != "relu":
        raise ValueError("Only relu hidden activations are supported by visualingo-mlp-v1")
    if len(labels) < 3:
        # sklearn uses a single logistic output for binary problems; we need softmax.
        raise ValueError("visualingo-mlp-v1 export requires at least 3 classes")
    layers = []
    n = len(clf.coefs_)
    for i, (W, b) in enumerate(zip(clf.coefs_, clf.intercepts_)):
        layers.append(
            {
                "weights": _round(W),  # shape (in, out)
                "bias": _round(b),
                "activation": "softmax" if i == n - 1 else "relu",
            }
        )
    return {
        "format": FORMAT,
        "language": language,
        "features": FEATURE_SET,
        "labels": [str(l) for l in labels],
        "layers": layers,
        "metrics": metrics or {},
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


def export_seq_mlp(
    clf,
    language: str,
    labels: Sequence[str],
    metrics: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Export a sequence classifier (``seq_v1`` inputs) as ``visualingo-seq-v1``.

    Same layer layout as ``visualingo-mlp-v1``; only the header differs.
    """
    from .sequence import SEQ_FEATURE_SET, SEQ_FORMAT, SEQ_FRAMES

    model = export_mlp(clf, language, labels, metrics)
    model["format"] = SEQ_FORMAT
    model["features"] = SEQ_FEATURE_SET
    model["frames"] = SEQ_FRAMES
    return model


def load_seq_model(path: str) -> Dict[str, Any]:
    from .gru_model import GRU_FORMAT
    from .sequence import SEQ_FEATURE_SET, SEQ_FORMAT

    with open(path, "r", encoding="utf-8") as f:
        model = json.load(f)
    if model.get("format") not in (SEQ_FORMAT, GRU_FORMAT) or model.get("features") != SEQ_FEATURE_SET:
        raise ValueError(f"not a {SEQ_FORMAT} or {GRU_FORMAT} model: {path}")
    return model


def save_model(model: Dict[str, Any], path: str) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(model, f, separators=(",", ":"))


def load_model(path: str) -> Dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        model = json.load(f)
    if model.get("format") != FORMAT:
        raise ValueError(f"unexpected model format {model.get('format')!r}")
    if model.get("features") != FEATURE_SET:
        raise ValueError(f"unexpected feature set {model.get('features')!r}")
    return model


def forward(model: Dict[str, Any], X: np.ndarray) -> np.ndarray:
    """Pure-numpy forward pass; returns class probabilities (N, num_labels)."""
    if model.get("format") == "visualingo-gru-v1":
        from .gru_model import gru_forward

        return gru_forward(model, X)
    h = np.atleast_2d(np.asarray(X, dtype=np.float64))
    for layer in model["layers"]:
        W = np.asarray(layer["weights"], dtype=np.float64)
        b = np.asarray(layer["bias"], dtype=np.float64)
        h = h @ W + b
        act = layer["activation"]
        if act == "relu":
            h = np.maximum(h, 0.0)
        elif act == "softmax":
            h = h - h.max(axis=1, keepdims=True)
            e = np.exp(h)
            h = e / e.sum(axis=1, keepdims=True)
        elif act in ("linear", "identity", None):
            pass
        else:
            raise ValueError(f"unsupported activation {act!r}")
    return h


def predict_labels(model: Dict[str, Any], X: np.ndarray) -> List[str]:
    probs = forward(model, X)
    labels = model["labels"]
    return [labels[i] for i in probs.argmax(axis=1)]


def install(path: str, language: str, repo_root: str, suffix: str = "") -> str:
    """Copy a model into assets/models/<language><suffix>.json (suffix '-seq' for sequence models)."""
    dest_dir = os.path.join(repo_root, "assets", "models")
    os.makedirs(dest_dir, exist_ok=True)
    dest = os.path.join(dest_dir, f"{language}{suffix}.json")
    shutil.copyfile(path, dest)
    return dest
