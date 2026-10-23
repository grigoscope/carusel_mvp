"""Persistent rate limits, one-use email links and real SMTP delivery.

Never log raw tokens. No plaintext credentials or untrusted IP/email are
persisted in throttle keys. All authentication flows are opt-in.
"""
import hashlib
import hmac
import os
import secrets
import smtplib
import ssl
from email.message import EmailMessage
from urllib.parse import quote

from fastapi import HTTPException, Request
from sqlalchemy import case, delete, select
from sqlalchemy.orm import Session
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.dialects.postgresql import insert as pg_insert

from .auth_service import normalized_email, token_hash
from .database import Account, AccountActionToken, AuthThrottle, utc_timestamp

VERIFY_TTL = 24 * 60 * 60
RESET_TTL = 30 * 60
LIMITS = {
    "login": (10, 15 * 60, 40),
    "register": (5, 60 * 60, 20),
    "resend": (3, 60 * 60, 12),
    "recovery": (3, 60 * 60, 12),
    "verify": (15, 15 * 60, 40),
    "reset": (10, 15 * 60, 40),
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


def production_auth_ready() -> bool:
    """Explicit DB/SMTP/host preparation, evaluated before advertising accounts."""
    if os.getenv("CARUSEL_ENV") != "production":
        return True
    url = os.getenv("CARUSEL_APP_PUBLIC_URL", "").rstrip("/")
    origins = {origin.strip().rstrip("/") for origin in
               os.getenv("CARUSEL_TRUSTED_ORIGINS", "").split(",") if origin.strip()}
    return (
        smtp_ready()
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


def send_account_email(address: str, purpose: str, token: str) -> None:
    """SMTP is mandatory; never fake a successful send."""
    if not smtp_ready():
        raise HTTPException(status_code=503, detail="Email delivery is not configured")
    base = public_url()
    if purpose == "verify":
        subject, title, fragment = ("Подтверждение почты SwipeLab",
                                    "Подтвердите почту для SwipeLab", "verify-email")
    else:
        subject, title, fragment = ("Сброс пароля SwipeLab",
                                    "Для смены пароля SwipeLab", "reset-password")
    link = base + "/#" + fragment + "=" + quote(token, safe="")
    msg = EmailMessage()
    msg["To"] = address
    msg["From"] = os.environ["CARUSEL_SMTP_FROM"]
    msg["Subject"] = subject
    msg.set_content(title + ":\n\n" + link + "\n\n"
                    + "Если вы не запрашивали письмо, просто проигнорируйте его.\n")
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
