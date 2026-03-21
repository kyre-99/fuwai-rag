"""Schemas for clinical cases and user API configuration."""
from pydantic import BaseModel, UUID4
from typing import Optional, List
from datetime import datetime
from enum import Enum


class SourceType(str, Enum):
    SYSTEM = "system"
    USER = "user"


class ProcessingStatus(str, Enum):
    PENDING = "pending"
    PARSING = "parsing"
    EXTRACTING = "extracting"
    COMPLETED = "completed"
    FAILED = "failed"


# === User API Config Schemas ===

class UserApiConfigBase(BaseModel):
    mineru_api_key: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_api_base: Optional[str] = "https://api.openai.com/v1"
    llm_model: Optional[str] = "gpt-4o-mini"
    embedding_model: Optional[str] = "text-embedding-3-small"
    triple_similarity_threshold: Optional[float] = 0.7  # 三元组相似度阈值 (0.5-0.9)


class UserApiConfigUpdate(UserApiConfigBase):
    pass


class UserApiConfigOut(UserApiConfigBase):
    id: Optional[UUID4] = None
    user_id: UUID4
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    # Masked API keys for display
    mineru_api_key_masked: Optional[str] = None
    llm_api_key_masked: Optional[str] = None

    class Config:
        from_attributes = True


class ApiConfigStatus(BaseModel):
    """Status of user's API configuration."""
    has_mineru_api: bool
    has_llm_api: bool
    llm_api_base: Optional[str] = None
    llm_model: Optional[str] = None
    embedding_model: Optional[str] = None


# === Clinical Case Schemas ===

class ClinicalCaseOut(BaseModel):
    id: UUID4
    title: str
    case_number: Optional[int] = None
    department: str
    source_type: SourceType
    user_id: Optional[UUID4] = None
    source_file: Optional[str] = None
    processing_status: ProcessingStatus
    processing_error: Optional[str] = None

    # Patient info
    patient_age: Optional[int] = None
    patient_gender: Optional[str] = None

    # Medical fields
    diseases: Optional[List[str]] = None
    key_treatments: Optional[List[str]] = None
    summary: Optional[str] = None
    learning_points: Optional[str] = None  # 学习要点

    created_at: datetime

    class Config:
        from_attributes = True


class ClinicalCaseDetailOut(ClinicalCaseOut):
    # Patient details
    patient_height: Optional[float] = None
    patient_weight: Optional[float] = None
    patient_bmi: Optional[float] = None

    # Medical details
    chief_complaint: Optional[str] = None
    present_illness: Optional[str] = None
    past_history: Optional[str] = None
    diagnostic_basis: Optional[str] = None
    key_findings: Optional[str] = None
    complications: Optional[List[str]] = None
    admission_diagnosis: Optional[List[str]] = None
    discharge_diagnosis: Optional[List[str]] = None

    # Original content
    raw_markdown: Optional[str] = None
    images: Optional[List[str]] = None

    updated_at: datetime

    class Config:
        from_attributes = True


class CasesListResponse(BaseModel):
    cases: List[ClinicalCaseOut]
    total: int
    page: int
    limit: int


class SectionDetailOut(BaseModel):
    id: UUID4
    case_id: UUID4
    section_type: str
    content: Optional[str] = None
    case_title: str
    case_number: Optional[int] = None

    class Config:
        from_attributes = True


# === Upload Schemas ===

class UploadResponse(BaseModel):
    """Response after initiating PDF upload."""
    message: str
    task_id: Optional[str] = None
    estimated_cases: Optional[int] = None


class ProcessingProgress(BaseModel):
    """Progress of case processing."""
    task_id: str
    status: ProcessingStatus
    message: str
    total_cases: Optional[int] = None
    processed_cases: Optional[int] = None
    error: Optional[str] = None