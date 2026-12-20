"""Initialize inference once, on the serial job worker's first request."""
from pathlib import Path

class DeferredInspection:
    def __init__(self):
        self.engine = None

    def check_ready(self):
        root = Path(__file__).resolve().parents[1]
        for relative in ("runtime/changeos/model.safetensors", "weights/microsoft_model_best.pth.tar",
                         "experiments/paired_resnet18_v1/best.pt"):
            if not (root / relative).is_file():
                raise FileNotFoundError(relative)

    def __call__(self, pair):
        if self.engine is None:
            from .inspection import Inspection
            engine = Inspection()
            engine.check_ready()
            self.engine = engine
        return self.engine(pair)

provider = DeferredInspection()
