"""CPU inference on aligned, imagery-only pairs. Never reads reference labels."""
import hashlib
import math
from pathlib import Path

import numpy as np
import torch
from rasterio.features import shapes
from scipy import ndimage
from shapely.geometry import mapping, shape

from quake.crops import crop_pair
from quake.detector import load_pre_event_detector, predict_building_probability
from quake.models import load_damage
from .inputs import read_rgb

ROOT = Path(__file__).resolve().parents[1]
DAMAGE_SHA = "8993727d632391f5853018ef047f0588f32ead3294e71228effdc3cc5452aaea"


def candidates(scores):
    """Connected components may cover adjacent buildings. Keep them as groups."""
    mask = scores >= 0.5
    labels, _ = ndimage.label(mask)
    area = np.bincount(labels.ravel())
    mask &= area[labels] >= 48
    for geometry, _ in shapes(mask.astype('uint8'), mask=mask):
        polygon = shape(geometry).buffer(0)
        parts = [polygon] if polygon.geom_type == 'Polygon' else polygon.geoms
        for part in parts:
            if part.area < 48:
                continue
            x, y, u, v = map(int, part.bounds)
            dx, dy = (u-x)*.2, (v-y)*.2
            yield {
                'object_kind': 'building_group', 'pixel_geometry': mapping(part),
                'crop_box': [math.floor(x-dx), math.floor(y-dy), math.ceil(u+dx), math.ceil(v+dy)]
            }, (x, y, u, v)


class Inspection:
    def check_ready(self):
        torch.set_num_threads(min(4, torch.get_num_threads()))
        path = ROOT/'experiments/paired_resnet18_v1/best.pt'
        if not path.exists() or hashlib.sha256(path.read_bytes()).hexdigest() != DAMAGE_SHA:
            raise ValueError('Run python scripts/prepare_inspection.py to restore verified weights')
        self.detector = load_pre_event_detector(ROOT/'weights/microsoft_model_best.pth.tar')
        self.classifier, _ = load_damage(path)
        from . import changeos
        self.change = changeos.load()

    @torch.inference_mode()
    def __call__(self, pair):
        before, after = (read_rgb(pair[key]) for key in ('before', 'after'))
        scores = predict_building_probability(self.detector, before)
        regions, batch = [], []

        def classify():
            pre, post = zip(*batch)
            probs = self.classifier(torch.stack(pre), torch.stack(post)).softmax(1)
            for region, values in zip(regions[-len(batch):], probs.tolist()):
                region['native_probabilities'] = values
            batch.clear()

        for region, bounds in candidates(scores):
            if len(regions) >= 2500:
                raise ValueError('More than 2500 groups detected. Submit smaller aligned tiles.')
            region['building_id'] = f'Group-{len(regions)+1:04d}'
            regions.append(region)
            batch.append(crop_pair(before, after, bounds))
            if len(batch) == 12:
                classify()
        if batch:
            classify()
        from . import changeos
        changeos.predict(self.change, before, after, regions)
        return {'model_version': 'ChangeOS-81ae6386+MS-d80e9a49+ResNet-8993727d',
                'image_ids': pair['image_ids'], 'regions': regions}


provider = Inspection()
