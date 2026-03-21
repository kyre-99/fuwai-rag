"""User API configuration router with system defaults support."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..core.dependencies import get_db, get_current_user
from ..config import settings
from ..models.user import User
from ..models.user_config import UserApiConfig
from ..schemas.case import UserApiConfigUpdate, UserApiConfigOut, ApiConfigStatus

router = APIRouter()


def mask_api_key(key: str | None) -> str | None:
    """Mask API key for display (show first 4 and last 4 chars)."""
    if not key or len(key) < 12:
        return None
    return f"{key[:4]}...{key[-4:]}"


def get_effective_config(user_config: UserApiConfig | None) -> dict:
    """Get effective API config, falling back to system defaults."""
    return {
        "mineru_api_key": user_config.mineru_api_key if user_config and user_config.mineru_api_key else settings.MINERU_API_KEY,
        "llm_api_key": user_config.llm_api_key if user_config and user_config.llm_api_key else settings.OPENAI_API_KEY,
        "llm_api_base": user_config.llm_api_base if user_config and user_config.llm_api_base else settings.OPENAI_BASE_URL,
        "llm_model": user_config.llm_model if user_config and user_config.llm_model else settings.OPENAI_MODEL,
        "embedding_model": user_config.embedding_model if user_config and user_config.embedding_model else settings.EMBEDDING_MODEL,
    }


@router.get("/status", response_model=ApiConfigStatus)
def get_api_status(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Check if user has configured required APIs (or system defaults available)."""
    user_config = db.query(UserApiConfig).filter(UserApiConfig.user_id == current_user.id).first()
    effective = get_effective_config(user_config)

    return ApiConfigStatus(
        has_mineru_api=bool(effective["mineru_api_key"]),
        has_llm_api=bool(effective["llm_api_key"]),
        llm_api_base=effective["llm_api_base"],
        llm_model=effective["llm_model"],
        embedding_model=effective["embedding_model"],
    )


@router.get("", response_model=UserApiConfigOut)
def get_api_config(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get user's API configuration with system defaults info."""
    user_config = db.query(UserApiConfig).filter(UserApiConfig.user_id == current_user.id).first()

    # Determine if using system defaults
    using_system_mineru = not user_config or not user_config.mineru_api_key
    using_system_llm = not user_config or not user_config.llm_api_key

    return UserApiConfigOut(
        id=user_config.id if user_config else None,
        user_id=current_user.id,
        mineru_api_key=user_config.mineru_api_key if user_config else None,
        llm_api_key=user_config.llm_api_key if user_config else None,
        llm_api_base=user_config.llm_api_base if user_config and user_config.llm_api_base else settings.OPENAI_BASE_URL,
        llm_model=user_config.llm_model if user_config and user_config.llm_model else settings.OPENAI_MODEL,
        embedding_model=user_config.embedding_model if user_config and user_config.embedding_model else settings.EMBEDDING_MODEL,
        triple_similarity_threshold=user_config.triple_similarity_threshold if user_config and user_config.triple_similarity_threshold else 0.7,
        created_at=user_config.created_at if user_config else None,
        updated_at=user_config.updated_at if user_config else None,
        # Masked display
        mineru_api_key_masked="****（使用系统默认）" if using_system_mineru else mask_api_key(user_config.mineru_api_key),
        llm_api_key_masked="****（使用系统默认）" if using_system_llm else mask_api_key(user_config.llm_api_key),
    )


@router.put("", response_model=UserApiConfigOut)
def update_api_config(
    data: UserApiConfigUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update user's API configuration. Leave fields empty to use system defaults."""
    user_config = db.query(UserApiConfig).filter(UserApiConfig.user_id == current_user.id).first()

    if not user_config:
        user_config = UserApiConfig(user_id=current_user.id)
        db.add(user_config)

    # Update fields (only if provided)
    # Empty string means "use system default", so we set to None
    if data.mineru_api_key is not None:
        user_config.mineru_api_key = data.mineru_api_key if data.mineru_api_key.strip() else None
    if data.llm_api_key is not None:
        user_config.llm_api_key = data.llm_api_key if data.llm_api_key.strip() else None
    if data.llm_api_base is not None:
        user_config.llm_api_base = data.llm_api_base if data.llm_api_base.strip() else None
    if data.llm_model is not None:
        user_config.llm_model = data.llm_model if data.llm_model.strip() else None
    if data.embedding_model is not None:
        user_config.embedding_model = data.embedding_model if data.embedding_model.strip() else None
    if data.triple_similarity_threshold is not None:
        # Clamp to valid range
        user_config.triple_similarity_threshold = max(0.5, min(0.9, data.triple_similarity_threshold))

    db.commit()
    db.refresh(user_config)

    # Determine if using system defaults
    using_system_mineru = not user_config.mineru_api_key
    using_system_llm = not user_config.llm_api_key

    return UserApiConfigOut(
        id=user_config.id,
        user_id=user_config.user_id,
        mineru_api_key=user_config.mineru_api_key,
        llm_api_key=user_config.llm_api_key,
        llm_api_base=user_config.llm_api_base or settings.OPENAI_BASE_URL,
        llm_model=user_config.llm_model or settings.OPENAI_MODEL,
        embedding_model=user_config.embedding_model or settings.EMBEDDING_MODEL,
        triple_similarity_threshold=user_config.triple_similarity_threshold or 0.7,
        created_at=user_config.created_at,
        updated_at=user_config.updated_at,
        mineru_api_key_masked="****（使用系统默认）" if using_system_mineru else mask_api_key(user_config.mineru_api_key),
        llm_api_key_masked="****（使用系统默认）" if using_system_llm else mask_api_key(user_config.llm_api_key),
    )