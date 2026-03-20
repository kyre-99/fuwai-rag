"""Cases router with department filtering and source type support."""
from typing import Optional
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import or_

from ..core.dependencies import get_db, get_current_user
from ..models.case import ClinicalCase, CaseSection, SourceType
from ..models.user import User
from ..schemas.case import ClinicalCaseOut, ClinicalCaseDetailOut, CasesListResponse, SectionDetailOut

router = APIRouter()


@router.get("/sections/{section_id}", response_model=SectionDetailOut)
def get_section(section_id: str, db: Session = Depends(get_db)):
    section = db.query(CaseSection).filter(CaseSection.id == section_id).first()
    if not section:
        raise HTTPException(status_code=404, detail="Section not found")
    case = section.case
    return SectionDetailOut(
        id=section.id,
        case_id=section.case_id,
        section_type=section.section_type,
        content=section.content,
        case_title=case.title,
        case_number=case.case_number,
    )


@router.get("", response_model=CasesListResponse)
def list_cases(
    search: Optional[str] = Query(None),
    department: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(12, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    获取病例列表：
    - 系统默认数据 (source_type=system)
    - 用户自己上传的数据 (source_type=user AND user_id=current_user.id)
    - 可按科室筛选
    """
    q = db.query(ClinicalCase).filter(
        or_(
            ClinicalCase.source_type == SourceType.SYSTEM,
            ClinicalCase.user_id == current_user.id
        )
    )

    # 按科室筛选
    if department:
        q = q.filter(ClinicalCase.department == department)

    # 搜索
    if search:
        q = q.filter(
            ClinicalCase.title.ilike(f"%{search}%") |
            ClinicalCase.summary.ilike(f"%{search}%") |
            ClinicalCase.raw_markdown.ilike(f"%{search}%")
        )

    total = q.count()
    cases = q.order_by(ClinicalCase.created_at.desc()).offset((page - 1) * limit).limit(limit).all()
    return CasesListResponse(
        cases=[ClinicalCaseOut.model_validate(c) for c in cases],
        total=total,
        page=page,
        limit=limit,
    )


@router.get("/{case_id}", response_model=ClinicalCaseDetailOut)
def get_case(case_id: str, db: Session = Depends(get_db)):
    case = db.query(ClinicalCase).filter(ClinicalCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Case not found")
    return ClinicalCaseDetailOut.model_validate(case)