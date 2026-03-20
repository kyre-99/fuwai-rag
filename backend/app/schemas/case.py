from pydantic import BaseModel, UUID4
from typing import Optional, List


class CaseSectionOut(BaseModel):
    id: UUID4
    sub_case_number: int
    section_type: str
    content: Optional[str] = None
    content_length: int

    class Config:
        from_attributes = True


class ClinicalCaseOut(BaseModel):
    id: UUID4
    case_number: int
    case_title: str
    source_file: str
    sub_cases_count: int

    class Config:
        from_attributes = True


class ClinicalCaseDetailOut(ClinicalCaseOut):
    full_content: Optional[str] = None
    sections: List[CaseSectionOut] = []

    class Config:
        from_attributes = True


class SectionDetailOut(BaseModel):
    id: UUID4
    case_id: UUID4
    section_type: str
    content: Optional[str] = None
    case_title: str
    case_number: int

    class Config:
        from_attributes = True


class CasesListResponse(BaseModel):
    cases: List[ClinicalCaseOut]
    total: int
    page: int
    limit: int
