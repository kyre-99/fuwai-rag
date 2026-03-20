from typing import Optional, List
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy.orm import Session
from datetime import datetime

from ..core.dependencies import get_db, get_current_user
from ..models.user import User
from ..models.chat import ChatSession, ChatMessage
from ..schemas.chat import ChatMessageRequest, RenameChatSession
from ..services.rag_service import handle_chat_message

router = APIRouter()


@router.post("/message")
def send_message(
    req: ChatMessageRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return handle_chat_message(
        db=db,
        user_id=str(current_user.id),
        message=req.message,
        session_id=str(req.session_id) if req.session_id else None,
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
