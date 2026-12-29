"""Pure pricing logic: no FastAPI, no I/O, so it is easy to unit test.

Money rules (see README, "Money"):
* every amount is a ``Decimal``; floats are never used for money;
* each line of the breakdown is rounded to whole cents, half-up, at the point
  it is shown to the customer;
* totals are the sum of the rounded lines, so a breakdown always adds up to
  the total the customer sees.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from app.catalogue import Catalogue, LeadTime, Material

CENT = Decimal("0.01")
MM3_PER_CM3 = Decimal(1000)

# Show the price-break nudge when the customer is within this share of the
# next tier's minimum quantity (e.g. 8 or 9 parts for the 10+ tier).
PRICE_BREAK_NUDGE_WINDOW = Decimal("0.25")


def to_cents(amount: Decimal) -> Decimal:
    return amount.quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class Dimensions:
    length: Decimal
    width: Decimal
    height: Decimal

    @property
    def volume_cm3(self) -> Decimal:
        """Bounding-box volume. Exact: mm³ / 1000 never needs rounding."""
        return self.length * self.width * self.height / MM3_PER_CM3


@dataclass(frozen=True)
class PartSpec:
    material: str
    dimensions: Dimensions
    quantity: int


@dataclass(frozen=True)
class FieldError:
    field: str  # dotted path in the request body, e.g. "dimensionsMm.height"
    message: str


class QuoteValidationError(Exception):
    """The request is well-formed but breaks a catalogue rule."""

    def __init__(self, errors: list[FieldError]):
        super().__init__("; ".join(e.message for e in errors))
        self.errors = tuple(errors)


@dataclass(frozen=True)
class LineItem:
    code: str
    label: str
    amount: Decimal


@dataclass(frozen=True)
class LeadTimeQuote:
    lead_time: LeadTime
    line_items: tuple[LineItem, ...]
    total: Decimal
    unit_price: Decimal
    delivery_date: date


@dataclass(frozen=True)
class PriceBreak:
    quantity: int
    per_part_cost: Decimal  # per-part cost after the quantity discount
    discount_percent: Decimal
    savings_percent: Decimal  # saving per part versus the current quantity


@dataclass(frozen=True)
class Quote:
    material: Material
    dimensions: Dimensions
    quantity: int
    volume_cm3: Decimal
    material_cost_per_part: Decimal
    machining_cost_per_part: Decimal
    per_part_cost: Decimal
    discount_percent: Decimal
    options: tuple[LeadTimeQuote, ...]
    price_break: PriceBreak | None


def validate_against_catalogue(spec: PartSpec, catalogue: Catalogue) -> Material:
    """Check the rules that depend on the catalogue, reporting every problem at once."""
    errors: list[FieldError] = []

    material = catalogue.find_material(spec.material)
    if material is None:
        codes = ", ".join(m.code for m in catalogue.materials)
        errors.append(
            FieldError("material", f"Unknown material '{spec.material}'. Choose one of: {codes}.")
        )

    max_size = catalogue.machining.max_size_mm
    envelope = f"{max_size.length:g} × {max_size.width:g} × {max_size.height:g} mm"
    for axis in ("length", "width", "height"):
        value: Decimal = getattr(spec.dimensions, axis)
        limit: Decimal = getattr(max_size, axis)
        if value > limit:
            errors.append(
                FieldError(
                    f"dimensionsMm.{axis}",
                    f"{axis.capitalize()} can be at most {limit:g} mm "
                    f"(the largest part we machine is {envelope}).",
                )
            )

    if errors:
        raise QuoteValidationError(errors)
    assert material is not None
    return material


def add_business_days(start: date, days: int) -> date:
    """Count forward ``days`` weekdays from ``start`` (Saturdays and Sundays skipped)."""
    current = start
    remaining = days
    while remaining > 0:
        current += timedelta(days=1)
        if current.weekday() < 5:
            remaining -= 1
    return current


def price_part(spec: PartSpec, catalogue: Catalogue, order_date: date) -> Quote:
    material = validate_against_catalogue(spec, catalogue)
    machining = catalogue.machining
    quantity = spec.quantity

    volume = spec.dimensions.volume_cm3
    material_cost = to_cents(volume * material.cost_per_cm3)
    per_part_cost = material_cost + machining.machining_cost_per_part
    parts_total = per_part_cost * quantity

    tier = catalogue.discount_tier_for(quantity)
    discount = -to_cents(parts_total * tier.rate)

    base_items = [LineItem("parts", f"Parts ({quantity} × {per_part_cost})", parts_total)]
    if discount:
        base_items.append(
            LineItem(
                "quantity_discount", f"Quantity discount ({tier.discount_percent:g}%)", discount
            )
        )
    base_items.append(LineItem("setup_fee", "Setup fee", machining.setup_fee))
    subtotal = sum((item.amount for item in base_items), Decimal(0))

    options = tuple(
        _price_lead_time(lead_time, base_items, subtotal, quantity, order_date)
        for lead_time in catalogue.lead_times
    )

    return Quote(
        material=material,
        dimensions=spec.dimensions,
        quantity=quantity,
        volume_cm3=volume,
        material_cost_per_part=material_cost,
        machining_cost_per_part=machining.machining_cost_per_part,
        per_part_cost=per_part_cost,
        discount_percent=tier.discount_percent,
        options=options,
        price_break=_price_break(catalogue, quantity, per_part_cost, tier.rate),
    )


def _price_lead_time(
    lead_time: LeadTime,
    base_items: list[LineItem],
    subtotal: Decimal,
    quantity: int,
    order_date: date,
) -> LeadTimeQuote:
    # The multiplier applies to the whole order, setup fee included (this is
    # what the worked example's "Total: Standard ×1.0" line implies).
    items = list(base_items)
    adjustment = to_cents(subtotal * (lead_time.multiplier - 1))
    if adjustment:
        items.append(
            LineItem(
                "lead_time",
                f"{lead_time.name} lead time (×{lead_time.multiplier:g})",
                adjustment,
            )
        )
    total = subtotal + adjustment
    return LeadTimeQuote(
        lead_time=lead_time,
        line_items=tuple(items),
        total=total,
        unit_price=to_cents(total / quantity),
        delivery_date=add_business_days(order_date, lead_time.delivery_business_days),
    )


def _price_break(
    catalogue: Catalogue, quantity: int, per_part_cost: Decimal, current_rate: Decimal
) -> PriceBreak | None:
    next_tier = catalogue.next_discount_tier(quantity)
    if next_tier is None:
        return None
    extra_needed = next_tier.min_quantity - quantity
    if extra_needed > next_tier.min_quantity * PRICE_BREAK_NUDGE_WINDOW:
        return None

    current = to_cents(per_part_cost * (1 - current_rate))
    discounted = to_cents(per_part_cost * (1 - next_tier.rate))
    if current <= discounted:
        return None
    savings = ((current - discounted) / current * 100).quantize(Decimal(1), ROUND_HALF_UP)
    return PriceBreak(
        quantity=next_tier.min_quantity,
        per_part_cost=discounted,
        discount_percent=next_tier.discount_percent,
        savings_percent=savings,
    )
