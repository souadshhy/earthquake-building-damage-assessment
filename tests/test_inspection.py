import numpy as np
from backend.inspection import candidates


def test_group_context_and_small_noise():
    score = np.zeros((40, 50), dtype=float)
    score[1:3, 1:3] = 1
    score[10:20, 20:40] = .8
    (region, bounds), = candidates(score)
    assert bounds == (20, 10, 40, 20)
    assert region["crop_box"] == [16, 8, 44, 22]
    assert region["object_kind"] == "building_group"


def test_blank_and_border_regions():
    score = np.zeros((16, 16), dtype=float)
    assert not list(candidates(score))
    score[:8, :8] = .9
    (region, bounds), = candidates(score)
    assert bounds == (0, 0, 8, 8)
    assert region["crop_box"] == [-2, -2, 10, 10]
