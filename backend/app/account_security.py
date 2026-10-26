"""Persistent rate limits, one-use email links and real SMTP delivery.

Never log raw tokens. No plaintext credentials or untrusted IP/email are
persisted in throttle keys. All authentication flows are opt-in.
"""
import hashlib
import hmac
import json
import logging
import os
import secrets
import smtplib
import ssl
from email.message import EmailMessage
from urllib.parse import quote
from urllib.request import Request as UrlRequest, urlopen
from urllib.error import HTTPError, URLError

from fastapi import HTTPException, Request
from sqlalchemy import case, delete, select
from sqlalchemy.orm import Session
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.dialects.postgresql import insert as pg_insert

from .auth_service import normalized_email, token_hash
from .database import Account, AccountActionToken, AuthThrottle, utc_timestamp

logger = logging.getLogger(__name__)

VERIFY_TTL = 24 * 60 * 60
RESET_TTL = 30 * 60
LIMITS = {
    "login": (10, 15 * 60, 40),
    "register": (5, 60 * 60, 20),
    "resend": (3, 60 * 60, 12),
    "recovery": (3, 60 * 60, 12),
    "verify": (15, 15 * 60, 40),
    "reset": (10, 15 * 60, 40),
    "premium_request": (3, 60 * 60, 12),
}


def _secret() -> bytes:
    secret = os.getenv("CARUSEL_AUTH_RATE_SECRET", "")
    if os.getenv("CARUSEL_ENV") == "production" and len(secret) < 32:
        raise HTTPException(status_code=503, detail="Account protection is not configured")
    return (secret or "local-development-not-for-production").encode()


def _fingerprint(scope: str, identity: str) -> str:
    return hmac.new(_secret(), (scope + ":" + identity).encode(), hashlib.sha256).hexdigest()


def _bump(db: Session, key: str, max_attempts: int, ttl: int) -> None:
    now = utc_timestamp()
    table = AuthThrottle.__table__
    dialect = db.get_bind().dialect.name
    if dialect == "postgresql":
        stmt = pg_insert(table)
    elif dialect == "sqlite":
        stmt = sqlite_insert(table)
    else:
        raise HTTPException(status_code=503, detail="Database rate limits unavailable")
    stmt = stmt.values(key_hash=key, attempts=1, expires_at=now + ttl)
    expired = table.c.expires_at <= now
    stmt = stmt.on_conflict_do_update(
        index_elements=[table.c.key_hash],
        set_={
            "attempts": case((expired, 1), else_=table.c.attempts + 1),
            "expires_at": case((expired, now + ttl), else_=table.c.expires_at),
        },
    ).returning(table.c.attempts)
    count = db.execute(stmt).scalar_one()
    db.commit()  # An over-limit attempt is counted even if the route raises.
    if count > max_attempts:
        raise HTTPException(status_code=429, detail="Слишком много попыток. Попробуйте позже",
                            headers={"Retry-After": str(ttl)})


def throttle(db: Session, request: Request, action: str, email: str | None = None) -> None:
    per_email, seconds, per_ip = LIMITS[action]
    # Only trust the actual socket peer, never arbitrary client-supplied XFF.
    ip = request.client.host if request.client else "unknown"
    _bump(db, _fingerprint(action + ":ip", ip), per_ip, seconds)
    if email:
        # Do not retain raw email addresses in the rate limit table.
        _bump(db, _fingerprint(action + ":email", email.casefold()), per_email, seconds)


def smtp_ready() -> bool:
    """Do not expose registration on a misconfigured public host."""
    if not all(os.getenv(key) for key in (
        "CARUSEL_SMTP_HOST", "CARUSEL_SMTP_FROM", "CARUSEL_APP_PUBLIC_URL"
    )):
        return False
    if os.getenv("CARUSEL_ENV") == "production":
        # Verify public email links and that real credentials/TLS exist.
        if not os.getenv("CARUSEL_APP_PUBLIC_URL", "").startswith("https://"):
            return False
        if os.getenv("CARUSEL_SMTP_SECURITY", "ssl").lower() not in ("ssl", "starttls"):
            return False
        if not os.getenv("CARUSEL_SMTP_USER") or not os.getenv("CARUSEL_SMTP_PASSWORD"):
            return False
    return True



def resend_ready() -> bool:
    """HTTPS email on providers that block SMTP egress, e.g. Render Free."""
    token = os.getenv("CARUSEL_RESEND_API_KEY", "")
    sender = os.getenv("CARUSEL_EMAIL_FROM", "").strip()
    url = os.getenv("CARUSEL_APP_PUBLIC_URL", "")
    return (token.startswith("re_") and len(token) >= 12
            and bool(sender) and "@" in sender
            and bool(url)
            and (os.getenv("CARUSEL_ENV") != "production" or url.startswith("https://")))


def email_ready() -> bool:
    provider = os.getenv("CARUSEL_EMAIL_PROVIDER", "smtp").strip().lower()
    if provider == "resend":
        return resend_ready()
    if provider == "smtp":
        return smtp_ready()
    return False


def production_auth_ready() -> bool:
    """Explicit DB/email-provider/host preparation before advertising accounts."""
    if os.getenv("CARUSEL_ENV") != "production":
        return True
    url = os.getenv("CARUSEL_APP_PUBLIC_URL", "").rstrip("/")
    origins = {origin.strip().rstrip("/") for origin in
               os.getenv("CARUSEL_TRUSTED_ORIGINS", "").split(",") if origin.strip()}
    return (
        email_ready()
        and bool(url)
        and url in origins
        and os.getenv("CARUSEL_DATABASE_URL", "").startswith("postgresql+psycopg://")
        and len(os.getenv("CARUSEL_AUTH_RATE_SECRET", "")) >= 32
    )


def public_url() -> str:
    url = os.getenv("CARUSEL_APP_PUBLIC_URL", "").rstrip("/")
    if not url or not (url.startswith("https://") or (
        os.getenv("CARUSEL_ENV") != "production" and url.startswith("http://localhost")
    )):
        raise HTTPException(status_code=503, detail="Email links are not configured")
    return url


def _resend_http_error_category(error: HTTPError) -> str:
    """Classify known Resend errors without logging provider-provided text.

    Resend messages may include email addresses or other untrusted content.
    Read only a bounded response body and return a fixed category string.
    """
    stream = getattr(error, "fp", None)
    if stream is None:
        return "missing_response_body"
    try:
        payload = stream.read(4096)
        data = json.loads(payload)
    except (OSError, ValueError, TypeError, UnicodeDecodeError):
        return "unreadable_response_body"
    if not isinstance(data, dict):
        return "unknown_response_format"
    message = data.get("message", "")
    if not isinstance(message, str):
        return "unknown_response_format"
    normalized = message.casefold()
    if "testing emails" in normalized and ("only" in normalized or "own email" in normalized):
        return "test_sender_restriction"
    if "domain" in normalized and "not verified" in normalized:
        return "sender_domain_not_verified"
    if "api key" in normalized and any(
        word in normalized for word in ("permission", "restricted", "not allowed", "unauthorized")
    ):
        return "api_key_permission"
    if "account" in normalized and any(
        word in normalized for word in ("suspended", "restricted", "under review", "not approved")
    ):
        return "account_restricted"
    if "sender" in normalized and any(
        word in normalized for word in ("not allowed", "not authorized", "restricted")
    ):
        return "sender_restricted"
    if "quota" in normalized or "rate limit" in normalized:
        return "provider_rate_limit"

    # Only allowlisted, fixed names; never log raw provider response fields.
    name = data.get("name")
    known_names = {
        "validation_error", "authorization_error", "restricted_api_key",
        "authentication_error", "rate_limit_exceeded",
    }
    if isinstance(name, str) and name in known_names:
        return "other_" + name
    return "unknown_provider_rejection"


def _send_resend_email(address: str, subject: str, body: str) -> None:
    """Send actual transactional email over HTTPS, with no token/key in logs."""
    payload = json.dumps({
        "from": os.environ["CARUSEL_EMAIL_FROM"],
        "to": [address],
        "subject": subject,
        "text": body,
    }, ensure_ascii=False).encode("utf-8")
    request = UrlRequest(
        "https://api.resend.com/emails",
        data=payload,
        headers={
            "Authorization": "Bearer " + os.environ["CARUSEL_RESEND_API_KEY"],
            "Content-Type": "application/json",
            "Accept": "application/json",
            # Cloudflare can reject urllib's default Python-urllib/* signature (1010).
            "User-Agent": "SwipeLab/1.0 (+https://swipelab.site)",
        },
        method="POST",
    )
    try:
        with urlopen(request, timeout=12) as response:
            if response.status not in (200, 201):
                # Only the numeric status is safe to log, never response bodies.
                logger.warning("Resend delivery failed: unexpected_http_status=%d", response.status)
                raise HTTPException(status_code=503, detail="Письмо пока не удалось отправить")
    except HTTPError as error:
        # No raw response, email, token, URLs or headers are ever logged.
        category = _resend_http_error_category(error)
        logger.warning("Resend delivery failed: http_status=%d provider_reason=%s",
                       error.code, category)
        raise HTTPException(status_code=503, detail="Письмо пока не удалось отправить") from None
    except (URLError, OSError, ValueError, TimeoutError) as error:
        # Reasons may contain credentials or sensitive request details. Log only
        # exception *types*, which distinguish TLS/DNS/timeout/network failures.
        reason = getattr(error, "reason", None)
        logger.warning("Resend delivery failed: transport=%s reason_type=%s",
                       type(error).__name__,
                       type(reason).__name__ if reason is not None else "none")
        raise HTTPException(status_code=503, detail="Письмо пока не удалось отправить") from None


def send_account_email(address: str, purpose: str, token: str) -> None:
    """Real delivery via explicitly configured SMTP or Resend HTTPS API."""
    if not email_ready():
        raise HTTPException(status_code=503, detail="Email delivery is not configured")
    base = public_url()
    if purpose == "verify":
        subject, title, fragment = ("Подтверждение почты SwipeLab",
                                    "Подтвердите почту для SwipeLab", "verify-email")
    elif purpose == "reset":
        subject, title, fragment = ("Сброс пароля SwipeLab",
                                    "Для смены пароля SwipeLab", "reset-password")
    else:
        raise ValueError("Unknown email action")
    link = base + "/#" + fragment + "=" + quote(token, safe="")
    body = title + ":\n\n" + link + "\n\n" + (
        "Если вы не запрашивали письмо, просто проигнорируйте его.\n"
    )
    if os.getenv("CARUSEL_EMAIL_PROVIDER", "smtp").strip().lower() == "resend":
        _send_resend_email(address, subject, body)
        return

    msg = EmailMessage()
    msg["To"] = address
    msg["From"] = os.environ["CARUSEL_SMTP_FROM"]
    msg["Subject"] = subject
    msg.set_content(body)
    host = os.environ["CARUSEL_SMTP_HOST"]
    port = int(os.getenv("CARUSEL_SMTP_PORT", "465"))
    username = os.getenv("CARUSEL_SMTP_USER")
    password = os.getenv("CARUSEL_SMTP_PASSWORD")
    try:
        if os.getenv("CARUSEL_SMTP_SECURITY", "ssl").lower() == "starttls":
            with smtplib.SMTP(host, port, timeout=12) as smtp:
                smtp.starttls(context=ssl.create_default_context())
                if username:
                    smtp.login(username, password or "")
                smtp.send_message(msg)
        elif os.getenv("CARUSEL_SMTP_SECURITY", "ssl").lower() == "none":
            if os.getenv("CARUSEL_ENV") == "production" or host not in ("localhost", "127.0.0.1", "::1"):
                raise HTTPException(status_code=503, detail="Unencrypted SMTP is only allowed on localhost in development")
            with smtplib.SMTP(host, port, timeout=12) as smtp:
                smtp.send_message(msg)
        else:
            with smtplib.SMTP_SSL(host, port, timeout=12,
                                  context=ssl.create_default_context()) as smtp:
                if username:
                    smtp.login(username, password or "")
                smtp.send_message(msg)
    except (OSError, smtplib.SMTPException, ValueError):
        raise HTTPException(status_code=503, detail="Письмо пока не удалось отправить") from None


def issue_token(db: Session, account: Account, purpose: str) -> str:
    if purpose not in ("verify", "reset"):
        raise ValueError("Invalid email token purpose")
    # One active link per purpose/account. An older link stops working.
    db.execute(delete(AccountActionToken).where(
        AccountActionToken.account_id == account.id,
        AccountActionToken.purpose == purpose
    ))
    raw = secrets.token_urlsafe(32)
    db.add(AccountActionToken(
        token_hash=token_hash(raw), account_id=account.id, purpose=purpose,
        expires_at=utc_timestamp() + (VERIFY_TTL if purpose == "verify" else RESET_TTL)
    ))
    db.flush()
    return raw


def valid_token(db: Session, raw: str, purpose: str) -> tuple[Account, AccountActionToken]:
    token = db.get(AccountActionToken, token_hash(raw))
    if token is None or token.purpose != purpose or token.expires_at <= utc_timestamp():
        raise HTTPException(status_code=400, detail="Ссылка недействительна или истекла")
    account = db.get(Account, token.account_id)
    if account is None:
        raise HTTPException(status_code=400, detail="Ссылка недействительна или истекла")
    return account, token
