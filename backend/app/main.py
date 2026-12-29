"""Application factory. Run with: uvicorn app.main:app --reload"""

from __future__ import annotations

from fastapi import FastAPI

from app.api import router
from app.errors import register_error_handlers


def create_app() -> FastAPI:
    app = FastAPI(
        title="Instant Quote API",
        version="0.1.0",
        description="Prices CNC-machined parts from a fixed catalogue.",
    )
    app.include_router(router)
    register_error_handlers(app)
    return app


app = create_app()
