"""CSV dataset helpers: data/<language>/landmarks.csv with columns label, handedness, [source], f0..f62."""
from __future__ import annotations

import csv
import os
from typing import Sequence

from .features import FEATURE_COLUMNS

ML_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HEADER = ["label", "handedness", "source"] + FEATURE_COLUMNS


def default_csv_path(language: str) -> str:
    return os.path.join(ML_ROOT, "data", language, "landmarks.csv")


class CsvWriter:
    """Append rows to a landmarks CSV, writing the header if the file is new.

    Backward compatible with older 2-column-prefix CSVs (label, handedness, f0..f62).
    """

    def __init__(self, path: str):
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        new = not os.path.exists(path) or os.path.getsize(path) == 0
        self._has_source = True
        if not new:
            with open(path, "r", encoding="utf-8") as rf:
                first_line = rf.readline().strip()
                cols = [c.strip() for c in first_line.split(",")]
                self._has_source = "source" in cols
        self._f = open(path, "a", newline="", encoding="utf-8")
        self._w = csv.writer(self._f)
        if new:
            self._w.writerow(HEADER)

    def write(self, label: str, handedness: str, features: Sequence[float], source: str = "default") -> None:
        prefix = [label, handedness, source] if self._has_source else [label, handedness]
        self._w.writerow(prefix + [f"{float(v):.6f}" for v in features])

    def close(self) -> None:
        self._f.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def read_csv(path: str):
    import pandas as pd

    df = pd.read_csv(path, dtype={"label": str})
    X = df[FEATURE_COLUMNS].to_numpy(dtype="float32")
    y = df["label"].astype(str).to_numpy()
    return X, y, df
