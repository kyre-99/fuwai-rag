from typing import Optional, List
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy.orm import Session
from datetime import datetime

from ..core.dependencies import get_db, get_current_user
from ..config import settings
from ..models.user import User
from ..models.chat import ChatSession, ChatMessage
from ..models.user_config import UserApiConfig
from ..schemas.chat import ChatMessageRequest, RenameChatSession
from ..services.rag_service import handle_chat_message, handle_graph_reasoning

router = APIRouter()


def get_user_api_config(user_config: UserApiConfig | None) -> dict:
    """Get user's API config with system defaults fallback."""
    return {
        "llm_api_key": user_config.llm_api_key if user_config and user_config.llm_api_key else settings.OPENAI_API_KEY,
        "llm_api_base": user_config.llm_api_base if user_config and user_config.llm_api_base else settings.OPENAI_BASE_URL,
        "llm_model": user_config.llm_model if user_config and user_config.llm_model else settings.OPENAI_MODEL,
        "embedding_model": user_config.embedding_model if user_config and user_config.embedding_model else settings.EMBEDDING_MODEL,
        "triple_similarity_threshold": user_config.triple_similarity_threshold if user_config and user_config.triple_similarity_threshold else 0.7,
    }


@router.post("/message")
def send_message(
    req: ChatMessageRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Get user's API config
    user_config = db.query(UserApiConfig).filter(UserApiConfig.user_id == current_user.id).first()
    api_config = get_user_api_config(user_config)

    # Check if graph reasoning mode is enabled
    if req.graph_mode:
        # Use request threshold if provided, otherwise use user config default
        threshold = req.triple_similarity_threshold or api_config.get("triple_similarity_threshold", 0.7)
        return handle_graph_reasoning(
            db=db,
            user_id=str(current_user.id),
            message=req.message,
            session_id=str(req.session_id) if req.session_id else None,
            hops=req.graph_hops,
            api_config=api_config,
            similarity_threshold=threshold,
            accumulated_query=req.accumulated_query,  # 累积查询文本
        )

    # Default: case retrieval mode
    return handle_chat_message(
        db=db,
        user_id=str(current_user.id),
        message=req.message,
        session_id=str(req.session_id) if req.session_id else None,
        api_config=api_config,
        case_ids=req.case_ids or [],
    )


@router.get("/sessions")
def list_sessions(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(ChatSession).filter(ChatSession.user_id == current_user.id)
    total = q.count()
    sessions = q.order_by(ChatSession.updated_at.desc()).offset((page - 1) * limit).limit(limit).all()
    result = []
    for s in sessions:
        last_msg = None
        msg_count = len(s.messages)
        if s.messages:
            last_msg = s.messages[-1].content[:100]
        result.append({
            "id": str(s.id),
            "title": s.title,
            "created_at": s.created_at,
            "updated_at": s.updated_at,
            "message_count": msg_count,
            "last_message": last_msg,
        })
    return {"sessions": result, "total": total, "page": page, "limit": limit}


@router.get("/sessions/{session_id}")
def get_session(
    session_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = db.query(ChatSession).filter(
        ChatSession.id == session_id,
        ChatSession.user_id == current_user.id,
    ).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    messages = []
    for m in session.messages:
        messages.append({
            "id": str(m.id),
            "role": m.role,
            "content": m.content,
            "sources": m.sources,
            "entities_mentioned": m.entities_mentioned or [],
            "created_at": m.created_at,
        })
    return {
        "id": str(session.id),
        "title": session.title,
        "created_at": session.created_at,
        "updated_at": session.updated_at,
        "messages": messages,
    }


@router.delete("/sessions/{session_id}")
def delete_session(
    session_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = db.query(ChatSession).filter(
        ChatSession.id == session_id,
        ChatSession.user_id == current_user.id,
    ).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    db.delete(session)
    db.commit()
    return {"message": "Deleted"}


@router.put("/sessions/{session_id}")
def rename_session(
    session_id: str,
    req: RenameChatSession,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    session = db.query(ChatSession).filter(
        ChatSession.id == session_id,
        ChatSession.user_id == current_user.id,
    ).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    session.title = req.title
    db.commit()
    return {"id": str(session.id), "title": session.title}
