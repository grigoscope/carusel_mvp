"""Opt-in persistence layer. No database is opened while accounts are disabled."""
import os
from datetime import datetime, timezone
from typing import Iterator

from fastapi import HTTPException, status
from sqlalchemy import ForeignKey, JSON, String, BigInteger, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker, Session

class Base(DeclarativeBase):
    pass

def utc_timestamp() -> int:
    return int(datetime.now(timezone.utc).timestamp())

class Account(Base):
    __tablename__ = "accounts"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(String(256), nullable=False)
    plan: Mapped[str] = mapped_column(String(16), nullable=False, default="free")
    email_verified_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    created_at: Mapped[int] = mapped_column(BigInteger, nullable=False, default=utc_timestamp)

class LoginSession(Base):
    __tablename__ = "login_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    csrf_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[int] = mapped_column(BigInteger, nullable=False)
    account: Mapped[Account] = relationship()

class StoredProject(Base):
    __tablename__ = "stored_projects"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    topic: Mapped[str] = mapped_column(String(180), nullable=False, default="")
    draft: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[int] = mapped_column(BigInteger, nullable=False, default=utc_timestamp)
    updated_at: Mapped[int] = mapped_column(BigInteger, nullable=False, default=utc_timestamp)

class AccountActionToken(Base):
    __tablename__ = "account_action_tokens"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    account_id: Mapped[str] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"),
                                           nullable=False, index=True)
    purpose: Mapped[str] = mapped_column(String(32), nullable=False)
    expires_at: Mapped[int] = mapped_column(BigInteger, nullable=False)


class AuthThrottle(Base):
    __tablename__ = "auth_throttles"
    key_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    attempts: Mapped[int] = mapped_column(nullable=False)
    expires_at: Mapped[int] = mapped_column(BigInteger, nullable=False)


_engine = None

def accounts_enabled() -> bool:
    requested = os.getenv("CARUSEL_ACCOUNTS_ENABLED", "").strip().lower() in {"true", "1", "yes"}
    # Defence in depth: production requires an additional explicit rollout flag.
    if os.getenv("CARUSEL_ENV") == "production":
        return requested and os.getenv("CARUSEL_ACCOUNTS_PUBLIC_READY", "") == "1"
    return requested

def database_url() -> str:
    if not accounts_enabled():
        raise RuntimeError("Accounts feature has not been enabled")
    url = os.getenv("CARUSEL_DATABASE_URL", "")
    if not url:
        raise RuntimeError("CARUSEL_DATABASE_URL is required when accounts are enabled")
    if os.getenv("CARUSEL_ENV") == "production" and not url.startswith("postgresql+psycopg://"):
        raise RuntimeError("Production accounts require a PostgreSQL psycopg database")
    return url

def make_engine(url: str):
    kwargs = {"pool_pre_ping": True}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
    return create_engine(url, **kwargs)

def configured_engine():
    global _engine
    if _engine is None:
        _engine = make_engine(database_url())
    return _engine

def get_db() -> Iterator[Session]:
    if not accounts_enabled():
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                            detail="Accounts are not available yet")
    if os.getenv("CARUSEL_ENV") == "production":
        # Never expose even the raw auth routes if public configuration is partial.
        # Lazy import avoids a circular dependency in account_security/auth_service.
        from .account_security import production_auth_ready
        if not production_auth_ready():
            raise HTTPException(status_code=503,
                                detail="Accounts have not been fully configured")
    try:
        factory = sessionmaker(bind=configured_engine(), expire_on_commit=False)
    except RuntimeError:
        raise HTTPException(status_code=503, detail="Accounts are not configured") from None
    with factory() as db:
        yield db
