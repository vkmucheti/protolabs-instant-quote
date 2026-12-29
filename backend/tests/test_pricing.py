"""Unit tests for the pricing rules, independent of HTTP."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest

from app.catalogue import Catalogue
from app.pricing import (
    Dimensions,
    PartSpec,
    QuoteValidationError,
    add_business_days,
    price_part,
    to_cents,
)

ORDER_DATE = date(2027, 1, 4)  # Monday


def spec(material: str = "aluminium-6061", dims=(50, 40, 20), quantity: int = 25) -> PartSpec:
    length, width, height = (Decimal(str(d)) for d in dims)
    return PartSpec(material, Dimensions(length, width, height), quantity)


def option(quote, code: str):
    return next(o for o in quote.options if o.lead_time.code == code)


def amounts(lead_time_quote) -> dict[str, Decimal]:
    return {item.code: item.amount for item in lead_time_quote.line_items}


# ------------------------------------------------------------ worked example


def test_reproduces_the_worked_example_exactly(catalogue: Catalogue) -> None:
    quote = price_part(spec(), catalogue, ORDER_DATE)
    standard = option(quote, "standard")

    assert quote.volume_cm3 == Decimal("40")
    assert quote.per_part_cost == Decimal("12.80")
    assert amounts(standard) == {
        "parts": Decimal("320.00"),
        "quantity_discount": Decimal("-32.00"),
        "setup_fee": Decimal("50.00"),
    }
    assert standard.total == Decimal("338.00")
    assert standard.unit_price == Decimal("13.52")


@pytest.mark.parametrize(
    ("lead_time", "total", "unit_price", "adjustment"),
    [
        ("economy", "304.20", "12.17", "-33.80"),
        ("standard", "338.00", "13.52", None),
        ("expedited", "507.00", "20.28", "169.00"),
    ],
)
def test_lead_time_multiplier_applies_to_the_whole_order(
    catalogue: Catalogue, lead_time: str, total: str, unit_price: str, adjustment: str | None
) -> None:
    result = option(price_part(spec(), catalogue, ORDER_DATE), lead_time)

    assert result.total == Decimal(total)
    assert result.unit_price == Decimal(unit_price)
    assert amounts(result).get("lead_time") == (Decimal(adjustment) if adjustment else None)


def test_returns_one_option_per_lead_time_in_catalogue_order(catalogue: Catalogue) -> None:
    quote = price_part(spec(), catalogue, ORDER_DATE)
    assert [o.lead_time.code for o in quote.options] == ["economy", "standard", "expedited"]


# ------------------------------------------------------------ discounts


@pytest.mark.parametrize(
    ("quantity", "discount_percent"),
    [(1, 0), (9, 0), (10, 10), (99, 10), (100, 20), (5000, 20)],
)
def test_quantity_discount_tiers(
    catalogue: Catalogue, quantity: int, discount_percent: int
) -> None:
    quote = price_part(spec(quantity=quantity), catalogue, ORDER_DATE)
    standard = option(quote, "standard")
    parts = Decimal("12.80") * quantity

    assert quote.discount_percent == discount_percent
    expected_discount = -to_cents(parts * discount_percent / 100)
    assert amounts(standard).get("quantity_discount", Decimal(0)) == expected_discount


def test_no_discount_line_when_there_is_no_discount(catalogue: Catalogue) -> None:
    standard = option(price_part(spec(quantity=1), catalogue, ORDER_DATE), "standard")
    assert [item.code for item in standard.line_items] == ["parts", "setup_fee"]
    assert standard.total == Decimal("62.80")


# ------------------------------------------------------------ money & rounding


@pytest.mark.parametrize("material", ["aluminium-6061", "stainless-304", "brass-c360", "pom"])
@pytest.mark.parametrize(
    ("dims", "quantity"),
    [((50, 40, 20), 25), ((1, 1, 1), 1), ((12.34, 56.78, 9.1), 7), ((400, 400, 150), 333)],
)
def test_breakdown_always_adds_up_to_the_total(
    catalogue: Catalogue, material: str, dims, quantity: int
) -> None:
    for result in price_part(spec(material, dims, quantity), catalogue, ORDER_DATE).options:
        assert sum(item.amount for item in result.line_items) == result.total
        assert result.total == to_cents(result.total)
        assert result.unit_price == to_cents(result.total / quantity)


def test_volume_is_exact_for_fractional_millimetres(catalogue: Catalogue) -> None:
    quote = price_part(spec(dims=(10.5, 10, 10)), catalogue, ORDER_DATE)
    assert quote.volume_cm3 == Decimal("1.05")


def test_material_cost_rounds_half_up_to_the_cent(catalogue: Catalogue) -> None:
    # Brass, 1 × 1 × 20 mm = 0.02 cm³ × 0.25 = 0.005 -> 0.01 (bankers' rounding would give 0.00)
    quote = price_part(spec("brass-c360", (1, 1, 20), 1), catalogue, ORDER_DATE)
    assert quote.material_cost_per_part == Decimal("0.01")
    assert quote.per_part_cost == Decimal("8.01")


def test_unit_price_is_rounded_to_the_cent(catalogue: Catalogue) -> None:
    standard = option(
        price_part(spec(dims=(10, 10, 10), quantity=3), catalogue, ORDER_DATE), "standard"
    )
    # 3 × 8.12 + 50.00 = 74.36; 74.36 / 3 = 24.7866… -> 24.79
    assert standard.total == Decimal("74.36")
    assert standard.unit_price == Decimal("24.79")


# ------------------------------------------------------------ validation


def test_unknown_material_is_rejected(catalogue: Catalogue) -> None:
    with pytest.raises(QuoteValidationError) as exc:
        price_part(spec(material="titanium"), catalogue, ORDER_DATE)
    assert [e.field for e in exc.value.errors] == ["material"]


@pytest.mark.parametrize(
    ("dims", "field"),
    [
        ((400.01, 10, 10), "dimensionsMm.length"),
        ((10, 401, 10), "dimensionsMm.width"),
        ((10, 10, 150.5), "dimensionsMm.height"),
    ],
)
def test_part_larger_than_the_machine_is_rejected(catalogue: Catalogue, dims, field: str) -> None:
    with pytest.raises(QuoteValidationError) as exc:
        price_part(spec(dims=dims), catalogue, ORDER_DATE)
    assert [e.field for e in exc.value.errors] == [field]


def test_part_exactly_at_the_maximum_size_is_accepted(catalogue: Catalogue) -> None:
    quote = price_part(spec(dims=(400, 400, 150)), catalogue, ORDER_DATE)
    assert quote.volume_cm3 == Decimal("24000")


def test_every_problem_is_reported_at_once(catalogue: Catalogue) -> None:
    with pytest.raises(QuoteValidationError) as exc:
        price_part(spec(material="nope", dims=(500, 500, 500)), catalogue, ORDER_DATE)
    assert [e.field for e in exc.value.errors] == [
        "material",
        "dimensionsMm.length",
        "dimensionsMm.width",
        "dimensionsMm.height",
    ]


# ------------------------------------------------------------ delivery dates


@pytest.mark.parametrize(
    ("start", "days", "expected"),
    [
        (date(2027, 1, 4), 0, date(2027, 1, 4)),  # Mon, same day
        (date(2027, 1, 4), 2, date(2027, 1, 6)),  # Mon -> Wed
        (date(2027, 1, 4), 5, date(2027, 1, 11)),  # Mon -> next Mon
        (date(2027, 1, 8), 1, date(2027, 1, 11)),  # Fri -> Mon
        (date(2027, 1, 9), 1, date(2027, 1, 11)),  # Sat -> Mon
        (date(2027, 1, 4), 10, date(2027, 1, 18)),  # two working weeks
    ],
)
def test_add_business_days_skips_weekends(start: date, days: int, expected: date) -> None:
    assert add_business_days(start, days) == expected


def test_each_option_has_its_delivery_date(catalogue: Catalogue) -> None:
    quote = price_part(spec(), catalogue, ORDER_DATE)
    assert {o.lead_time.code: o.delivery_date for o in quote.options} == {
        "economy": date(2027, 1, 18),
        "standard": date(2027, 1, 11),
        "expedited": date(2027, 1, 6),
    }


# ------------------------------------------------------------ price-break nudge


@pytest.mark.parametrize(
    ("quantity", "next_quantity", "per_part", "savings"),
    [
        (8, 10, "11.52", 10),  # the assignment's own example
        (9, 10, "11.52", 10),
        (75, 100, "10.24", 11),  # 11.52 -> 10.24 is an 11% saving per part
        (99, 100, "10.24", 11),
    ],
)
def test_price_break_is_offered_near_the_next_tier(
    catalogue: Catalogue, quantity: int, next_quantity: int, per_part: str, savings: int
) -> None:
    price_break = price_part(spec(quantity=quantity), catalogue, ORDER_DATE).price_break
    assert price_break is not None
    assert price_break.quantity == next_quantity
    assert price_break.per_part_cost == Decimal(per_part)
    assert price_break.savings_percent == savings


@pytest.mark.parametrize("quantity", [1, 7, 25, 74, 100, 250])
def test_no_price_break_when_far_from_or_past_the_last_tier(
    catalogue: Catalogue, quantity: int
) -> None:
    assert price_part(spec(quantity=quantity), catalogue, ORDER_DATE).price_break is None
