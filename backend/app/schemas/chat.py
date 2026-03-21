from pydantic import BaseModel, UUID4
from typing import Optional, List
from datetime import datetime


class ChatMessageRequest(BaseModel):
    session_id: Optional[UUID4] = None
    message: str
    history: Optional[List[dict]] = []
    case_ids: Optional[List[str]] = []  # 指定作为上下文的病例ID列表


class SourceOut(BaseModel):
    case_title: str
    section_type: str
    case_number: int
    section_id: str


class ChatMessageOut(BaseModel):
    id: UUID4
    session_id: UUID4
    role: str
    content: str
    sources: Optional[List[SourceOut]] = None
    entities_mentioned: Optional[List[str]] = None
    created_at: datetime

    class Config:
        from_attributes = True


class ChatSessionOut(BaseModel):
    id: UUID4
    title: str
    created_at: datetime
    updated_at: datetime
    message_count: Optional[int] = 0
    last_message: Optional[str] = None

    class Config:
        from_attributes = True


class ChatSessionDetailOut(BaseModel):
    id: UUID4
    title: str
    created_at: datetime
    updated_at: datetime
    messages: List[dict]

    class Config:
        from_attributes = True


class RenameChatSession(BaseModel):
    title: str
