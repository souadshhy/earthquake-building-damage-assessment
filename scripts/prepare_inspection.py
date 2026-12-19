"""Recover the pinned experiment from project history and verify both weights."""
import hashlib
import subprocess
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REV = "e7b4459fc4400a57249fd5e25028d3817a0ebab5"
SOURCE = "https://raw.githubusercontent.com/microsoft/building-damage-assessment-cnn-siamese/f6209b4a01a6b2f247278d4a7c003ff32b34e840/models/model_best.pth.tar"


def ensure(name, digest, retrieve):
    path = ROOT / name
    data = path.read_bytes() if path.exists() else retrieve()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Checksum mismatch for {name}. Check the file before replacing it.")
    if not path.exists():
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_bytes(data)


if __name__ == "__main__":
    model = "experiments/paired_resnet18_v1/best.pt"
    ensure(model, "8993727d632391f5853018ef047f0588f32ead3294e71228effdc3cc5452aaea",
           lambda: subprocess.check_output(["git","show",REV+":"+model], cwd=ROOT))
    ensure("weights/microsoft_model_best.pth.tar",
           "d80e9a49d3001d1f152b82bf38e14bb5dc0b1b1b3f62a4b88c25a2a13e9643b3",
           lambda: urllib.request.urlopen(SOURCE,timeout=120).read())
    print("Both model checksums verified.")
