"""Serve the built UI and the API together on localhost."""
import os
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from .app import ROOT, create_app

os.environ.setdefault("QUAKE_INFERENCE", "backend.inspection:provider")
os.environ.setdefault("QUAKE_HAITI_ONLY", "1")
api = create_app()
app = FastAPI(lifespan=lambda _: api.router.lifespan_context(api),docs_url=None,redoc_url=None,openapi_url=None)
app.mount("/api", api)
app.mount("/", StaticFiles(directory=ROOT/"frontend/dist",html=True))
