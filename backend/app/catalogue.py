"""The pricing catalogue: fixed input data loaded from ``data/catalogue.json``.

The JSON file is the single place a reviewer needs to look at (or edit) to
change prices. Money and rates are written as strings in the JSON so they are
parsed straight into ``Decimal`` without ever passing through a float.
"""

from __future__ import annotations

import os
from decimal import Decimal
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

DEFAULT_CATALOGUE_PATH = Path(__file__).parent / "data" / "catalogue.json"
CATALOGUE_PATH_ENV = "CATALOGUE_PATH"


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class Material(_Frozen):
    code: str
    name: str
    cost_per_cm3: Decimal = Field(alias="costPerCm3", gt=0)


class Size(_Frozen):
    length: Decimal = Field(gt=0)
    width: Decimal = Field(gt=0)
    height: Decimal = Field(gt=0)


class Machining(_Frozen):
    setup_fee: Decimal = Field(alias="setupFee", ge=0)
    machining_cost_per_part: Decimal = Field(alias="machiningCostPerPart", ge=0)
    max_size_mm: Size = Field(alias="maxSizeMm")


class QuantityDiscount(_Frozen):
    """A tier applies from ``min_quantity`` up to the next tier's minimum."""

    min_quantity: int = Field(alias="minQuantity", ge=1)
    discount_percent: Decimal = Field(alias="discountPercent", ge=0, lt=100)

    @property
    def rate(self) -> Decimal:
        return self.discount_percent / 100


class LeadTime(_Frozen):
    code: str
    name: str
    multiplier: Decimal = Field(gt=0)
    delivery_business_days: int = Field(alias="deliveryBusinessDays", ge=0)


class Catalogue(_Frozen):
    currency: str
    materials: tuple[Material, ...]
    machining: Machining
    quantity_discounts: tuple[QuantityDiscount, ...] = Field(alias="quantityDiscounts")
    lead_times: tuple[LeadTime, ...] = Field(alias="leadTimes")

    @field_validator("quantity_discounts")
    @classmethod
    def _tiers_are_well_formed(
        cls, tiers: tuple[QuantityDiscount, ...]
    ) -> tuple[QuantityDiscount, ...]:
        minimums = [tier.min_quantity for tier in tiers]
        if not minimums or minimums[0] != 1:
            raise ValueError("the first quantity tier must start at 1")
        if minimums != sorted(set(minimums)):
            raise ValueError("quantity tiers must be in strictly increasing order")
        return tiers

    @model_validator(mode="after")
    def _codes_are_unique(self) -> Catalogue:
        for label, codes in (
            ("material", [m.code for m in self.materials]),
            ("lead time", [lt.code for lt in self.lead_times]),
        ):
            if len(codes) != len(set(codes)):
                raise ValueError(f"duplicate {label} code in catalogue")
        if not self.materials or not self.lead_times:
            raise ValueError("catalogue needs at least one material and one lead time")
        return self

    def find_material(self, code: str) -> Material | None:
        return next((m for m in self.materials if m.code == code), None)

    def discount_tier_for(self, quantity: int) -> QuantityDiscount:
        """The highest tier whose minimum the quantity reaches."""
        return [tier for tier in self.quantity_discounts if quantity >= tier.min_quantity][-1]

    def next_discount_tier(self, quantity: int) -> QuantityDiscount | None:
        return next((t for t in self.quantity_discounts if t.min_quantity > quantity), None)


def load_catalogue(path: Path | str = DEFAULT_CATALOGUE_PATH) -> Catalogue:
    return Catalogue.model_validate_json(Path(path).read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def get_catalogue() -> Catalogue:
    """FastAPI dependency. ``CATALOGUE_PATH`` lets you point at another file."""
    return load_catalogue(os.environ.get(CATALOGUE_PATH_ENV, DEFAULT_CATALOGUE_PATH))
