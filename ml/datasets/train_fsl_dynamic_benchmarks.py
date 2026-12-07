#!/usr/bin/env python
"""Comprehensive scientific benchmark & trainer for FSL dynamic sign models (GRU vs MLP, K=12/16/24).

Evaluates strictly on held-out test splits (never touched during training or model selection):
  1. Transactional FSL (CC BY 4.0, 16 word/phrase classes, 681 sequences):
       - Stratified 70% train / 15% val / 15% test split (unique recordings, zero leakage)
       - GRU (visualingo-gru-v1, H=48 & H=64) vs MLP (visualingo-seq-v1) across K=12, 16, 24
  2. FSL-105 (CC BY 4.0, 14 beginner FSL classes + _none real OOV negatives):
       - Official train.csv split 82% train / 18% val; official test.csv held out strictly for final test
       - GRU vs MLP across K=12, 16, 24
  3. Combined Authentic FSL (FSL-105 beginner + Transactional FSL core + _none):
       - Trained strictly on (FSL-105 train + Transactional FSL train)
       - Validated on (FSL-105 val + Transactional FSL val)
       - Tested separately AND jointly on held-out FSL-105 official test.csv and held-out Transactional FSL test!

Saves full structured metrics JSON and exports the best candidate models to `ml/models/`.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from typing import Any, Dict, List, Sequence, Tuple

import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.neural_network import MLPClassifier

ML_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ML_ROOT)

from visualingo_ml.evaluation import evaluate_predictions, format_evaluation_report
from visualingo_ml.gru_model import gru_forward, train_seq_gru
from visualingo_ml.model_io import export_seq_mlp, forward, install, save_model
from visualingo_ml.seq_training import augment_sequences
from visualingo_ml.sequence import B_PRESENT, FRAME_DIM, SEQ_FRAMES, sequence_v1

# FSL signs legitimately performed either 1-handed or 2-handed (e.g. SALAMAT / MARAMING SALAMAT).
# Adding 1-hand views on the training split ONLY enables live 1-hand webcam signing without
# hurting 2-hand accuracy or leaking into validation/test splits.
ONE_HAND_VARIANT_LABELS = {"thank-you"}


def add_one_hand_train_variants(records: Sequence[Dict[str, Any]]) -> List[Dict[str, Any]]:
    out = list(records)
    for rec in records:
        if str(rec["label"]) not in ONE_HAND_VARIANT_LABELS:
            continue
        fr = np.asarray(rec["frames"], dtype=np.float32)
        if np.mean(fr[:, B_PRESENT] > 0.5) < 0.25:
            continue
        fr1 = fr.copy()
        fr1[:, B_PRESENT:] = 0.0
        out.append(
            {
                **rec,
                "source": f"{rec['source']}#1h",
                "frames": fr1,
            }
        )
    return out

# Core Transactional FSL classes included in the unified VisuaLingo FSL dynamic vocabulary
# (5 overlap with FSL-105 + 5 high-value everyday signs including curriculum 'please')
COMBINED_TRANSACTIONAL_KEEP = {
    "hello",
    "thank-you",
    "yes",
    "no",
    "welcome",
    "please",
    "wait",
    "again",
    "how-much",
    "how-many",
}


def records_to_matrix(records: Sequence[Dict[str, Any]], target_frames: int) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    xs, ys, srcs = [], [], []
    for rec in records:
        vec = sequence_v1(rec["frames"], float(rec["duration_ms"]), target_frames=target_frames)
        if vec is None:
            continue
        xs.append(vec)
        ys.append(str(rec["label"]))
        srcs.append(str(rec["source"]))
    return np.asarray(xs, dtype=np.float32), np.asarray(ys, dtype=str), np.asarray(srcs, dtype=str)


def stratified_70_15_15(
    records: Sequence[Dict[str, Any]], seed: int = 42
) -> Tuple[List[Dict], List[Dict], List[Dict]]:
    recs = list(records)
    labels = np.array([str(r["label"]) for r in recs])
    idx = np.arange(len(recs))
    tr_va, te = train_test_split(idx, test_size=0.15, random_state=seed, stratify=labels)
    tr, va = train_test_split(tr_va, test_size=0.15 / 0.85, random_state=seed + 1, stratify=labels[tr_va])
    return [recs[i] for i in tr], [recs[i] for i in va], [recs[i] for i in te]


def benchmark_mlp(
    X_tr: np.ndarray,
    y_tr: np.ndarray,
    X_va: np.ndarray,
    y_va: np.ndarray,
    X_te: np.ndarray,
    y_te: np.ndarray,
    frames: int,
    hidden: Tuple[int, ...] = (96, 48),
    augment: int = 4,
    seed: int = 42,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    rng = np.random.default_rng(seed)
    X_aug = augment_sequences(X_tr, augment, rng, frames=frames)
    X_fit = np.vstack([X_tr, X_aug]) if len(X_aug) else X_tr
    y_fit = np.concatenate([y_tr] + [y_tr] * augment) if len(X_aug) else y_tr

    clf = MLPClassifier(
        hidden_layer_sizes=hidden,
        activation="relu",
        solver="adam",
        alpha=1e-3,
        max_iter=600,
        early_stopping=True,
        n_iter_no_change=25,
        random_state=seed,
    )
    clf.fit(X_fit, y_fit)
    classes = list(clf.classes_)

    ev_tr = evaluate_predictions(y_tr, clf.predict(X_tr), labels=classes)
    ev_va = evaluate_predictions(y_va, clf.predict(X_va), labels=classes)
    ev_te = evaluate_predictions(y_te, clf.predict(X_te), labels=classes)

    model = export_seq_mlp(clf, "fsl", classes, metrics={})
    model["frames"] = int(frames)
    t0 = time.perf_counter()
    n_bench = min(200, len(X_te))
    for i in range(n_bench):
        forward(model, X_te[i : i + 1])
    ms = (time.perf_counter() - t0) * 1000.0 / max(1, n_bench)

    summary = {
        "arch": f"MLP-{hidden}",
        "frames": frames,
        "classes": len(classes),
        "train_samples": int(len(y_tr)),
        "val_samples": int(len(y_va)),
        "test_samples": int(len(y_te)),
        "train_acc": ev_tr["accuracy"],
        "val_acc": ev_va["accuracy"],
        "val_macro_f1": ev_va["macro_f1"],
        "test_acc": ev_te["accuracy"],
        "test_macro_f1": ev_te["macro_f1"],
        "test_bg_fpr": ev_te["background_fpr"],
        "numpy_ms_per_seq": round(ms, 4),
        "approx_size_kib": round(len(json.dumps(model, separators=(",", ":"))) / 1024.0, 1),
        "test_per_class": ev_te["per_class"],
        "test_top_confusions": ev_te["top_confusions"],
    }
    model["metrics"] = summary
    return model, summary


def benchmark_gru(
    X_tr: np.ndarray,
    y_tr: np.ndarray,
    X_va: np.ndarray,
    y_va: np.ndarray,
    X_te: np.ndarray,
    y_te: np.ndarray,
    frames: int,
    hidden_size: int = 48,
    head_hidden: int | None = None,
    epochs: int = 160,
    seed: int = 42,
) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    model, metrics = train_seq_gru(
        X_tr,
        y_tr,
        language="fsl",
        X_val=X_va,
        y_val=y_va,
        hidden_size=hidden_size,
        head_hidden=head_hidden,
        dropout=0.25,
        epochs=epochs,
        batch_size=32,
        lr=2.5e-3,
        weight_decay=1e-2,
        patience=30,
        seed=seed,
        verbose=False,
    )
    classes = model["labels"]
    probs_te = gru_forward(model, X_te)
    pred_te = [classes[i] for i in probs_te.argmax(axis=1)]
    ev_te = evaluate_predictions(y_te, pred_te, labels=classes)

    t0 = time.perf_counter()
    n_bench = min(200, len(X_te))
    for i in range(n_bench):
        gru_forward(model, X_te[i : i + 1])
    ms = (time.perf_counter() - t0) * 1000.0 / max(1, n_bench)

    summary = {
        "arch": f"GRU-H{hidden_size}" + (f"-FC{head_hidden}" if head_hidden else ""),
        "frames": frames,
        "hidden_size": hidden_size,
        "classes": len(classes),
        "train_samples": int(len(y_tr)),
        "val_samples": int(len(y_va)),
        "test_samples": int(len(y_te)),
        "best_epoch": metrics["best_epoch"],
        "train_acc": metrics["train_accuracy"],
        "val_acc": metrics["val_accuracy"],
        "val_macro_f1": metrics["val_macro_f1"],
        "test_acc": ev_te["accuracy"],
        "test_macro_f1": ev_te["macro_f1"],
        "test_bg_fpr": ev_te["background_fpr"],
        "export_agreement": metrics["export_agreement"],
        "export_max_prob_diff": metrics["export_max_prob_diff"],
        "numpy_ms_per_seq": round(ms, 4),
        "approx_size_kib": round(len(json.dumps(model, separators=(",", ":"))) / 1024.0, 1),
        "test_per_class": ev_te["per_class"],
        "test_top_confusions": ev_te["top_confusions"],
    }
    model["metrics"] = summary
    return model, summary


def run_suite_on_splits(
    name: str,
    tr_recs: List[Dict],
    va_recs: List[Dict],
    te_recs: List[Dict],
    frame_grid: Sequence[int] = (12, 16, 24),
    seed: int = 42,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any], Dict[str, Any]]:
    print(f"\n================ {name} ================")
    print(f"Records: train={len(tr_recs)}, val={len(va_recs)}, test={len(te_recs)}")
    rows: List[Dict[str, Any]] = []
    best_model: Dict[str, Any] | None = None
    best_summary: Dict[str, Any] | None = None
    best_val_f1 = -1.0

    for K in frame_grid:
        X_tr, y_tr, _ = records_to_matrix(tr_recs, K)
        X_va, y_va, _ = records_to_matrix(va_recs, K)
        X_te, y_te, _ = records_to_matrix(te_recs, K)

        # 1. Baseline MLP
        m_mlp, s_mlp = benchmark_mlp(X_tr, y_tr, X_va, y_va, X_te, y_te, frames=K, seed=seed)
        rows.append(s_mlp)
        print(
            f"  [K={K:2d}] {s_mlp['arch']:14s}  train={s_mlp['train_acc']:.4f}  val={s_mlp['val_acc']:.4f} "
            f"(F1={s_mlp['val_macro_f1']:.4f})  TEST={s_mlp['test_acc']:.4f} (F1={s_mlp['test_macro_f1']:.4f})  "
            f"size={s_mlp['approx_size_kib']:.1f}KiB  {s_mlp['numpy_ms_per_seq']:.3f}ms"
        )

        # 2. Compact GRU (H=48) & Medium GRU (H=64)
        for H in (48, 64):
            m_gru, s_gru = benchmark_gru(X_tr, y_tr, X_va, y_va, X_te, y_te, frames=K, hidden_size=H, seed=seed)
            rows.append(s_gru)
            print(
                f"  [K={K:2d}] {s_gru['arch']:14s}  train={s_gru['train_acc']:.4f}  val={s_gru['val_acc']:.4f} "
                f"(F1={s_gru['val_macro_f1']:.4f})  TEST={s_gru['test_acc']:.4f} (F1={s_gru['test_macro_f1']:.4f})  "
                f"size={s_gru['approx_size_kib']:.1f}KiB  {s_gru['numpy_ms_per_seq']:.3f}ms"
            )
            # Select strictly by VALIDATION macro F1 (tie-break: prefer smaller size / GRU)
            if s_gru["val_macro_f1"] > best_val_f1:
                best_val_f1 = s_gru["val_macro_f1"]
                best_model = m_gru
                best_summary = s_gru

        if s_mlp["val_macro_f1"] > best_val_f1 + 0.02:
            best_val_f1 = s_mlp["val_macro_f1"]
            best_model = m_mlp
            best_summary = s_mlp

    assert best_model is not None and best_summary is not None
    print(f"\nSelected best by validation F1: {best_summary['arch']} @ K={best_summary['frames']} -> TEST acc={best_summary['test_acc']:.4f}, macro_f1={best_summary['test_macro_f1']:.4f}")
    return rows, best_model, best_summary


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mode", choices=["transactional", "fsl105", "combined", "all"], default="all")
    ap.add_argument("--data-dir", default=os.path.join(ML_ROOT, "data", "fsl"))
    ap.add_argument("--models-dir", default=os.path.join(ML_ROOT, "models"))
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--install-combined", action="store_true")
    args = ap.parse_args(argv)

    os.makedirs(args.models_dir, exist_ok=True)
    report: Dict[str, Any] = {}

    tx_npz = os.path.join(args.data_dir, "transactional_fsl_words_raw.npz")
    fsl105_npz = os.path.join(args.data_dir, "fsl105_raw_sequences.npz")

    tx_splits = None
    if os.path.exists(tx_npz):
        tx_recs = list(np.load(tx_npz, allow_pickle=True)["records"])
        tx_splits = stratified_70_15_15(tx_recs, seed=args.seed)

    fsl105_splits = None
    if os.path.exists(fsl105_npz):
        d105 = np.load(fsl105_npz, allow_pickle=True)
        tr_all_105 = list(d105["train"])
        te_105 = list(d105["test"])
        # Split official train.csv into 82% train / 18% val stratified; official test.csv stays untouched!
        y105 = np.array([str(r["label"]) for r in tr_all_105])
        i_tr, i_va = train_test_split(np.arange(len(tr_all_105)), test_size=0.18, random_state=args.seed, stratify=y105)
        fsl105_splits = ([tr_all_105[i] for i in i_tr], [tr_all_105[i] for i in i_va], te_105)

    if args.mode in ("transactional", "all") and tx_splits is not None:
        rows, best_m, best_s = run_suite_on_splits("Transactional FSL (16 classes)", *tx_splits, seed=args.seed)
        out = os.path.join(args.models_dir, "fsl-transactional-seq.json")
        save_model(best_m, out)
        report["transactional_fsl"] = {"runs": rows, "best": best_s, "saved": out}

    if args.mode in ("fsl105", "all") and fsl105_splits is not None:
        rows, best_m, best_s = run_suite_on_splits("FSL-105 Beginner Subset (14 classes + _none)", *fsl105_splits, seed=args.seed)
        out = os.path.join(args.models_dir, "fsl-105-seq.json")
        save_model(best_m, out)
        report["fsl105"] = {"runs": rows, "best": best_s, "saved": out}

    if args.mode in ("combined", "all") and tx_splits is not None and fsl105_splits is not None:
        tx_tr = [r for r in tx_splits[0] if r["label"] in COMBINED_TRANSACTIONAL_KEEP]
        tx_va = [r for r in tx_splits[1] if r["label"] in COMBINED_TRANSACTIONAL_KEEP]
        tx_te = [r for r in tx_splits[2] if r["label"] in COMBINED_TRANSACTIONAL_KEEP]

        comb_tr = add_one_hand_train_variants(fsl105_splits[0] + tx_tr)
        comb_va = fsl105_splits[1] + tx_va
        comb_te = fsl105_splits[2] + tx_te

        rows, best_m, best_s = run_suite_on_splits(
            "Combined Authentic FSL (FSL-105 + Transactional Core + _none)",
            comb_tr,
            comb_va,
            comb_te,
            frame_grid=(12, 16, 24),
            seed=args.seed,
        )

        # Also report separate per-source held-out test evaluations for full transparency
        K_best = int(best_m["frames"])
        for tag, subset in (("fsl105_official_test", fsl105_splits[2]), ("transactional_fsl_test", tx_te)):
            Xs, ys, _ = records_to_matrix(subset, K_best)
            probs = gru_forward(best_m, Xs) if best_m["format"] == "visualingo-gru-v1" else forward(best_m, Xs)
            preds = [best_m["labels"][i] for i in probs.argmax(axis=1)]
            ev_sub = evaluate_predictions(ys, preds, labels=best_m["labels"])
            best_s[f"{tag}_accuracy"] = ev_sub["accuracy"]
            best_s[f"{tag}_macro_f1"] = ev_sub["macro_f1"]
            best_s[f"{tag}_bg_fpr"] = ev_sub["background_fpr"]
            best_s[f"{tag}_samples"] = int(len(ys))
            print(f"\n--- Combined model on {tag} (n={len(ys)}) ---")
            print(f"acc={ev_sub['accuracy']:.4f}  macro_f1={ev_sub['macro_f1']:.4f}  bg_fpr={ev_sub['background_fpr']}")

        best_m["metrics"] = best_s
        out = os.path.join(args.models_dir, "fsl-combined-seq.json")
        save_model(best_m, out)
        report["combined_fsl"] = {"runs": rows, "best": best_s, "saved": out}
        if args.install_combined:
            dest = install(out, "fsl", os.path.dirname(ML_ROOT), suffix="-seq")
            print(f"Installed combined FSL dynamic model -> {dest}")

    report_path = os.path.join(args.data_dir, f"fsl_dynamic_benchmarks_{args.mode}.json")
    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
    print(f"\nSaved full benchmark report -> {report_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
