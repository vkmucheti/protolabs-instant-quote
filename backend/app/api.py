"""HTTP routes. Thin on purpose: parse, call the pricing module, shape the reply."""

from __future__ import annotations

from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends

from app.catalogue import Catalogue, get_catalogue
from app.pricing import price_part
from app.schemas import CatalogueResponse, ErrorResponse, QuoteRequest, QuoteResponse

router = APIRouter(prefix="/api")

CatalogueDep = Annotated[Catalogue, Depends(get_catalogue)]


def get_today() -> date:
    """The order date used for delivery estimates. Overridden in tests."""
    return datetime.now(UTC).date()


@router.get("/health", tags=["meta"])
def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/catalogue", response_model=CatalogueResponse, tags=["quotes"])
def read_catalogue(catalogue: CatalogueDep) -> CatalogueResponse:
    """Materials, lead times and limits the order form needs."""
    return CatalogueResponse.from_catalogue(catalogue)


@router.post(
    "/quotes",
    response_model=QuoteResponse,
    tags=["quotes"],
    responses={422: {"model": ErrorResponse, "description": "Invalid part configuration"}},
)
def create_quote(
    request: QuoteRequest,
    catalogue: CatalogueDep,
    today: Annotated[date, Depends(get_today)],
) -> QuoteResponse:
    """Price a part for every lead time option, with a line-by-line breakdown.

    Nothing is stored: "create" here means "calculate".
    """
    quote = price_part(request.to_part_spec(), catalogue, order_date=today)
    return QuoteResponse.from_quote(quote, currency=catalogue.currency)
