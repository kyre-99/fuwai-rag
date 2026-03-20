from typing import Optional
from sqlalchemy.orm import Session
from fastapi import HTTPException

from ..models.user import User
from ..core.security import get_password_hash


def get_user(db: Session, user_id: str) -> User:
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user


def update_user(
    db: Session,
    user: User,
    username: Optional[str] = None,
    phone: Optional[str] = None,
    password: Optional[str] = None,
) -> User:
    if username and username != user.username:
        if db.query(User).filter(User.username == username).first():
            raise HTTPException(status_code=400, detail="Username already taken")
        user.username = username
    if phone is not None:
        user.phone = phone
    if password:
        user.password_hash = get_password_hash(password)
    db.commit()
    db.refresh(user)
    return user
