"""Lightweight 1-layer GRU dynamic-sign classifier (`visualingo-gru-v1`).

Architecture (exact PyTorch <-> pure-NumPy <-> TypeScript parity):
  Input: `seq_v1` flat vector of length `T * FRAME_DIM + 1` (T frames of 67 features + clipped duration).
  1. Unidirectional 1-layer GRU (`hidden_size = H`, PyTorch `[r, z, n]` gate order):
       g_ih = x_t @ W_ih + b_ih      (W_ih shape: [FRAME_DIM, 3*H])
       g_hh = h   @ W_hh + b_hh      (W_hh shape: [H, 3*H])
       r = sigmoid(g_ih[:H] + g_hh[:H])
       z = sigmoid(g_ih[H:2H] + g_hh[H:2H])
       n = tanh(g_ih[2H:] + r * g_hh[2H:])
       h = (1 - z) * n + z * h
  2. Temporal pooling: `last_mean_max_dur` -> concat([h_last, h_mean, h_max, duration]) of dim `3*H + 1`.
  3. Classification head: standard `layers` list (`relu` / `softmax`, same format as `visualingo-mlp-v1`).

Pure-NumPy inference (`gru_forward`) requires zero PyTorch dependency at runtime.
Training (`train_seq_gru`) uses PyTorch (`torch.nn.GRU`) with AdamW, cosine LR decay,
label smoothing, class weighting, training-only sequence augmentation, and validation early stopping.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np
from sklearn.model_selection import GroupShuffleSplit, train_test_split

from .evaluation import check_dataset_balance, evaluate_predictions, format_evaluation_report
from .model_io import DECIMALS, _round
from .sequence import A_POS, B_POS, B_PRESENT, FRAME_DIM, SEQ_FEATURE_SET, SEQ_FRAMES

GRU_FORMAT = "visualingo-gru-v1"
GRU_POOLING = "last_mean_max_dur"


def _sigmoid(x: np.ndarray) -> np.ndarray:
    x_clip = np.clip(x, -60.0, 60.0)
    return 1.0 / (1.0 + np.exp(-x_clip))


def is_gru_model(model: Any) -> bool:
    return isinstance(model, dict) and model.get("format") == GRU_FORMAT


def load_gru_model(path: str) -> Dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        model = json.load(f)
    if model.get("format") != GRU_FORMAT or model.get("features") != SEQ_FEATURE_SET:
        raise ValueError(f"not a {GRU_FORMAT} model: {path}")
    return model


def gru_forward(model: Dict[str, Any], X: np.ndarray) -> np.ndarray:
    """Pure-NumPy forward pass for `visualingo-gru-v1`; returns probabilities (N, C)."""
    X_arr = np.atleast_2d(np.asarray(X, dtype=np.float64))
    n_samples, dim = X_arr.shape
    input_size = int(model.get("input_size", FRAME_DIM))
    hidden_size = int(model["hidden_size"])
    if (dim - 1) % input_size != 0:
        raise ValueError(f"input dim {dim} is not T * {input_size} + 1")
    steps = (dim - 1) // input_size
    if steps < 2:
        raise ValueError(f"sequence must have >= 2 frames, got {steps}")

    seq = X_arr[:, :-1].reshape(n_samples, steps, input_size)
    dur = X_arr[:, -1:]

    gru = model["gru"]
    W_ih = np.asarray(gru["w_ih"], dtype=np.float64)  # (D, 3H)
    W_hh = np.asarray(gru["w_hh"], dtype=np.float64)  # (H, 3H)
    b_ih = np.asarray(gru["b_ih"], dtype=np.float64)  # (3H,)
    b_hh = np.asarray(gru["b_hh"], dtype=np.float64)  # (3H,)

    H = hidden_size
    h = np.zeros((n_samples, H), dtype=np.float64)
    h_sum = np.zeros((n_samples, H), dtype=np.float64)
    h_max = np.full((n_samples, H), -np.inf, dtype=np.float64)

    for t in range(steps):
        g_ih = seq[:, t, :] @ W_ih + b_ih
        g_hh = h @ W_hh + b_hh
        r = _sigmoid(g_ih[:, :H] + g_hh[:, :H])
        z = _sigmoid(g_ih[:, H : 2 * H] + g_hh[:, H : 2 * H])
        n = np.tanh(g_ih[:, 2 * H :] + r * g_hh[:, 2 * H :])
        h = (1.0 - z) * n + z * h
        h_sum += h
        h_max = np.maximum(h_max, h)

    h_mean = h_sum / float(steps)
    pooled = np.concatenate([h, h_mean, h_max, dur], axis=1)

    a = pooled
    for layer in model["layers"]:
        W = np.asarray(layer["weights"], dtype=np.float64)
        b = np.asarray(layer["bias"], dtype=np.float64)
        a = a @ W + b
        act = layer["activation"]
        if act == "relu":
            a = np.maximum(a, 0.0)
        elif act == "softmax":
            a = a - a.max(axis=1, keepdims=True)
            e = np.exp(a)
            a = e / e.sum(axis=1, keepdims=True)
        elif act in ("linear", "identity", None):
            pass
        else:
            raise ValueError(f"unsupported activation {act!r}")
    return a


def augment_seq_batch(
    X: np.ndarray,
    rng: np.random.Generator,
    frames: int,
    noise_std: float = 0.018,
    time_warp_prob: float = 0.6,
) -> np.ndarray:
    """On-the-fly sequence augmentation applied strictly to training mini-batches."""
    A = X.astype(np.float32, copy=True)
    n = len(A)
    seq = A[:, :-1].reshape(n, frames, FRAME_DIM)

    # 1. Mild temporal sub-window crop / speed warp
    if time_warp_prob > 0.0 and frames >= 6:
        t_grid = np.linspace(0.0, 1.0, frames, dtype=np.float32)
        for i in range(n):
            if rng.random() < time_warp_prob:
                start = float(rng.uniform(0.0, 0.12))
                end = float(rng.uniform(0.88, 1.0))
                pos = (start + t_grid * (end - start)) * (frames - 1)
                i0 = np.floor(pos).astype(np.int64)
                i1 = np.minimum(frames - 1, i0 + 1)
                w = (pos - i0)[:, None]
                seq[i] = seq[i, i0] * (1.0 - w) + seq[i, i1] * w

    # 2. Gaussian landmark jitter
    seq += rng.normal(0.0, noise_std, seq.shape).astype(np.float32)

    # 3. Global trajectory scale & position shift
    scale = rng.uniform(0.85, 1.15, (n, 1)).astype(np.float32)
    shift = rng.normal(0.0, 0.14, (n, 2)).astype(np.float32)
    for base in (A_POS, B_POS):
        seq[:, :, base] = seq[:, :, base] * scale + shift[:, :1]
        seq[:, :, base + 1] = seq[:, :, base + 1] * scale + shift[:, 1:2]

    # 4. Keep absent second hand strictly zeroed
    absent = seq[:, :, B_PRESENT] < 0.5
    seq[:, :, B_PRESENT + 1 :][absent] = 0.0
    seq[:, :, B_PRESENT][absent] = 0.0

    A[:, :-1] = seq.reshape(n, -1)
    A[:, -1] = np.clip(A[:, -1] * rng.uniform(0.82, 1.22, n).astype(np.float32), 0.0, 1.0)
    return A


def _build_torch_gru(input_size: int, hidden_size: int, num_classes: int, head_hidden: Optional[int], dropout: float):
    import torch
    import torch.nn as nn

    class SeqGruNet(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.input_size = input_size
            self.hidden_size = hidden_size
            self.head_hidden = head_hidden
            self.gru = nn.GRU(
                input_size=input_size,
                hidden_size=hidden_size,
                num_layers=1,
                batch_first=True,
            )
            self.drop = nn.Dropout(dropout)
            pooled_dim = 3 * hidden_size + 1
            if head_hidden and head_hidden > 0:
                self.fc1 = nn.Linear(pooled_dim, head_hidden)
                self.fc2 = nn.Linear(head_hidden, num_classes)
            else:
                self.fc1 = None
                self.fc2 = nn.Linear(pooled_dim, num_classes)

        def forward(self, seq_x: torch.Tensor, dur: torch.Tensor) -> torch.Tensor:
            out, h_n = self.gru(seq_x)  # out: (B, T, H), h_n: (1, B, H)
            h_last = h_n[0]
            h_mean = out.mean(dim=1)
            h_max = out.max(dim=1).values
            pooled = torch.cat([h_last, h_mean, h_max, dur], dim=1)
            z = self.drop(pooled)
            if self.fc1 is not None:
                z = torch.relu(self.fc1(z))
                z = self.drop(z)
            return self.fc2(z)

    return SeqGruNet()


def export_gru(
    net: Any,
    language: str,
    labels: Sequence[str],
    frames: int,
    metrics: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Export a fitted PyTorch `SeqGruNet` to `visualingo-gru-v1` JSON dict."""
    import torch

    with torch.no_grad():
        w_ih = net.gru.weight_ih_l0.detach().cpu().numpy().T  # (D, 3H)
        w_hh = net.gru.weight_hh_l0.detach().cpu().numpy().T  # (H, 3H)
        b_ih = net.gru.bias_ih_l0.detach().cpu().numpy()  # (3H,)
        b_hh = net.gru.bias_hh_l0.detach().cpu().numpy()  # (3H,)

        layers: List[Dict[str, Any]] = []
        if net.fc1 is not None:
            layers.append(
                {
                    "weights": _round(net.fc1.weight.detach().cpu().numpy().T),
                    "bias": _round(net.fc1.bias.detach().cpu().numpy()),
                    "activation": "relu",
                }
            )
        layers.append(
            {
                "weights": _round(net.fc2.weight.detach().cpu().numpy().T),
                "bias": _round(net.fc2.bias.detach().cpu().numpy()),
                "activation": "softmax",
            }
        )

    return {
        "format": GRU_FORMAT,
        "language": language,
        "features": SEQ_FEATURE_SET,
        "pooling": GRU_POOLING,
        "frames": int(frames),
        "input_size": int(net.input_size),
        "hidden_size": int(net.hidden_size),
        "labels": [str(lbl) for lbl in labels],
        "gru": {
            "w_ih": _round(w_ih),
            "w_hh": _round(w_hh),
            "b_ih": _round(b_ih),
            "b_hh": _round(b_hh),
        },
        "layers": layers,
        "metrics": metrics or {},
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


def train_seq_gru(
    X: np.ndarray,
    y: Sequence[str],
    language: str,
    *,
    X_val: Optional[np.ndarray] = None,
    y_val: Optional[Sequence[str]] = None,
    groups: Optional[np.ndarray] = None,
    val_size: float = 0.2,
    hidden_size: int = 48,
    head_hidden: Optional[int] = None,
    dropout: float = 0.25,
    epochs: int = 120,
    batch_size: int = 32,
    lr: float = 2.5e-3,
    weight_decay: float = 1e-2,
    label_smoothing: float = 0.05,
    augment_prob: float = 0.85,
    patience: int = 25,
    seed: int = 42,
    verbose: bool = True,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Train a 1-layer PyTorch GRU on `seq_v1` vectors and return `(exported_model, metrics)`."""
    import torch
    import torch.nn as nn

    torch.manual_seed(seed)
    np.random.seed(seed)
    rng = np.random.default_rng(seed)

    X_arr = np.asarray(X, dtype=np.float32)
    y_arr = np.asarray(y).astype(str)
    frames = (X_arr.shape[1] - 1) // FRAME_DIM
    if frames * FRAME_DIM + 1 != X_arr.shape[1]:
        raise ValueError(f"X width {X_arr.shape[1]} is not T * {FRAME_DIM} + 1")

    if X_val is not None and y_val is not None:
        X_tr, y_tr = X_arr, y_arr
        X_va = np.asarray(X_val, dtype=np.float32)
        y_va = np.asarray(y_val).astype(str)
        split_kind = "explicit"
    else:
        classes_all, counts_all = np.unique(y_arr, return_counts=True)
        if len(classes_all) < 3:
            raise ValueError(f"need >= 3 classes, got {list(classes_all)}")
        if groups is not None and len(np.unique(groups)) > 1:
            tr_idx, va_idx = next(
                GroupShuffleSplit(n_splits=1, test_size=val_size, random_state=seed).split(X_arr, y_arr, groups)
            )
            X_tr, X_va, y_tr, y_va = X_arr[tr_idx], X_arr[va_idx], y_arr[tr_idx], y_arr[va_idx]
            split_kind = "group"
        else:
            stratify = y_arr if counts_all.min() >= 2 else None
            X_tr, X_va, y_tr, y_va = train_test_split(
                X_arr, y_arr, test_size=val_size, random_state=seed, stratify=stratify
            )
            split_kind = "stratified"

    classes = sorted(set(y_tr.tolist()) | set(y_va.tolist()))
    label_to_idx = {c: i for i, c in enumerate(classes)}
    y_tr_i = np.array([label_to_idx[c] for c in y_tr], dtype=np.int64)
    y_va_i = np.array([label_to_idx[c] for c in y_va], dtype=np.int64)

    # Inverse-frequency class weights (mild sqrt damping so rare classes get help without destabilizing)
    counts = np.bincount(y_tr_i, minlength=len(classes)).astype(np.float32)
    counts = np.maximum(counts, 1.0)
    cls_weights = np.sqrt(counts.mean() / counts)
    cls_weights_t = torch.tensor(cls_weights, dtype=torch.float32)

    net = _build_torch_gru(FRAME_DIM, hidden_size, len(classes), head_hidden, dropout)
    criterion = nn.CrossEntropyLoss(weight=cls_weights_t, label_smoothing=label_smoothing)
    optimizer = torch.optim.AdamW(net.parameters(), lr=lr, weight_decay=weight_decay)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(10, epochs), eta_min=lr * 0.05)

    def _to_tensors(mat: np.ndarray) -> Tuple[torch.Tensor, torch.Tensor]:
        seq_t = torch.from_numpy(mat[:, :-1].reshape(len(mat), frames, FRAME_DIM))
        dur_t = torch.from_numpy(mat[:, -1:])
        return seq_t, dur_t

    X_va_seq, X_va_dur = _to_tensors(X_va)
    y_va_t = torch.from_numpy(y_va_i)

    best_score = (-1.0, -1e9)  # (val_macro_f1, -val_loss)
    best_state: Optional[Dict[str, torch.Tensor]] = None
    best_epoch = 0
    no_improve = 0

    n_tr = len(X_tr)
    for epoch in range(1, epochs + 1):
        net.train()
        perm = rng.permutation(n_tr)
        for start in range(0, n_tr, batch_size):
            idx = perm[start : start + batch_size]
            xb = X_tr[idx]
            if rng.random() < augment_prob:
                xb = augment_seq_batch(xb, rng, frames=frames)
            seq_b, dur_b = _to_tensors(xb)
            yb = torch.from_numpy(y_tr_i[idx])

            optimizer.zero_grad()
            logits = net(seq_b, dur_b)
            loss = criterion(logits, yb)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
            optimizer.step()
        scheduler.step()

        # Validation evaluation
        net.eval()
        with torch.no_grad():
            va_logits = net(X_va_seq, X_va_dur)
            va_loss = float(nn.functional.cross_entropy(va_logits, y_va_t).item())
            va_pred_idx = va_logits.argmax(dim=1).numpy()
        va_pred = [classes[i] for i in va_pred_idx]
        ev = evaluate_predictions(y_va, va_pred, labels=classes)
        score = (ev["macro_f1"], -va_loss)
        if score > best_score:
            best_score = score
            best_state = {k: v.detach().cpu().clone() for k, v in net.state_dict().items()}
            best_epoch = epoch
            no_improve = 0
        else:
            no_improve += 1
            if no_improve >= patience:
                break

    if best_state is not None:
        net.load_state_dict(best_state)
    net.eval()

    # Final train & val metrics
    X_tr_seq, X_tr_dur = _to_tensors(X_tr)
    with torch.no_grad():
        tr_pred = [classes[i] for i in net(X_tr_seq, X_tr_dur).argmax(dim=1).numpy()]
        va_probs_torch = torch.softmax(net(X_va_seq, X_va_dur), dim=1).numpy()
        va_pred = [classes[i] for i in va_probs_torch.argmax(axis=1)]

    ev_tr = evaluate_predictions(y_tr, tr_pred, labels=classes)
    ev_va = evaluate_predictions(y_va, va_pred, labels=classes)
    warnings = check_dataset_balance(y_arr)

    if verbose:
        for w in warnings:
            print(f"[dataset warning] {w}")
        print(f"Best GRU epoch={best_epoch}/{epochs}  train_acc={ev_tr['accuracy']:.4f}  val_acc={ev_va['accuracy']:.4f}")
        print(format_evaluation_report(ev_va))

    metrics = {
        "architecture": "GRU-1L",
        "hidden_size": int(hidden_size),
        "head_hidden": head_hidden,
        "frames": int(frames),
        "best_epoch": int(best_epoch),
        "train_accuracy": ev_tr["accuracy"],
        "train_macro_f1": ev_tr["macro_f1"],
        "val_accuracy": ev_va["accuracy"],
        "val_macro_f1": ev_va["macro_f1"],
        "background_fpr": ev_va["background_fpr"],
        "samples": int(len(y_tr) + len(y_va)),
        "train_samples": int(len(y_tr)),
        "val_samples": int(len(y_va)),
        "split": split_kind,
        "per_class": ev_va["per_class"],
        "top_confusions": ev_va["top_confusions"],
    }
    exported = export_gru(net, language, classes, frames=frames, metrics=metrics)

    # Verify numerical parity between PyTorch and pure-NumPy exported JSON
    va_probs_np = gru_forward(exported, X_va)
    max_diff = float(np.max(np.abs(va_probs_torch - va_probs_np)))
    agree = float(np.mean(va_probs_torch.argmax(axis=1) == va_probs_np.argmax(axis=1)))
    exported["metrics"]["export_agreement"] = round(agree, 4)
    exported["metrics"]["export_max_prob_diff"] = round(max_diff, 6)
    if verbose:
        print(f"PyTorch <-> NumPy JSON export agreement={agree:.4f}, max_prob_diff={max_diff:.6f}")

    return exported, exported["metrics"]
