"""Thin wrapper around the MediaPipe Tasks Vision HandLandmarker."""
from __future__ import annotations

import os
import urllib.request
from dataclasses import dataclass
from typing import List, Optional

import numpy as np

ML_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS_DIR = os.path.join(ML_ROOT, "assets")
MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/"
    "hand_landmarker/float16/1/hand_landmarker.task"
)
MODEL_PATH = os.path.join(ASSETS_DIR, "hand_landmarker.task")

# Standard MediaPipe hand skeleton (for drawing previews).
HAND_CONNECTIONS = [
    (0, 1), (1, 2), (2, 3), (3, 4),
    (0, 5), (5, 6), (6, 7), (7, 8),
    (5, 9), (9, 10), (10, 11), (11, 12),
    (9, 13), (13, 14), (14, 15), (15, 16),
    (13, 17), (0, 17), (17, 18), (18, 19), (19, 20),
]


def ensure_model(path: str = MODEL_PATH) -> str:
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        print(f"Downloading hand landmarker model -> {path}")
        tmp = path + ".part"
        urllib.request.urlretrieve(MODEL_URL, tmp)
        os.replace(tmp, path)
    return path


@dataclass
class HandResult:
    landmarks: np.ndarray  # (21, 3) normalized image coords, unmirrored frame
    handedness: str  # 'Left' | 'Right' as reported by MediaPipe
    score: float


class HandLandmarker:
    """Detect hands in RGB numpy images (H, W, 3, uint8).

    mode: 'image' (independent images) or 'video' (webcam stream, needs timestamps).
    """

    def __init__(
        self,
        mode: str = "image",
        num_hands: int = 1,
        min_detection_confidence: float = 0.5,
        model_path: Optional[str] = None,
    ):
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions
        from mediapipe.tasks.python import vision

        self._mp = mp
        running_mode = (
            vision.RunningMode.VIDEO if mode == "video" else vision.RunningMode.IMAGE
        )
        options = vision.HandLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=model_path or ensure_model()),
            running_mode=running_mode,
            num_hands=num_hands,
            min_hand_detection_confidence=min_detection_confidence,
        )
        self._mode = mode
        self._landmarker = vision.HandLandmarker.create_from_options(options)

    def detect(self, rgb: np.ndarray, timestamp_ms: Optional[int] = None) -> List[HandResult]:
        image = self._mp.Image(
            image_format=self._mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)
        )
        if self._mode == "video":
            if timestamp_ms is None:
                raise ValueError("timestamp_ms required in video mode")
            res = self._landmarker.detect_for_video(image, int(timestamp_ms))
        else:
            res = self._landmarker.detect(image)
        out: List[HandResult] = []
        for lms, handed in zip(res.hand_landmarks, res.handedness):
            arr = np.array([[p.x, p.y, p.z] for p in lms], dtype=np.float64)
            cat = handed[0]
            out.append(HandResult(arr, cat.category_name, float(cat.score)))
        return out

    def close(self) -> None:
        self._landmarker.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
