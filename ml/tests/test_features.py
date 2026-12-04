import numpy as np
import pytest

from visualingo_ml.features import NUM_FEATURES, landmarks_v1


def random_hand(seed=0):
    rng = np.random.default_rng(seed)
    pts = rng.uniform(0.3, 0.7, size=(21, 3))
    pts[:, 2] = rng.normal(0, 0.05, size=21)
    return pts


def test_shape_and_wrist_origin():
    f = landmarks_v1(random_hand(), "Right")
    assert f.shape == (NUM_FEATURES,)
    assert np.allclose(f[:3], 0)
    norms = np.linalg.norm(f.reshape(21, 3), axis=1)
    assert np.isclose(norms.max(), 1.0, atol=1e-6)


def test_translation_invariance():
    pts = random_hand(1)
    shifted = pts + np.array([0.13, -0.07, 0.02])
    assert np.allclose(landmarks_v1(pts, "Right"), landmarks_v1(shifted, "Right"), atol=1e-6)


def test_scale_invariance():
    pts = random_hand(2)
    wrist = pts[0]
    scaled = wrist + (pts - wrist) * 2.7
    assert np.allclose(landmarks_v1(pts, "Right"), landmarks_v1(scaled, "Right"), atol=1e-6)


def test_left_hand_mirroring():
    right = random_hand(3)
    # A left hand seen in the image is the mirror image of a right hand: x -> 1 - x.
    left = right.copy()
    left[:, 0] = 1.0 - left[:, 0]
    assert np.allclose(landmarks_v1(right, "Right"), landmarks_v1(left, "Left"), atol=1e-6)
    # And without the handedness flag they differ.
    assert not np.allclose(landmarks_v1(right, "Right"), landmarks_v1(left, "Right"), atol=1e-3)


def test_known_values():
    pts = np.zeros((21, 3))
    pts[1] = [0.5, 0.0, 0.0]
    pts[2] = [0.0, 0.25, 0.0]
    pts += [0.4, 0.4, 0.0]
    f = landmarks_v1(pts, "Right").reshape(21, 3)
    assert np.allclose(f[1], [1.0, 0.0, 0.0])
    assert np.allclose(f[2], [0.0, 0.5, 0.0])
    fl = landmarks_v1(pts, "Left").reshape(21, 3)
    assert np.allclose(fl[1], [-1.0, 0.0, 0.0])


def test_degenerate_all_same_point():
    pts = np.full((21, 3), 0.5)
    assert np.allclose(landmarks_v1(pts, "Right"), 0)


def test_accepts_objects_and_flat():
    class P:
        def __init__(self, x, y, z):
            self.x, self.y, self.z = x, y, z

    pts = random_hand(4)
    objs = [P(*p) for p in pts]
    ref = landmarks_v1(pts, "Right")
    assert np.allclose(landmarks_v1(objs, "Right"), ref)
    assert np.allclose(landmarks_v1(pts.reshape(-1).tolist(), "Right"), ref)
    with pytest.raises(ValueError):
        landmarks_v1(pts[:20], "Right")
