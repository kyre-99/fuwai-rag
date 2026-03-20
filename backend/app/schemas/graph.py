from pydantic import BaseModel, UUID4
from typing import Optional, List


class EntityOut(BaseModel):
    id: UUID4
    name: str
    entity_type: str
    description: Optional[str] = None
    mention_count: int

    class Config:
        from_attributes = True


class RelationshipOut(BaseModel):
    id: UUID4
    source_id: UUID4
    target_id: UUID4
    source_name: Optional[str] = None
    target_name: Optional[str] = None
    relationship: str
    weight: float
    evidence_text: Optional[str] = None

    class Config:
        from_attributes = True


class EntityDetailOut(EntityOut):
    relationships: List[RelationshipOut] = []


class GraphNode(BaseModel):
    id: str
    name: str
    entity_type: str
    mention_count: int


class GraphEdge(BaseModel):
    source: str
    target: str
    relationship: str
    weight: float


class SubgraphOut(BaseModel):
    nodes: List[GraphNode]
    edges: List[GraphEdge]


class EntitiesListResponse(BaseModel):
    entities: List[EntityOut]
    total: int
