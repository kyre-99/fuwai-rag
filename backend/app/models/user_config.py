"""User API configuration for external services."""
import uuid
from sqlalchemy import Column, String, DateTime, ForeignKey, Float
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from datetime import datetime

from ..database import Base


class UserApiConfig(Base):
    """User's API configuration for external services like MinerU and LLM."""
    __tablename__ = "user_api_configs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), unique=True, nullable=False, index=True)

    # MinerU API configuration
    mineru_api_key = Column(String(256), nullable=True)

    # LLM API configuration (OpenAI compatible)
    llm_api_key = Column(String(256), nullable=True)
    llm_api_base = Column(String(256), nullable=True, default="https://api.openai.com/v1")
    llm_model = Column(String(100), nullable=True, default="gpt-4o-mini")

    # Embedding model configuration (uses same API key as LLM)
    embedding_model = Column(String(100), nullable=True, default="text-embedding-3-small")

    # Graph reasoning settings
    triple_similarity_threshold = Column(Float, default=0.7)  # 三元组相似度阈值 (0.5-0.9)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    user = relationship("User", back_populates="api_config")