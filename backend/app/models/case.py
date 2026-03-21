"""Clinical case model with medical fields extracted from parsed documents."""
import uuid
from sqlalchemy import Column, String, Integer, Text, Float, ForeignKey, Enum as SQLEnum, DateTime, Index
from sqlalchemy.dialects.postgresql import UUID, JSONB, ARRAY
from sqlalchemy.orm import relationship
from datetime import datetime
import enum

from ..database import Base

# Import Vector type for pgvector - will be available after pgvector is installed
try:
    from pgvector.sqlalchemy import Vector
    HAS_PGVECTOR = True
except ImportError:
    HAS_PGVECTOR = False
    # Fallback: create a placeholder type for migrations
    Vector = lambda dim: Float


class SourceType(str, enum.Enum):
    SYSTEM = "system"      # 系统默认数据
    USER = "user"          # 用户上传数据


class ProcessingStatus(str, enum.Enum):
    PENDING = "pending"          # 等待处理
    PARSING = "parsing"          # MinerU 解析中
    EXTRACTING = "extracting"    # 大模型提取中
    COMPLETED = "completed"      # 处理完成
    FAILED = "failed"            # 处理失败


class ClinicalCase(Base):
    """Clinical case with extracted medical fields and original content."""
    __tablename__ = "clinical_cases"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    # 基础信息
    title = Column(Text, nullable=False)  # 病例标题
    case_number = Column(Integer, nullable=True)  # 病例编号（可选）
    department = Column(String(50), nullable=False, default="cardiovascular", index=True)

    # 来源信息
    source_type = Column(SQLEnum(SourceType), nullable=False, default=SourceType.SYSTEM)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    source_file = Column(String(256), nullable=True)  # 原始文件名

    # 处理状态
    processing_status = Column(SQLEnum(ProcessingStatus), nullable=False, default=ProcessingStatus.COMPLETED)
    processing_error = Column(Text, nullable=True)
    processed_at = Column(DateTime, nullable=True)

    # 患者基本信息
    patient_age = Column(Integer, nullable=True)
    patient_gender = Column(String(10), nullable=True)
    patient_height = Column(Float, nullable=True)  # cm
    patient_weight = Column(Float, nullable=True)  # kg
    patient_bmi = Column(Float, nullable=True)

    # 医学字段
    chief_complaint = Column(Text, nullable=True)  # 主诉
    present_illness = Column(Text, nullable=True)  # 现病史
    past_history = Column(Text, nullable=True)  # 既往史

    # 大模型提取的字段
    diseases = Column(ARRAY(String), nullable=True)  # 疾病列表
    key_treatments = Column(ARRAY(String), nullable=True)  # 关键诊疗措施
    diagnostic_basis = Column(Text, nullable=True)  # 诊断依据
    key_findings = Column(Text, nullable=True)  # 关键发现
    complications = Column(ARRAY(String), nullable=True)  # 并发症
    admission_diagnosis = Column(ARRAY(String), nullable=True)  # 入院诊断
    discharge_diagnosis = Column(ARRAY(String), nullable=True)  # 出院诊断

    # 原始内容
    raw_markdown = Column(Text, nullable=True)  # 原始 Markdown（包含图片链接）
    images = Column(ARRAY(String), nullable=True)  # 图片 URL 列表

    # 摘要（用于卡片展示）
    summary = Column(Text, nullable=True)  # AI 生成的摘要

    # 学习要点
    learning_points = Column(Text, nullable=True)  # 学习要点/讨论要点

    # 向量嵌入
    embedding = Column(Vector(1536), nullable=True)  # OpenAI text-embedding-3-small 维度
    embedding_model = Column(String(100), nullable=True)
    embedding_generated_at = Column(DateTime, nullable=True)

    # 时间戳
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # 关系
    sections = relationship("CaseSection", back_populates="case", cascade="all, delete-orphan")
    owner = relationship("User", back_populates="uploaded_cases")


class CaseSection(Base):
    """Case section for detailed content (legacy support)."""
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
    """TF-IDF index for search."""
    __tablename__ = "tfidf_index"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    term = Column(String(200), unique=True, nullable=False, index=True)
    doc_freq = Column(Integer, default=1)
    idf = Column(Float, default=0.0)