"""Request and response models: the API contract.

The wire format is camelCase JSON. Money and other exact decimals are sent as
strings (e.g. ``"338.00"``) so no client ever has to parse them as floats.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app import pricing
from app.catalogue import Catalogue

MAX_QUANTITY = 100_000

Millimetres = Annotated[Decimal, Field(gt=0, decimal_places=2, examples=[50])]


class ApiModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class RequestModel(ApiModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


# ---------------------------------------------------------------- requests


class DimensionsIn(RequestModel):
    length: Millimetres
    width: Millimetres
    height: Millimetres


class QuoteRequest(RequestModel):
    material: str = Field(min_length=1, examples=["aluminium-6061"])
    quantity: int = Field(ge=1, le=MAX_QUANTITY, strict=True, examples=[25])
    dimensions_mm: DimensionsIn

    def to_part_spec(self) -> pricing.PartSpec:
        d = self.dimensions_mm
        return pricing.PartSpec(
            material=self.material,
            dimensions=pricing.Dimensions(length=d.length, width=d.width, height=d.height),
            quantity=self.quantity,
        )


# ---------------------------------------------------------------- responses


class MaterialOut(ApiModel):
    code: str
    name: str
    cost_per_cm3: Decimal


class SizeOut(ApiModel):
    length: Decimal
    width: Decimal
    height: Decimal


class QuantityDiscountOut(ApiModel):
    min_quantity: int
    discount_percent: Decimal


class LeadTimeOut(ApiModel):
    code: str
    name: str
    multiplier: Decimal
    delivery_business_days: int


class CatalogueResponse(ApiModel):
    currency: str
    materials: list[MaterialOut]
    lead_times: list[LeadTimeOut]
    quantity_discounts: list[QuantityDiscountOut]
    setup_fee: Decimal
    machining_cost_per_part: Decimal
    max_size_mm: SizeOut

    @classmethod
    def from_catalogue(cls, catalogue: Catalogue) -> CatalogueResponse:
        machining = catalogue.machining
        return cls(
            currency=catalogue.currency,
            materials=[
                MaterialOut.model_validate(m, from_attributes=True) for m in catalogue.materials
            ],
            lead_times=[
                LeadTimeOut.model_validate(lt, from_attributes=True) for lt in catalogue.lead_times
            ],
            quantity_discounts=[
                QuantityDiscountOut.model_validate(q, from_attributes=True)
                for q in catalogue.quantity_discounts
            ],
            setup_fee=machining.setup_fee,
            machining_cost_per_part=machining.machining_cost_per_part,
            max_size_mm=SizeOut.model_validate(machining.max_size_mm, from_attributes=True),
        )


class LineItemOut(ApiModel):
    code: str
    label: str
    amount: Decimal


class LeadTimeQuoteOut(ApiModel):
    lead_time: LeadTimeOut
    line_items: list[LineItemOut]
    total: Decimal
    unit_price: Decimal
    delivery_date: date


class PriceBreakOut(ApiModel):
    quantity: int
    per_part_cost: Decimal
    discount_percent: Decimal
    savings_percent: Decimal


class QuoteResponse(ApiModel):
    currency: str
    material: MaterialOut
    dimensions_mm: SizeOut
    quantity: int
    volume_cm3: Decimal
    material_cost_per_part: Decimal
    machining_cost_per_part: Decimal
    per_part_cost: Decimal
    discount_percent: Decimal
    options: list[LeadTimeQuoteOut]
    price_break: PriceBreakOut | None

    @classmethod
    def from_quote(cls, quote: pricing.Quote, currency: str) -> QuoteResponse:
        return cls(
            currency=currency,
            material=MaterialOut.model_validate(quote.material, from_attributes=True),
            dimensions_mm=SizeOut.model_validate(quote.dimensions, from_attributes=True),
            quantity=quote.quantity,
            volume_cm3=quote.volume_cm3,
            material_cost_per_part=quote.material_cost_per_part,
            machining_cost_per_part=quote.machining_cost_per_part,
            per_part_cost=quote.per_part_cost,
            discount_percent=quote.discount_percent,
            options=[
                LeadTimeQuoteOut(
                    lead_time=LeadTimeOut.model_validate(o.lead_time, from_attributes=True),
                    line_items=[
                        LineItemOut.model_validate(i, from_attributes=True) for i in o.line_items
                    ],
                    total=o.total,
                    unit_price=o.unit_price,
                    delivery_date=o.delivery_date,
                )
                for o in quote.options
            ],
            price_break=(
                PriceBreakOut.model_validate(quote.price_break, from_attributes=True)
                if quote.price_break
                else None
            ),
        )


# ---------------------------------------------------------------- errors


class FieldErrorOut(ApiModel):
    field: str = Field(description="Dotted path into the request body, e.g. dimensionsMm.height")
    message: str


class ErrorBody(ApiModel):
    code: str = Field(examples=["validation_error"])
    message: str
    fields: list[FieldErrorOut] = Field(default_factory=list)


class ErrorResponse(ApiModel):
    error: ErrorBody
