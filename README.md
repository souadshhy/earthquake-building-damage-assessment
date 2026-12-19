# Earthquake building-damage assessment

Research prototype for inspecting before/after optical imagery and displaying predicted building or building-group damage on a local map.

The live app detects candidate building groups from the pre-event image, compares paired crops with the trained ResNet-18 and overlays predictions on the source imagery. Reviewers record reasons and export decisions separately from model output. The four-class classifier scored 0.201 macro F1 on known xBD test crops. Automatic detection adds another source of error. The detector may overlap with xBD test data. Treat all tiers as unvalidated visual suggestions. A low score cannot establish safety.

## Windows launch

Use a full Git clone with Python 3.12 and Node 22. Create the environment once.

    python -m venv .venv
    .venv/Scripts/python.exe -m pip install -e .

Run Inspect.cmd and open http://127.0.0.1:8091 after startup. The launcher verifies both checkpoints, builds the frontend and serves it with the API under /api. The first run needs internet for dependencies and the pinned Microsoft detector. The paired classifier is restored from Git commit e7b4459, so a source ZIP or shallow checkout is insufficient. Historical commits still contain that checkpoint.

Select a locally prepared Haiti pair or upload two aligned RGB GeoTIFFs with matching CRS and grid. Imagery is excluded from Git. Set QUAKE_HAITI_ONLY=0 to also load the full prepared xBD registry. Click Run Assessment, inspect the map and switch between before and after. Export reviews before leaving the job. Review notes are local to this browser and job. The model CSV and GeoJSON contain all predictions, separate from review notes.

## Development servers

See [setup](docs/SETUP.md). Use Python 3.12 and Node 22. Run the API and frontend in separate terminals, bound to localhost. Backend health and generated API documentation are at `/health` and `/docs`.

## Source layout

- `backend/`: FastAPI validation, jobs and results.
- `frontend/`: React/TypeScript and Leaflet interface.
- `quake/`: data, model, evaluation and geography modules.
- `configs/`: dataset roles and label definitions.
- `scripts/` and `tests/`: preparation, verification and automated tests.
- `contracts/examples/result.fixture.json`: synthetic development fixture, not model output.

## Data and evaluation

Read [dataset sources](datasets/README.md), [external test definitions](docs/EXTERNAL_TESTS.md) and [label definitions](docs/LABEL_CONTRACT.md). Four native damage classes remain separate in evaluation; grouped map categories are presentation only. Model probability is not physical damage percentage or structural-safety certification.

Raw imagery, weights, training outputs, job stores, credentials and private coordination documents stay outside Git. Dataset download and redistribution terms still apply. Microsoft source attribution is retained in `quake/vendor/MICROSOFT_LICENSE`.

The backend has no authentication and is intended for localhost use only. Do not expose it publicly without a separate security/deployment review. See [contributing](CONTRIBUTING.md) for the shared-main workflow.
