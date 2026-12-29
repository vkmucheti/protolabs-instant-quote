"""HTTP contract tests: status codes, JSON shape and the error format."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient


def field_errors(response) -> dict[str, str]:
    body = response.json()
    assert body["error"]["code"] == "validation_error"
    return {f["field"]: f["message"] for f in body["error"]["fields"]}


# ------------------------------------------------------------ catalogue


def test_catalogue_lists_materials_and_lead_times(client: TestClient) -> None:
    response = client.get("/api/catalogue")

    assert response.status_code == 200
    body = response.json()
    assert body["currency"] == "USD"
    assert body["materials"][0] == {
        "code": "aluminium-6061",
        "name": "Aluminium 6061",
        "costPerCm3": "0.12",
    }
    assert [lt["code"] for lt in body["leadTimes"]] == ["economy", "standard", "expedited"]
    assert body["maxSizeMm"] == {"length": "400", "width": "400", "height": "150"}


# ------------------------------------------------------------ quotes


def test_quote_for_the_worked_example(client: TestClient, worked_example: dict) -> None:
    response = client.post("/api/quotes", json=worked_example)

    assert response.status_code == 200
    body = response.json()
    standard = next(o for o in body["options"] if o["leadTime"]["code"] == "standard")
    assert standard["total"] == "338.00"
    assert standard["unitPrice"] == "13.52"
    assert standard["deliveryDate"] == "2027-01-11"
    assert [(i["code"], i["amount"]) for i in standard["lineItems"]] == [
        ("parts", "320.00"),
        ("quantity_discount", "-32.00"),
        ("setup_fee", "50.00"),
    ]
    assert body["perPartCost"] == "12.80"
    assert body["priceBreak"] is None


def test_money_is_serialised_as_strings(client: TestClient, worked_example: dict) -> None:
    option = client.post("/api/quotes", json=worked_example).json()["options"][0]
    assert isinstance(option["total"], str)
    assert all(isinstance(item["amount"], str) for item in option["lineItems"])


def test_quote_includes_price_break_when_close_to_next_tier(
    client: TestClient, worked_example: dict
) -> None:
    response = client.post("/api/quotes", json={**worked_example, "quantity": 8})
    assert response.json()["priceBreak"] == {
        "quantity": 10,
        "perPartCost": "11.52",
        "discountPercent": "10",
        "savingsPercent": "10",
    }


def test_decimal_dimensions_are_accepted(client: TestClient, worked_example: dict) -> None:
    payload = {**worked_example, "dimensionsMm": {"length": 50.5, "width": "40.25", "height": 20}}
    response = client.post("/api/quotes", json=payload)
    assert response.status_code == 200
    assert response.json()["volumeCm3"] == "40.6525"


# ------------------------------------------------------------ validation errors


@pytest.mark.parametrize(
    ("patch", "field", "message"),
    [
        ({"quantity": 0}, "quantity", "Must be at least 1."),
        ({"quantity": -3}, "quantity", "Must be at least 1."),
        ({"quantity": 2.5}, "quantity", "Must be a whole number."),
        ({"quantity": "25"}, "quantity", "Must be a whole number."),
        ({"quantity": 1_000_000}, "quantity", "Must be at most 100,000."),
        ({"material": ""}, "material", "Please choose a value."),
        (
            {"dimensionsMm": {"length": 0, "width": 40, "height": 20}},
            "dimensionsMm.length",
            "Must be greater than 0.",
        ),
        (
            {"dimensionsMm": {"length": 50, "width": -1, "height": 20}},
            "dimensionsMm.width",
            "Must be greater than 0.",
        ),
        (
            {"dimensionsMm": {"length": 50, "width": 40, "height": "abc"}},
            "dimensionsMm.height",
            "Must be a number.",
        ),
        (
            {"dimensionsMm": {"length": 50.123, "width": 40, "height": 20}},
            "dimensionsMm.length",
            "Use at most 2 decimal places.",
        ),
    ],
)
def test_invalid_fields_get_a_message_against_the_field(
    client: TestClient, worked_example: dict, patch: dict, field: str, message: str
) -> None:
    response = client.post("/api/quotes", json={**worked_example, **patch})

    assert response.status_code == 422
    assert field_errors(response) == {field: message}


def test_missing_fields_are_reported(client: TestClient) -> None:
    response = client.post("/api/quotes", json={"dimensionsMm": {"length": 1}})

    assert response.status_code == 422
    assert field_errors(response) == {
        "material": "This field is required.",
        "quantity": "This field is required.",
        "dimensionsMm.width": "This field is required.",
        "dimensionsMm.height": "This field is required.",
    }


def test_unknown_material(client: TestClient, worked_example: dict) -> None:
    response = client.post("/api/quotes", json={**worked_example, "material": "titanium"})

    assert response.status_code == 422
    assert field_errors(response)["material"].startswith("Unknown material 'titanium'")


def test_part_too_large(client: TestClient, worked_example: dict) -> None:
    payload = {**worked_example, "dimensionsMm": {"length": 50, "width": 40, "height": 151}}
    response = client.post("/api/quotes", json=payload)

    assert response.status_code == 422
    assert field_errors(response) == {
        "dimensionsMm.height": "Height can be at most 150 mm "
        "(the largest part we machine is 400 × 400 × 150 mm)."
    }


def test_unknown_fields_are_rejected(client: TestClient, worked_example: dict) -> None:
    response = client.post("/api/quotes", json={**worked_example, "colour": "red"})
    assert field_errors(response) == {"colour": "Unknown field."}


def test_malformed_json(client: TestClient) -> None:
    response = client.post(
        "/api/quotes", content="{not json", headers={"content-type": "application/json"}
    )
    assert response.status_code == 422
    assert response.json()["error"]["message"] == "The request has 1 problem."


def test_error_summary_counts_problems(client: TestClient) -> None:
    response = client.post(
        "/api/quotes",
        json={
            "material": "x",
            "quantity": 1,
            "dimensionsMm": {"length": 999, "width": 999, "height": 1},
        },
    )
    assert response.json()["error"]["message"] == "The request has 3 problems."


def test_unknown_route_uses_the_same_error_shape(client: TestClient) -> None:
    response = client.get("/api/nope")
    assert response.status_code == 404
    assert response.json() == {"error": {"code": "not_found", "message": "Not Found", "fields": []}}
