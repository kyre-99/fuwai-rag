from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..core.dependencies import get_db, get_current_user
from ..models.user import User
from ..schemas.user import UpdateUserRequest, UserOut
from ..services.user_service import update_user

router = APIRouter()


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.put("/me", response_model=UserOut)
def update_me(
    req: UpdateUserRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user = update_user(db, current_user, req.username, req.phone, req.password)
    return UserOut.model_validate(user)
