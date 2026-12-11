from datetime import datetime, timedelta, timezone
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from pwdlib import PasswordHash
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import User

password_hash = PasswordHash.recommended()
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    return password_hash.verify(password, hashed)


def make_token(user: User, token_type: str = "access") -> str:
    lifetime = timedelta(days=settings.refresh_token_expire_days) if token_type == "refresh" else timedelta(minutes=settings.access_token_expire_minutes)
    expires = datetime.now(timezone.utc) + lifetime
    return jwt.encode({"sub": str(user.id), "role": user.role, "ver": user.auth_version, "type": token_type, "exp": expires}, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def current_user(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)) -> User:
    error = HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token", headers={"WWW-Authenticate": "Bearer"})
    try:
        payload = jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
        user_id = int(payload.get("sub", ""))
        if payload.get("type", "access") != "access":
            raise error
    except (JWTError, ValueError):
        raise error
    user = db.get(User, user_id)
    if not user or not user.is_active or payload.get("ver", 0) != user.auth_version:
        raise error
    return user


def require_role(role: str):
    def check(user: User = Depends(current_user)) -> User:
        if user.role != role:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user
    return check


def require_any_role(*roles: str):
    def check(user: User = Depends(current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user
    return check
