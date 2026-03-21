from pydantic import BaseModel, UUID4
from typing import Optional, List
from datetime import datetime


class ChatMessageRequest(BaseModel):
    session_id: Optional[UUID4] = None
    message: str
    history: Optional[List[dict]] = []
    case_ids: Optional[List[str]] = []  # 指定作为上下文的病例ID列表
    graph_mode: bool = False  # 启用图谱推理模式
    graph_hops: int = 1  # 图谱跳数 (1 或 2)
    triple_similarity_threshold: Optional[float] = None  # 三元组相似度阈值 (0.5-0.9)，None表示使用用户默认设置
    accumulated_query: Optional[str] = None  # 累积查询文本（图谱模式下，拼接历史问题用于检索三元组）


class SourceOut(BaseModel):
    case_title: str
    section_type: str
    case_number: int
    section_id: str


class GraphDataOut(BaseModel):
    """图谱数据响应"""
    nodes: List[dict]  # 图谱节点
    edges: List[dict]  # 图谱边
    extracted_entities: List[str]  # 从问题提取的实体


class KeyTriple(BaseModel):
    """关键三元组"""
    source: str
    relation: str
    target: str
    similarity: float


class ChatMessageOut(BaseModel):
    id: UUID4
    session_id: UUID4
    role: str
    content: str
    sources: Optional[List[SourceOut]] = None
    entities_mentioned: Optional[List[str]] = None
    graph_data: Optional[GraphDataOut] = None  # 图谱推理模式返回的图谱数据
    key_triples: Optional[List[KeyTriple]] = None  # 关键三元组（图谱推理模式）
    triple_count: Optional[int] = None  # 三元组数量
    threshold_used: Optional[float] = None  # 使用的相似度阈值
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
