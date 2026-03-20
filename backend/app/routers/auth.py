from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..core.dependencies import get_db, get_current_user
from ..models.user import User
from ..schemas.auth import RegisterRequest, LoginRequest, RefreshRequest, TokenResponse, UserOut
from ..services.auth_service import (
    register_user, authenticate_user, generate_tokens,
    store_refresh_token, revoke_refresh_token, refresh_access_token,
)

router = APIRouter()


@router.post("/register", response_model=TokenResponse)
def register(req: RegisterRequest, db: Session = Depends(get_db)):
    user = register_user(db, req.username, req.password, req.phone)
    tokens = generate_tokens(user)
    store_refresh_token(db, str(user.id), tokens["refresh_token"])
    return TokenResponse(
        access_token=tokens["access_token"],
        refresh_token=tokens["refresh_token"],
        user=UserOut.model_validate(user),
    )


@router.post("/login", response_model=TokenResponse)
def login(req: LoginRequest, db: Session = Depends(get_db)):
    user = authenticate_user(db, req.username, req.password)
    tokens = generate_tokens(user)
    store_refresh_token(db, str(user.id), tokens["refresh_token"])
    return TokenResponse(
        access_token=tokens["access_token"],
        refresh_token=tokens["refresh_token"],
        user=UserOut.model_validate(user),
    )


@router.post("/refresh")
def refresh(req: RefreshRequest, db: Session = Depends(get_db)):
    tokens = refresh_access_token(db, req.refresh_token)
    return tokens


@router.post("/logout")
def logout(req: RefreshRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    revoke_refresh_token(db, req.refresh_token)
    return {"message": "Logged out"}
