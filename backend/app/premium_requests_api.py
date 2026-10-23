"""Authenticated manual Premium email enquiry, not a payment endpoint.

The server owns the recipient, amount and account identity. A mailto link
opens the visitor's own email client; clicking does not send the message.
"""
import os
from typing import Literal
from urllib.parse import quote, urlencode

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .auth_service import enforce_mutation_security, normalized_email, require_session
from .account_security import throttle
from .database import get_db

router = APIRouter(prefix="/api/v1/premium", tags=["premium"])

_PRICES = {
    "usd": {"monthly": "$10", "yearly": "$96"},
    "rub": {"monthly": "1,000 RUB", "yearly": "9,600 RUB"},
}
_PERIODS = {"monthly": "Monthly (1 month)", "yearly": "Yearly (12 months)"}
_CURRENCIES = {"usd": "USD", "rub": "RUB"}
# Public billing contact: users see this address when composing an email enquiry.
_DEFAULT_PREMIUM_CONTACT_EMAIL = "grigoriychepel1@gmail.com"


class EnquiryPayload(BaseModel):
    period: Literal["monthly", "yearly"]
    currency: Literal["usd", "rub"]


class EnquiryResponse(BaseModel):
    mailto_url: str


def contact_email() -> str:
    candidate = os.getenv("CARUSEL_PREMIUM_CONTACT_EMAIL", _DEFAULT_PREMIUM_CONTACT_EMAIL).strip()
    try:
        return normalized_email(candidate)
    except ValueError:
        raise HTTPException(status_code=503, detail="Контакт для оформления Premium пока не настроен") from None


@router.post("/requests", response_model=EnquiryResponse)
def request_subscription(
    payload: EnquiryPayload, request: Request, db: Session = Depends(get_db)
) -> EnquiryResponse:
    account, session = require_session(request, db)
    enforce_mutation_security(request, session)
    if account.plan == "premium":
        raise HTTPException(status_code=409, detail="Premium уже активен для этого аккаунта")
    recipient = contact_email()
    throttle(db, request, "premium_request", account.email)

    subject = "SwipeLab Premium subscription enquiry"
    body = (
        "Hi! I'm interested in buying SwipeLab Premium. "
        "How can I subscribe and pay?\n\n"
        "My SwipeLab account email: " + account.email + "\n"
        "Plan: " + _PERIODS[payload.period] + "\n"
        "Currency: " + _CURRENCIES[payload.currency] + "\n"
        "Price: " + _PRICES[payload.currency][payload.period] + "\n\n"
        "Please send me payment instructions by email.\n"
    )
    mailto_url = "mailto:" + quote(recipient, safe="@._+-") + "?" + urlencode(
        {"subject": subject, "body": body}, quote_via=quote
    )
    return EnquiryResponse(mailto_url=mailto_url)
