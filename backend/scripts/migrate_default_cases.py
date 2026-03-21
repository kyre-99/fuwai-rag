"""Migrate default cases: extract LLM fields and generate embeddings."""
import sys
import os
import asyncio
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from datetime import datetime
from app.database import SessionLocal
from app.models.case import ClinicalCase, SourceType
from app.models.user_config import UserApiConfig
from app.config import settings
from app.services.case_processor import CaseProcessor, LLMExtractor
from app.services.embedding_service import EmbeddingService


async def migrate_default_cases():
    """
    Migrate default cases:
    1. Extract LLM fields (chief_complaint, diseases, key_treatments, key_findings, learning_points)
    2. Generate embeddings
    """
    db = SessionLocal()

    try:
        # Find default cases without LLM extraction
        cases = db.query(ClinicalCase).filter(
            ClinicalCase.source_type == SourceType.SYSTEM,
            ClinicalCase.diseases == None  # Not yet extracted
        ).all()

        if not cases:
            print("No default cases need migration.")
            return

        print(f"Found {len(cases)} default cases to migrate.")

        # Get API config
        api_key = settings.OPENAI_API_KEY
        api_base = settings.OPENAI_BASE_URL
        model = settings.OPENAI_MODEL
        embedding_model = settings.EMBEDDING_MODEL

        if not api_key:
            print("ERROR: OPENAI_API_KEY not configured in .env")
            return

        success_count = 0
        error_count = 0

        for i, case in enumerate(cases):
            print(f"\n[{i+1}/{len(cases)}] Processing: {case.title[:50]}...")

            try:
                # Step 1: Extract patient info with regex
                if case.raw_markdown:
                    patient_info = CaseProcessor.extract_patient_info(case.raw_markdown)
                    if patient_info.get('patient_gender'):
                        case.patient_gender = patient_info['patient_gender']
                    if patient_info.get('patient_age'):
                        case.patient_age = patient_info['patient_age']
                    if patient_info.get('patient_height'):
                        case.patient_height = patient_info['patient_height']
                    if patient_info.get('patient_weight'):
                        case.patient_weight = patient_info['patient_weight']
                    if patient_info.get('patient_bmi'):
                        case.patient_bmi = patient_info['patient_bmi']

                # Step 2: Extract diagnosis with regex
                if case.raw_markdown:
                    diagnosis_info = CaseProcessor.extract_diagnosis(case.raw_markdown)
                    if diagnosis_info.get('admission_diagnosis'):
                        case.admission_diagnosis = diagnosis_info['admission_diagnosis']
                    if diagnosis_info.get('discharge_diagnosis'):
                        case.discharge_diagnosis = diagnosis_info['discharge_diagnosis']

                # Step 3: Extract sections
                if case.raw_markdown:
                    sections = CaseProcessor.extract_sections(case.raw_markdown)
                    if sections.get('chief_complaint'):
                        case.chief_complaint = sections['chief_complaint']
                    if sections.get('present_illness'):
                        case.present_illness = sections['present_illness']
                    if sections.get('past_history'):
                        case.past_history = sections['past_history']

                # Step 4: LLM extraction
                print(f"  -> Calling LLM for field extraction...")
                if case.raw_markdown:
                    extracted = await LLMExtractor.extract_fields(
                        case.raw_markdown,
                        api_key,
                        api_base,
                        model
                    )

                    case.chief_complaint = extracted.get('chief_complaint') or case.chief_complaint
                    case.diseases = extracted.get('diseases')
                    case.key_treatments = extracted.get('key_treatments')
                    case.diagnostic_basis = extracted.get('diagnostic_basis')
                    case.key_findings = extracted.get('key_findings')
                    case.learning_points = extracted.get('learning_points')
                    case.complications = extracted.get('complications')
                    case.summary = extracted.get('summary')

                # Step 5: Generate embedding
                print(f"  -> Generating embedding...")
                embedding = await EmbeddingService.generate_case_embedding(
                    case, api_key, api_base, embedding_model
                )

                if embedding:
                    case.embedding = embedding
                    case.embedding_model = embedding_model
                    case.embedding_generated_at = datetime.utcnow()
                    print(f"  -> Embedding generated ({len(embedding)} dimensions)")
                else:
                    print(f"  -> Warning: Failed to generate embedding")

                case.processing_status = "completed"
                case.processed_at = datetime.utcnow()

                db.commit()
                success_count += 1
                print(f"  -> Done!")

            except Exception as e:
                error_count += 1
                print(f"  -> ERROR: {e}")
                db.rollback()

        print(f"\n{'='*50}")
        print(f"Migration complete: {success_count} success, {error_count} errors")

    finally:
        db.close()


async def regenerate_embeddings():
    """Regenerate embeddings for all cases with extracted fields."""
    db = SessionLocal()

    try:
        # Find cases with diseases but without embedding
        cases = db.query(ClinicalCase).filter(
            ClinicalCase.diseases != None,
            ClinicalCase.embedding == None
        ).all()

        if not cases:
            print("All cases already have embeddings.")
            return

        print(f"Found {len(cases)} cases without embeddings.")

        api_key = settings.OPENAI_API_KEY
        api_base = settings.OPENAI_BASE_URL
        embedding_model = settings.EMBEDDING_MODEL

        if not api_key:
            print("ERROR: OPENAI_API_KEY not configured")
            return

        for i, case in enumerate(cases):
            print(f"[{i+1}/{len(cases)}] Generating embedding for: {case.title[:40]}...")

            try:
                embedding = await EmbeddingService.generate_case_embedding(
                    case, api_key, api_base, embedding_model
                )

                if embedding:
                    case.embedding = embedding
                    case.embedding_model = embedding_model
                    case.embedding_generated_at = datetime.utcnow()
                    db.commit()
                    print(f"  -> Done!")
                else:
                    print(f"  -> Skipped (no content)")

            except Exception as e:
                print(f"  -> Error: {e}")
                db.rollback()

        print("Embedding generation complete.")

    finally:
        db.close()


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Migrate default cases")
    parser.add_argument("--embeddings-only", action="store_true",
                        help="Only regenerate embeddings for cases with extracted fields")
    args = parser.parse_args()

    if args.embeddings_only:
        asyncio.run(regenerate_embeddings())
    else:
        asyncio.run(migrate_default_cases())