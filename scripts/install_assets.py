"""Install checked local inference assets from an authorized Windows package."""
import argparse
import hashlib
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
MODELS = {
    "experiments/paired_resnet18_v1/best.pt": "8993727d632391f5853018ef047f0588f32ead3294e71228effdc3cc5452aaea",
    "weights/microsoft_model_best.pth.tar": "d80e9a49d3001d1f152b82bf38e14bb5dc0b1b1b3f62a4b88c25a2a13e9643b3",
    "runtime/changeos/model.safetensors": "81ae6386ceebe225ab6c072cb987b57312fdcfdb2a7f72ab9b30e5e8f1041cc4",
}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def install(package, demo):
    for relative, expected in MODELS.items():
        source = package / relative
        if digest(source) != expected:
            raise ValueError(f"Unexpected checkpoint: {source}")
    for relative in MODELS:
        target = ROOT / relative
        if target.exists() and digest(target) != MODELS[relative]:
            raise ValueError(f"Existing checkpoint differs: {target}")
    for relative in MODELS:
        target = ROOT / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        if not target.exists():
            shutil.copyfile(package / relative, target)
    if demo:
        for source, target in (
            ("data/haitibrd_prepared_v1", "data/haitibrd_prepared_v1"),
            ("frontend/dist/example", "frontend/public/example"),
        ):
            shutil.copytree(package / source, ROOT / target, dirs_exist_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path, help="Extracted QuakeInspect folder")
    parser.add_argument("--demo", action="store_true", help="Install authorized example imagery")
    args = parser.parse_args()
    install(args.package.resolve(), args.demo)
    print("Installed verified inference assets.")
