"""One error shape for every failure, so the front end has a single thing to handle.

{"error": {"code": "validation_error", "message": "...",
           "fields": [{"field": "dimensionsMm.height", "message": "..."}]}}
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.pricing import FieldError, QuoteValidationError
from app.schemas import ErrorBody, ErrorResponse, FieldErrorOut

logger = logging.getLogger(__name__)

VALIDATION_ERROR = "validation_error"


def error_response(
    status_code: int, code: str, message: str, fields: list[FieldError] | None = None
) -> JSONResponse:
    body = ErrorResponse(
        error=ErrorBody(
            code=code,
            message=message,
            fields=[FieldErrorOut(field=f.field, message=f.message) for f in fields or []],
        )
    )
    return JSONResponse(
        status_code=status_code, content=body.model_dump(mode="json", by_alias=True)
    )


def _field_path(loc: tuple[Any, ...]) -> str:
    """("body", "dimensionsMm", "length") -> "dimensionsMm.length"."""
    parts = [str(part) for part in loc if part != "body"]
    return ".".join(parts) or "body"


def _friendly_message(error: dict[str, Any]) -> str:
    """Turn a pydantic error into a sentence a customer can act on."""
    kind = error["type"]
    ctx = error.get("ctx", {})
    match kind:
        case "missing":
            return "This field is required."
        case "greater_than":
            return f"Must be greater than {ctx['gt']}."
        case "greater_than_equal":
            return f"Must be at least {ctx['ge']}."
        case "less_than_equal":
            return f"Must be at most {ctx['le']:,}."
        case "int_type" | "int_parsing" | "int_from_float":
            return "Must be a whole number."
        case "decimal_parsing" | "decimal_type" | "finite_number":
            return "Must be a number."
        case "decimal_max_places":
            return f"Use at most {ctx['decimal_places']} decimal places."
        case "string_too_short" | "string_type":
            return "Please choose a value."
        case "extra_forbidden":
            return "Unknown field."
        case "model_attributes_type" | "dict_type":
            return "Must be an object."
        case "json_invalid":
            return "The request body is not valid JSON."
        case _:
            return str(error.get("msg", "Invalid value."))


def _summary(count: int) -> str:
    return "The request has 1 problem." if count == 1 else f"The request has {count} problems."


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def _request_validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields = [
            FieldError(_field_path(tuple(e["loc"])), _friendly_message(e)) for e in exc.errors()
        ]
        return error_response(
            status.HTTP_422_UNPROCESSABLE_CONTENT, VALIDATION_ERROR, _summary(len(fields)), fields
        )

    @app.exception_handler(QuoteValidationError)
    async def _quote_validation(_: Request, exc: QuoteValidationError) -> JSONResponse:
        return error_response(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            VALIDATION_ERROR,
            _summary(len(exc.errors)),
            list(exc.errors),
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = "not_found" if exc.status_code == 404 else "http_error"
        return error_response(exc.status_code, code, str(exc.detail))

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error", exc_info=exc)
        return error_response(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            "internal_error",
            "Something went wrong on our side. Please try again.",
        )
