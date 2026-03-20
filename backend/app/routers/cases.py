from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from sqlalchemy import func

from ..core.dependencies import get_db
from ..models.case import ClinicalCase, CaseSection
from ..schemas.case import ClinicalCaseOut, ClinicalCaseDetailOut, CasesListResponse, SectionDetailOut

router = APIRouter()


@router.get("/sections/{section_id}", response_model=SectionDetailOut)
def get_section(section_id: str, db: Session = Depends(get_db)):
    from fastapi import HTTPException
    section = db.query(CaseSection).filter(CaseSection.id == section_id).first()
    if not section:
        raise HTTPException(status_code=404, detail="Section not found")
    case = section.case
    return SectionDetailOut(
        id=section.id,
        case_id=section.case_id,
        section_type=section.section_type,
        content=section.content,
        case_title=case.case_title,
        case_number=case.case_number,
    )


@router.get("", response_model=CasesListResponse)
def list_cases(
    search: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(8, ge=1, le=100),
    db: Session = Depends(get_db),
):
    q = db.query(ClinicalCase)
    if search:
        q = q.filter(
            ClinicalCase.case_title.ilike(f"%{search}%") |
            ClinicalCase.full_content.ilike(f"%{search}%")
        )
    total = q.count()
    cases = q.order_by(ClinicalCase.case_number).offset((page - 1) * limit).limit(limit).all()
    return CasesListResponse(
        cases=[ClinicalCaseOut.model_validate(c) for c in cases],
        total=total,
        page=page,
        limit=limit,
    )


@router.get("/{case_id}", response_model=ClinicalCaseDetailOut)
def get_case(case_id: str, db: Session = Depends(get_db)):
    from fastapi import HTTPException
    case = db.query(ClinicalCase).filter(ClinicalCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Case not found")
    return ClinicalCaseDetailOut.model_validate(case)
