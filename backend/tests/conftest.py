from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.api import get_today
from app.catalogue import Catalogue, load_catalogue
from app.main import create_app

# A Monday, so business-day arithmetic in assertions is easy to follow.
ORDER_DATE = date(2027, 1, 4)


@pytest.fixture(scope="session")
def catalogue() -> Catalogue:
    return load_catalogue()


@pytest.fixture
def client() -> TestClient:
    app = create_app()
    app.dependency_overrides[get_today] = lambda: ORDER_DATE
    return TestClient(app)


@pytest.fixture
def worked_example() -> dict:
    """The request from the assignment's worked example."""
    return {
        "material": "aluminium-6061",
        "quantity": 25,
        "dimensionsMm": {"length": 50, "width": 40, "height": 20},
    }
