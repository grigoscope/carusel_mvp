"""Opt-in account endpoints; the existing anonymous generator stays unchanged."""
import uuid
import hashlib
import json
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select, func, delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .accounts_schema import (Credentials, AccountView, ProjectDetail, ProjectPayload, ProjectView,
                              EmailRequest, TokenPayload, ResetPasswordPayload, MessageView)
from .auth_service import (
    CSRF_COOKIE, SESSION_COOKIE, SESSION_TTL, enforce_mutation_security,
    new_session, normalized_email, password_hash, password_valid,
    require_session,
)
from .database import Account, LoginSession, StoredProject, get_db, utc_timestamp
from . import account_security as security

router = APIRouter(prefix="/api/v1", tags=["accounts"])

def _account_view(account: Account) -> AccountView:
    return AccountView(id=account.id, email=account.email, plan=account.plan)

def _project_view(project: StoredProject) -> ProjectView:
    return ProjectView(id=project.id, topic=project.topic,
                       created_at=project.created_at, updated_at=project.updated_at)

def _project_revision(draft: dict) -> str:
    """Stable content hash for optimistic concurrency without a schema migration."""
    encoded = json.dumps(draft, sort_keys=True, separators=(",", ":"),
                         ensure_ascii=False, allow_nan=False).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _project_detail(project: StoredProject) -> ProjectDetail:
    return ProjectDetail(**_project_view(project).model_dump(), draft=project.draft,
                         revision=_project_revision(project.draft))

def _set_session_cookies(response: Response, raw: str, csrf: str) -> None:
    import os
    secure = os.getenv("CARUSEL_ENV") == "production"
    response.set_cookie(SESSION_COOKIE, raw, max_age=SESSION_TTL, path="/api/v1",
                        httponly=True, secure=secure, samesite="lax")
    response.set_cookie(CSRF_COOKIE, csrf, max_age=SESSION_TTL, path="/",
                        httponly=False, secure=secure, samesite="lax")

@router.post("/auth/register", response_model=MessageView, status_code=202)
def register(data: Credentials, request: Request, db: Session = Depends(get_db)):
    enforce_mutation_security(request)
    try:
        email = normalized_email(data.email)
    except ValueError:
        raise HTTPException(status_code=422, detail="Проверьте email") from None
    security.throttle(db, request, "register", email)
    if not security.email_ready():
        raise HTTPException(status_code=503, detail="Email delivery is not configured")
    account = db.scalar(select(Account).where(Account.email == email))
    # Do not reveal whether the address already belongs to another account.
    if account is not None:
        return MessageView(message="Если адрес доступен, проверьте почту")
    account = Account(id=str(uuid.uuid4()), email=email,
                      password_hash=password_hash(data.password), email_verified_at=None)
    try:
        db.add(account)
        db.flush()
        token = security.issue_token(db, account, "verify")
        security.send_account_email(email, "verify", token)
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except IntegrityError:
        db.rollback()
        return MessageView(message="Если адрес доступен, проверьте почту")
    return MessageView(message="Если адрес доступен, проверьте почту")


@router.post("/auth/resend-verification", response_model=MessageView, status_code=202)
def resend_verification(data: EmailRequest, request: Request, db: Session = Depends(get_db)):
    enforce_mutation_security(request)
    try:
        email = normalized_email(data.email)
    except ValueError:
        raise HTTPException(status_code=422, detail="Проверьте email") from None
    security.throttle(db, request, "resend", email)
    if not security.email_ready():
        raise HTTPException(status_code=503, detail="Email delivery is not configured")
    account = db.scalar(select(Account).where(Account.email == email))
    if account is not None and account.email_verified_at is None:
        try:
            raw = security.issue_token(db, account, "verify")
            security.send_account_email(email, "verify", raw)
            db.commit()
        except HTTPException:
            db.rollback()
            raise
    return MessageView(message="Если аккаунт ожидает подтверждения, письмо отправлено")


@router.post("/auth/verify-email", response_model=AccountView)
def verify_email(data: TokenPayload, request: Request, response: Response,
                 db: Session = Depends(get_db)):
    enforce_mutation_security(request)
    security.throttle(db, request, "verify")
    account, token = security.valid_token(db, data.token, "verify")
    account.email_verified_at = utc_timestamp()
    db.delete(token)
    db.flush()
    raw, csrf = new_session(db, account)
    _set_session_cookies(response, raw, csrf)
    return _account_view(account)


@router.post("/auth/request-password-reset", response_model=MessageView, status_code=202)
def request_password_reset(data: EmailRequest, request: Request,
                           db: Session = Depends(get_db)):
    enforce_mutation_security(request)
    try:
        email = normalized_email(data.email)
    except ValueError:
        raise HTTPException(status_code=422, detail="Проверьте email") from None
    security.throttle(db, request, "recovery", email)
    if not security.email_ready():
        raise HTTPException(status_code=503, detail="Email delivery is not configured")
    account = db.scalar(select(Account).where(Account.email == email))
    if account is not None and account.email_verified_at is not None:
        try:
            raw = security.issue_token(db, account, "reset")
            security.send_account_email(email, "reset", raw)
            db.commit()
        except HTTPException:
            db.rollback()
            raise
    return MessageView(message="Если аккаунт существует, письмо отправлено")


@router.post("/auth/reset-password", response_model=MessageView)
def reset_password(data: ResetPasswordPayload, request: Request,
                   db: Session = Depends(get_db)):
    enforce_mutation_security(request)
    security.throttle(db, request, "reset")
    account, token = security.valid_token(db, data.token, "reset")
    account.password_hash = password_hash(data.password)
    db.execute(delete(LoginSession).where(LoginSession.account_id == account.id))
    db.delete(token)
    db.commit()
    return MessageView(message="Пароль изменён. Войдите заново.")


@router.post("/auth/login", response_model=AccountView)
def login(data: Credentials, request: Request, response: Response, db: Session = Depends(get_db)):
    enforce_mutation_security(request)
    try:
        email = normalized_email(data.email)
    except ValueError:
        raise HTTPException(status_code=401, detail="Неверный email или пароль") from None
    security.throttle(db, request, "login", email)
    account = db.scalar(select(Account).where(Account.email == email))
    if account is None or not password_valid(data.password, account.password_hash):
        raise HTTPException(status_code=401, detail="Неверный email или пароль")
    if account.email_verified_at is None:
        raise HTTPException(status_code=403, detail="Сначала подтвердите почту")
    raw, csrf = new_session(db, account)
    _set_session_cookies(response, raw, csrf)
    return _account_view(account)


@router.get("/auth/me", response_model=AccountView)
def me(request: Request, db: Session = Depends(get_db)):
    account, _ = require_session(request, db)
    return _account_view(account)

@router.post("/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    _, session = require_session(request, db)
    enforce_mutation_security(request, session)
    db.delete(session)
    db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/api/v1")
    response.delete_cookie(CSRF_COOKIE, path="/")

def _parse_project_id(identifier: str) -> str:
    try:
        parsed = uuid.UUID(identifier)
        if str(parsed) != identifier:
            raise ValueError
        return str(parsed)
    except ValueError:
        raise HTTPException(status_code=422, detail="Некорректный идентификатор проекта") from None

def _owned_project(db: Session, identifier: str, account_id: str) -> StoredProject:
    identifier = _parse_project_id(identifier)
    project = db.get(StoredProject, identifier)
    if project is None or project.account_id != account_id:
        raise HTTPException(status_code=404, detail="Проект не найден")
    return project

@router.get("/projects", response_model=list[ProjectView])
def list_projects(request: Request, db: Session = Depends(get_db)):
    account, _ = require_session(request, db)
    rows = db.scalars(select(StoredProject).where(StoredProject.account_id == account.id)
                      .order_by(StoredProject.updated_at.desc()).limit(40)).all()
    return [_project_view(row) for row in rows]

@router.get("/projects/{project_id}", response_model=ProjectDetail)
def get_project(project_id: str, request: Request, db: Session = Depends(get_db)):
    account, _ = require_session(request, db)
    return _project_detail(_owned_project(db, project_id, account.id))

@router.put("/projects/{project_id}", response_model=ProjectDetail)
def save_project(project_id: str, data: ProjectPayload, request: Request,
                 db: Session = Depends(get_db)):
    account, session = require_session(request, db)
    enforce_mutation_security(request, session)
    identifier = _parse_project_id(project_id)
    # Lock the current row while comparing the caller's revision, so concurrent
    # saves from different browsers cannot both pass the same precondition.
    project = db.scalar(select(StoredProject).where(StoredProject.id == identifier).with_for_update())
    if project is not None and project.account_id != account.id:
        raise HTTPException(status_code=404, detail="Проект не найден")
    # A manual backup is create-only. Another device may upload the same ID
    # after the initial list call; never overwrite it on that race.
    if project is not None and request.headers.get("if-none-match") == "*":
        raise HTTPException(status_code=412, detail="Копия проекта уже существует")
    expected = request.headers.get("if-match")
    if project is not None and expected is None:
        raise HTTPException(status_code=428, detail="Для изменения нужна актуальная версия проекта")
    if project is not None and expected != _project_revision(project.draft):
        raise HTTPException(status_code=412, detail="Проект изменён на другом устройстве")
    if project is None and expected is not None:
        raise HTTPException(status_code=412, detail="Облачная копия больше не существует")
    now = utc_timestamp()
    topic = data.draft.get("topic", "")
    if not isinstance(topic, str):
        raise HTTPException(status_code=422, detail="Некорректная тема проекта")
    if project is None:
        count = db.scalar(select(func.count()).select_from(StoredProject)
                          .where(StoredProject.account_id == account.id))
        if count >= 40:
            raise HTTPException(status_code=409, detail="Лимит — 40 проектов на аккаунт")
        project = StoredProject(id=identifier, account_id=account.id, topic=topic[:180],
                                draft=data.draft, created_at=now, updated_at=now)
        db.add(project)
    else:
        project.topic = topic[:180]
        project.draft = data.draft
        project.updated_at = now
    db.commit()
    return _project_detail(project)

@router.delete("/projects/{project_id}", status_code=204)
def remove_project(project_id: str, request: Request, db: Session = Depends(get_db)):
    account, session = require_session(request, db)
    enforce_mutation_security(request, session)
    identifier = _parse_project_id(project_id)
    project = db.scalar(select(StoredProject).where(StoredProject.id == identifier).with_for_update())
    if project is None or project.account_id != account.id:
        raise HTTPException(status_code=404, detail="Проект не найден")
    if_match = request.headers.get("if-match")
    if if_match is not None and if_match != _project_revision(project.draft):
        raise HTTPException(status_code=412, detail="Проект изменён на другом устройстве")
    db.delete(project)
    db.commit()
