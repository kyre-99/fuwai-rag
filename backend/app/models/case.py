import uuid
from sqlalchemy import Column, String, Integer, Text, ForeignKey, Float
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship

from ..database import Base


class ClinicalCase(Base):
    __tablename__ = "clinical_cases"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    case_number = Column(Integer, nullable=False, index=True)
    case_title = Column(Text, nullable=False)
    source_file = Column(String(256), nullable=False)
    full_content = Column(Text, nullable=True)
    sub_cases_count = Column(Integer, default=1)

    sections = relationship("CaseSection", back_populates="case", cascade="all, delete-orphan")


class CaseSection(Base):
    __tablename__ = "case_sections"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    case_id = Column(UUID(as_uuid=True), ForeignKey("clinical_cases.id"), nullable=False)
    sub_case_number = Column(Integer, default=1)
    section_type = Column(String(50), nullable=False)
    content = Column(Text, nullable=True)
    content_length = Column(Integer, default=0)
    tfidf_vector = Column(JSONB, nullable=True)

    case = relationship("ClinicalCase", back_populates="sections")
    entity_mentions = relationship("EntityCaseMention", back_populates="section", cascade="all, delete-orphan")


class TfidfIndex(Base):
    __tablename__ = "tfidf_index"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    term = Column(String(200), unique=True, nullable=False, index=True)
    doc_freq = Column(Integer, default=1)
    idf = Column(Float, default=0.0)
