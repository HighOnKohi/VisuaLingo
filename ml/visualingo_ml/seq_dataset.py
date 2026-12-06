"""Sequence dataset CSV: data/<language>/sequences.csv with columns label, source, s0..s804."""
from __future__ import annotations

import csv
import os
from typing import Sequence

from .sequence import SEQ_DIM

ML_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEQ_COLUMNS = [f"s{i}" for i in range(SEQ_DIM)]
SEQ_HEADER = ["label", "source"] + SEQ_COLUMNS


def default_seq_csv_path(language: str) -> str:
    return os.path.join(ML_ROOT, "data", language, "sequences.csv")


class SeqCsvWriter:
    def __init__(self, path: str):
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        new = not os.path.exists(path) or os.path.getsize(path) == 0
        self._f = open(path, "a", newline="", encoding="utf-8")
        self._w = csv.writer(self._f)
        if new:
            self._w.writerow(SEQ_HEADER)

    def write(self, label: str, source: str, seq: Sequence[float]) -> None:
        if len(seq) != SEQ_DIM:
            raise ValueError(f"expected {SEQ_DIM} values, got {len(seq)}")
        self._w.writerow([label, source] + [f"{float(v):.6f}" for v in seq])

    def close(self) -> None:
        self._f.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def read_seq_csv(path: str):
    import pandas as pd

    df = pd.read_csv(path, dtype={"label": str, "source": str})
    X = df[SEQ_COLUMNS].to_numpy(dtype="float64")
    y = df["label"].astype(str).to_numpy()
    return X, y, df
