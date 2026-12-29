from __future__ import annotations

import json

import pytest
from pydantic import ValidationError

from app.catalogue import DEFAULT_CATALOGUE_PATH, Catalogue


def raw_catalogue() -> dict:
    return json.loads(DEFAULT_CATALOGUE_PATH.read_text(encoding="utf-8"))


def test_shipped_catalogue_matches_the_assignment(catalogue: Catalogue) -> None:
    assert {m.code: str(m.cost_per_cm3) for m in catalogue.materials} == {
        "aluminium-6061": "0.12",
        "stainless-304": "0.30",
        "brass-c360": "0.25",
        "pom": "0.06",
    }
    assert str(catalogue.machining.setup_fee) == "50.00"
    assert str(catalogue.machining.machining_cost_per_part) == "8.00"
    assert [t.min_quantity for t in catalogue.quantity_discounts] == [1, 10, 100]


def test_quantity_tiers_must_start_at_one() -> None:
    data = raw_catalogue()
    data["quantityDiscounts"][0]["minQuantity"] = 2
    with pytest.raises(ValidationError, match="must start at 1"):
        Catalogue.model_validate(data)


def test_quantity_tiers_must_increase() -> None:
    data = raw_catalogue()
    data["quantityDiscounts"].reverse()
    with pytest.raises(ValidationError):
        Catalogue.model_validate(data)


def test_material_codes_must_be_unique() -> None:
    data = raw_catalogue()
    data["materials"].append(dict(data["materials"][0]))
    with pytest.raises(ValidationError, match="duplicate material code"):
        Catalogue.model_validate(data)
