"""Authenticated manual Premium enquiries, not a payment/activation endpoint.

Server owns the price list, recipient and customer identity. No client-supplied
email or amount is trusted. This endpoint opens a draft in the user's email
client; a Telegram alert means they CLICKED, not that the email was delivered.
"""
import json
import os
import re
from typing import Literal
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request as UrlRequest, urlopen

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .auth_service import enforce_mutation_security, normalized_email, require_session
from .account_security import throttle
from .database import get_db

router = APIRouter(prefix="/api/v1/premium", tags=["premium"])

_PRICES = {
    "usd": {"monthly": (10, "$10"), "yearly": (96, "$96")},
    "rub": {"monthly": (1000, "1 000 ₽"), "yearly": (9600, "9 600 ₽")},
}
_PERIODS = {"monthly": "1 месяц", "yearly": "12 месяцев"}
_CURRENCIES = {"usd": "USD", "rub": "RUB"}


class EnquiryPayload(BaseModel):
    period: Literal["monthly", "yearly"]
    currency: Literal["usd", "rub"]


class EnquiryResponse(BaseModel):
    mailto_url: str
    telegram_notified: bool


def contact_email() -> str:
    candidate = os.getenv("CARUSEL_PREMIUM_CONTACT_EMAIL", "").strip()
    try:
        return normalized_email(candidate)
    except ValueError:
        raise HTTPException(status_code=503, detail="Контакт для оформления Premium пока не настроен") from None


def notify_owner_telegram(text: str) -> bool:
    token = os.getenv("CARUSEL_PREMIUM_TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.getenv("CARUSEL_PREMIUM_TELEGRAM_CHAT_ID", "").strip()
    if not token or not chat_id:
        return False
    if not re.fullmatch(r"\d{5,12}:[A-Za-z0-9_-]{20,}", token):
        return False
    if not re.fullmatch(r"-?\d{1,20}", chat_id):
        return False
    payload = json.dumps({"chat_id": chat_id, "text": text,
                          "disable_web_page_preview": True}, ensure_ascii=False).encode()
    request = UrlRequest(
        "https://api.telegram.org/bot" + token + "/sendMessage",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(request, timeout=7) as response:
            if response.status != 200:
                return False
            data = json.loads(response.read(4096))
            return data.get("ok") is True
    except (HTTPError, URLError, OSError, ValueError, TimeoutError):
        # No leaked Telegram token or personally identifying provider errors.
        return False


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

    amount, label = _PRICES[payload.currency][payload.period]
    subject = "SwipeLab Premium — запрос на оформление"
    body = (
        "Здравствуйте! Хочу оформить подписку SwipeLab Premium.\n\n"
        "Email моего аккаунта SwipeLab: " + account.email + "\n"
        "Тариф: " + _PERIODS[payload.period] + "\n"
        "Валюта: " + _CURRENCIES[payload.currency] + "\n"
        "Стоимость: " + label + "\n\n"
        "Пожалуйста, пришлите инструкцию по оплате на почту моего аккаунта.\n"
    )
    mailto_url = "mailto:" + quote(recipient, safe="@._+-") + "?" + urlencode(
        {"subject": subject, "body": body}, quote_via=quote
    )
    notification = (
        "🔔 Запрос на SwipeLab Premium\n"
        "Аккаунт: " + account.email + "\n"
        "Период: " + _PERIODS[payload.period] + "\n"
        "Валюта: " + _CURRENCIES[payload.currency] + "\n"
        "Стоимость: " + label + "\n"
        "Пользователь открыл подготовку письма; факт отправки НЕ подтверждён.\n"
        "Оплата и Premium автоматически не активируются."
    )
    return EnquiryResponse(
        mailto_url=mailto_url,
        telegram_notified=notify_owner_telegram(notification),
    )
