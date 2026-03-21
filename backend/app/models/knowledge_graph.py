import uuid
from datetime import datetime
from sqlalchemy import Column, String, Integer, Text, ForeignKey, Float, UniqueConstraint, DateTime
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from ..database import Base

# Try to import pgvector, but make it optional
try:
    from pgvector.sqlalchemy import Vector
    HAS_PGVECTOR = True
except ImportError:
    HAS_PGVECTOR = False
    Vector = None


class GraphEntity(Base):
    __tablename__ = "graph_entities"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(200), unique=True, nullable=False, index=True)
    entity_type = Column(String(50), nullable=False)
    description = Column(Text, nullable=True)
    mention_count = Column(Integer, default=0)

    source_relationships = relationship("GraphRelationship", foreign_keys="GraphRelationship.source_id",
                                        back_populates="source", cascade="all, delete-orphan")
    target_relationships = relationship("GraphRelationship", foreign_keys="GraphRelationship.target_id",
                                        back_populates="target")
    mentions = relationship("EntityCaseMention", back_populates="entity", cascade="all, delete-orphan")


class GraphRelationship(Base):
    __tablename__ = "graph_relationships"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    source_id = Column(UUID(as_uuid=True), ForeignKey("graph_entities.id"), nullable=False)
    target_id = Column(UUID(as_uuid=True), ForeignKey("graph_entities.id"), nullable=False)
    rel_type = Column(String(50), nullable=False)
    weight = Column(Float, default=1.0)
    evidence_text = Column(Text, nullable=True)

    # 向量嵌入字段 - 用于语义相似度检索
    embedding = Column(Vector(1536), nullable=True) if HAS_PGVECTOR else None
    embedding_generated_at = Column(DateTime, nullable=True)

    source = relationship("GraphEntity", foreign_keys="[GraphRelationship.source_id]", back_populates="source_relationships")
    target = relationship("GraphEntity", foreign_keys="[GraphRelationship.target_id]", back_populates="target_relationships")

    __table_args__ = (
        UniqueConstraint("source_id", "target_id", "rel_type", name="uq_graph_rel"),
    )


class EntityCaseMention(Base):
    __tablename__ = "entity_case_mentions"

    entity_id = Column(UUID(as_uuid=True), ForeignKey("graph_entities.id"), primary_key=True)
    section_id = Column(UUID(as_uuid=True), ForeignKey("case_sections.id"), primary_key=True)
    mention_count = Column(Integer, default=1)

    entity = relationship("GraphEntity", back_populates="mentions")
    section = relationship("CaseSection", back_populates="entity_mentions")
