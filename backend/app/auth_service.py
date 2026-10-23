"""Password hashing and session helpers. No third-party identity provider required."""
import base64
import hashlib
import hmac
import re
import secrets
import os

from fastapi import HTTPException, Request
from sqlalchemy import delete
from sqlalchemy.orm import Session

from .database import Account, LoginSession, utc_timestamp

SESSION_COOKIE = "swipelab_session"
CSRF_COOKIE = "swipelab_csrf"
SESSION_TTL = 14 * 24 * 60 * 60
EMAIL_RE = re.compile(r"^[^\s@]{1,64}@[^\s@]{1,240}\.[^\s@]{2,}$")

def normalized_email(value: str) -> str:
    email = value.strip().casefold()
    if len(email) > 320 or not EMAIL_RE.fullmatch(email):
        raise ValueError("Введите корректный email")
    return email

def password_hash(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return "scrypt$" + base64.urlsafe_b64encode(salt).decode("ascii") + "$" + (
        base64.urlsafe_b64encode(derived).decode("ascii"))

def password_valid(password: str, expected: str) -> bool:
    try:
        scheme, salt, digest = expected.split("$")
        if scheme != "scrypt":
            return False
        raw_salt = base64.urlsafe_b64decode(salt)
        raw_digest = base64.urlsafe_b64decode(digest)
        actual = hashlib.scrypt(password.encode("utf-8"), salt=raw_salt,
                                n=16384, r=8, p=1, dklen=32)
        return hmac.compare_digest(actual, raw_digest)
    except (ValueError, TypeError, OverflowError):
        return False

def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()

def new_session(db: Session, account: Account) -> tuple[str, str]:
    session_token = secrets.token_urlsafe(32)
    csrf_token = secrets.token_urlsafe(32)
    db.execute(delete(LoginSession).where(LoginSession.expires_at <= utc_timestamp()))
    db.add(LoginSession(
        token_hash=token_hash(session_token),
        account_id=account.id,
        csrf_hash=token_hash(csrf_token),
        expires_at=utc_timestamp() + SESSION_TTL,
    ))
    db.commit()
    return session_token, csrf_token

def require_session(request: Request, db: Session) -> tuple[Account, LoginSession]:
    raw = request.cookies.get(SESSION_COOKIE, "")
    if len(raw) < 32 or len(raw) > 256:
        raise HTTPException(status_code=401, detail="Требуется вход в аккаунт")
    active = db.get(LoginSession, token_hash(raw))
    if active is None or active.expires_at <= utc_timestamp():
        raise HTTPException(status_code=401, detail="Сессия истекла")
    account = db.get(Account, active.account_id)
    if account is None or account.email_verified_at is None:
        raise HTTPException(status_code=401, detail="Требуется вход в аккаунт")
    return account, active

def enforce_mutation_security(request: Request, session: LoginSession | None = None) -> None:
    """Origin/Sec-Fetch-Site checks plus an additional synchronizer CSRF header for sessions."""
    origin = request.headers.get("origin")
    expected = request.headers.get("host", "")
    allowed = {x.strip().rstrip("/") for x in (
        os.getenv("CARUSEL_TRUSTED_ORIGINS", "").split(",")
    ) if x.strip()}
    if expected:
        allowed.add(str(request.url.scheme) + "://" + expected)
    if origin and origin.rstrip("/") not in allowed:
        raise HTTPException(status_code=403, detail="Запрос отклонён")
    if request.headers.get("sec-fetch-site", "").lower() == "cross-site":
        raise HTTPException(status_code=403, detail="Запрос отклонён")
    if session is not None:
        header = request.headers.get("x-csrf-token", "")
        cookie = request.cookies.get(CSRF_COOKIE, "")
        if not header or not cookie or not hmac.compare_digest(header, cookie):
            raise HTTPException(status_code=403, detail="Защита запроса: обновите страницу")
        if not hmac.compare_digest(token_hash(header), session.csrf_hash):
            raise HTTPException(status_code=403, detail="Защита запроса: обновите страницу")
