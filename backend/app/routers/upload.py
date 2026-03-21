"""Router for uploading and processing clinical case PDFs."""
import uuid
import asyncio
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, BackgroundTasks
from sqlalchemy.orm import Session

from ..core.dependencies import get_db, get_current_user
from ..config import settings
from ..models.user import User
from ..models.case import ClinicalCase, SourceType, ProcessingStatus
from ..models.user_config import UserApiConfig
from ..schemas.case import UploadResponse, ProcessingProgress, ClinicalCaseOut
from ..services.case_processor import CaseProcessor, LLMExtractor, MinerUService
from ..services.embedding_service import EmbeddingService

router = APIRouter()


def get_effective_api_config(user_config: UserApiConfig | None) -> dict:
    """Get effective API config, falling back to system defaults."""
    return {
        "mineru_api_key": user_config.mineru_api_key if user_config and user_config.mineru_api_key else settings.MINERU_API_KEY,
        "llm_api_key": user_config.llm_api_key if user_config and user_config.llm_api_key else settings.OPENAI_API_KEY,
        "llm_api_base": user_config.llm_api_base if user_config and user_config.llm_api_base else settings.OPENAI_BASE_URL,
        "llm_model": user_config.llm_model if user_config and user_config.llm_model else settings.OPENAI_MODEL,
        "embedding_model": user_config.embedding_model if user_config and user_config.embedding_model else settings.EMBEDDING_MODEL,
    }


def process_pdf_task(
    file_content: bytes,
    filename: str,
    user_id: str,
    department: str,
    mineru_api_key: str,
    llm_api_key: str,
    llm_api_base: str,
    llm_model: str,
    embedding_model: str,
):
    """Background task to process uploaded PDF (sync wrapper for async operations)."""
    import asyncio
    from ..database import SessionLocal

    # Create new event loop for background task
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)

    try:
        loop.run_until_complete(_process_pdf_async(
            file_content,
            filename,
            user_id,
            department,
            mineru_api_key,
            llm_api_key,
            llm_api_base,
            llm_model,
            embedding_model,
        ))
    finally:
        loop.close()


async def _process_pdf_async(
    file_content: bytes,
    filename: str,
    user_id: str,
    department: str,
    mineru_api_key: str,
    llm_api_key: str,
    llm_api_base: str,
    llm_model: str,
    embedding_model: str,
):
    """Async implementation of PDF processing."""
    from ..database import SessionLocal

    print(f"[Upload] Starting PDF processing for {filename}, size: {len(file_content) / 1024 / 1024:.2f}MB")

    db = SessionLocal()
    try:
        # Get user's cases to update
        user_uuid = uuid.UUID(user_id)

        # Step 1: Parse PDF with MinerU
        print(f"[Upload] Step 1: Calling MinerU API...")
        try:
            markdown = await MinerUService.parse_pdf(
                file_content,
                mineru_api_key,
                filename
            )
            print(f"[Upload] MinerU parsing complete, content length: {len(markdown)} chars")
        except Exception as e:
            print(f"[Upload] MinerU error: {e}")
            # Create a failed case record
            case = ClinicalCase(
                title=f"解析失败: {filename}",
                department=department,
                source_type=SourceType.USER,
                user_id=user_uuid,
                source_file=filename,
                processing_status=ProcessingStatus.FAILED,
                processing_error=f"MinerU 解析失败: {str(e)}",
            )
            db.add(case)
            db.commit()
            return

        # Step 2: Split into individual cases
        print(f"[Upload] Step 2: Splitting cases...")
        cases_data = CaseProcessor.split_cases(markdown)
        print(f"[Upload] Found {len(cases_data)} cases")

        if not cases_data:
            # No cases found
            case = ClinicalCase(
                title=f"解析失败: {filename}",
                department=department,
                source_type=SourceType.USER,
                user_id=user_uuid,
                source_file=filename,
                processing_status=ProcessingStatus.FAILED,
                processing_error="未能从文档中识别出病例内容",
                raw_markdown=markdown[:5000] if markdown else None,
            )
            db.add(case)
            db.commit()
            return

        # Step 3: Process each case
        for i, (title, case_num, content) in enumerate(cases_data):
            print(f"[Upload] Processing case {i+1}/{len(cases_data)}: {title[:50]}...")

            # Extract basic info with regex
            patient_info = CaseProcessor.extract_patient_info(content)
            diagnosis_info = CaseProcessor.extract_diagnosis(content)
            sections = CaseProcessor.extract_sections(content)
            images = CaseProcessor.extract_images(content)

            # Create case record
            case = ClinicalCase(
                title=title,
                case_number=case_num,
                department=department,
                source_type=SourceType.USER,
                user_id=user_uuid,
                source_file=filename,
                processing_status=ProcessingStatus.EXTRACTING,
                raw_markdown=content,
                images=images,
                **patient_info,
                **diagnosis_info,
                **sections,
            )
            db.add(case)
            db.flush()  # Get ID

            # Step 4: Extract fields with LLM
            try:
                extracted = await LLMExtractor.extract_fields(
                    content,
                    llm_api_key,
                    llm_api_base,
                    llm_model
                )

                case.diseases = extracted.get("diseases")
                case.key_treatments = extracted.get("key_treatments")
                case.diagnostic_basis = extracted.get("diagnostic_basis")
                case.key_findings = extracted.get("key_findings")
                case.learning_points = extracted.get("learning_points")
                case.complications = extracted.get("complications")
                case.summary = extracted.get("summary")
                case.processing_status = ProcessingStatus.COMPLETED
                case.processed_at = datetime.utcnow()

                # Step 5: Generate embedding
                if case.diseases:  # Only if we have extracted fields
                    try:
                        embedding = await EmbeddingService.generate_case_embedding(
                            case, llm_api_key, llm_api_base, embedding_model
                        )
                        if embedding:
                            case.embedding = embedding
                            case.embedding_model = embedding_model
                            case.embedding_generated_at = datetime.utcnow()
                            print(f"[Upload] Case {i+1} embedding generated")
                    except Exception as e:
                        print(f"[Upload] Embedding error for case {i+1}: {e}")

                print(f"[Upload] Case {i+1} completed")

            except Exception as e:
                print(f"[Upload] LLM extraction error for case {i+1}: {e}")
                case.processing_status = ProcessingStatus.FAILED
                case.processing_error = f"LLM 提取失败: {str(e)}"
                # Still mark as completed with basic extraction
                case.summary = f"{title}\n患者: {patient_info.get('patient_gender', '')}{patient_info.get('patient_age', '')}岁"
                case.processing_status = ProcessingStatus.COMPLETED

            db.commit()

        print(f"[Upload] All {len(cases_data)} cases processed successfully")

    except Exception as e:
        print(f"[Upload] Processing error: {e}")
        import traceback
        traceback.print_exc()

    finally:
        db.close()


@router.post("/upload", response_model=UploadResponse)
async def upload_pdf(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    department: str = "cardiovascular",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Upload a PDF file and process it to extract clinical cases.

    The PDF will be:
    1. Parsed using MinerU API
    2. Split into individual cases
    3. Fields extracted using LLM
    """
    # Get user config or use system defaults
    user_config = db.query(UserApiConfig).filter(UserApiConfig.user_id == current_user.id).first()
    effective_config = get_effective_api_config(user_config)

    # Check if APIs are available (user config or system default)
    if not effective_config["mineru_api_key"]:
        raise HTTPException(
            status_code=400,
            detail="请先在设置页面配置 MinerU API 密钥"
        )

    if not effective_config["llm_api_key"]:
        raise HTTPException(
            status_code=400,
            detail="请先在设置页面配置 LLM API 密钥"
        )

    # Validate file
    if not file.filename or not file.filename.lower().endswith('.pdf'):
        raise HTTPException(
            status_code=400,
            detail="只支持 PDF 文件"
        )

    # Read file content
    file_content = await file.read()

    # 文件大小限制 60MB
    if len(file_content) > 60 * 1024 * 1024:
        raise HTTPException(
            status_code=400,
            detail="文件大小不能超过 60MB"
        )

    # Start background processing
    task_id = str(uuid.uuid4())

    background_tasks.add_task(
        process_pdf_task,
        file_content,
        file.filename,
        str(current_user.id),
        department,
        effective_config["mineru_api_key"],
        effective_config["llm_api_key"],
        effective_config["llm_api_base"],
        effective_config["llm_model"],
        effective_config["embedding_model"],
    )

    return UploadResponse(
        message="文件上传成功，正在后台处理...",
        task_id=task_id,
    )


@router.get("/processing/{task_id}", response_model=ProcessingProgress)
async def get_processing_status(
    task_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get the processing status of an uploaded file."""
    # For now, just check the latest cases for this user
    cases = db.query(ClinicalCase).filter(
        ClinicalCase.user_id == current_user.id
    ).order_by(ClinicalCase.created_at.desc()).limit(10).all()

    completed = sum(1 for c in cases if c.processing_status == ProcessingStatus.COMPLETED)
    failed = sum(1 for c in cases if c.processing_status == ProcessingStatus.FAILED)

    return ProcessingProgress(
        task_id=task_id,
        status=ProcessingStatus.COMPLETED if completed > 0 else ProcessingStatus.PARSING,
        message=f"已处理 {completed} 个病例" + (f"，{failed} 个失败" if failed > 0 else ""),
        total_cases=len(cases),
        processed_cases=completed,
    )


@router.get("/my-cases", response_model=list[ClinicalCaseOut])
async def get_my_cases(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get all cases uploaded by the current user."""
    cases = db.query(ClinicalCase).filter(
        ClinicalCase.user_id == current_user.id,
        ClinicalCase.source_type == SourceType.USER
    ).order_by(ClinicalCase.created_at.desc()).all()

    return [ClinicalCaseOut.model_validate(c) for c in cases]


@router.delete("/cases/{case_id}")
async def delete_case(
    case_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a case uploaded by the current user."""
    from uuid import UUID

    try:
        case_uuid = UUID(case_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="无效的病例ID")

    case = db.query(ClinicalCase).filter(
        ClinicalCase.id == case_uuid,
        ClinicalCase.user_id == current_user.id,
        ClinicalCase.source_type == SourceType.USER
    ).first()

    if not case:
        raise HTTPException(status_code=404, detail="病例不存在或无权删除")

    db.delete(case)
    db.commit()

    return {"message": "删除成功"}