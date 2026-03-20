"""Load clinical cases from JSON data files into the database.

Data directory structure:
  data/
    cardiovascular/   # 心血管科
      *.json
    neurology/        # 神经内科
      *.json
    oncology/         # 肿瘤科
      *.json
    pediatrics/       # 儿科
      *.json
    emergency/        # 急诊医学
      *.json
    uploads/          # 用户上传（通过 API 处理）
"""
import sys
import os
import json
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from app.database import SessionLocal
from app.models.case import ClinicalCase, CaseSection, SourceType, ProcessingStatus

BASE_DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "data")

# 科室目录映射
DEPARTMENT_DIRS = {
    "cardiovascular": "cardiovascular",  # 心血管科
    "neurology": "neurology",            # 神经内科
    "oncology": "oncology",              # 肿瘤科
    "pediatrics": "pediatrics",          # 儿科
    "emergency": "emergency",            # 急诊医学
}

SECTION_TYPES = ["case_presentation", "treatment_process", "discussion", "references", "overview"]


def load_cases():
    db = SessionLocal()
    total_cases = 0
    total_sections = 0

    try:
        for department, dirname in DEPARTMENT_DIRS.items():
            dept_dir = os.path.join(BASE_DATA_DIR, dirname)
            if not os.path.exists(dept_dir):
                print(f"Directory not found: {dept_dir}, skipping.")
                continue

            json_files = [f for f in os.listdir(dept_dir) if f.endswith(".json")]
            if not json_files:
                print(f"No JSON files in {dept_dir}, skipping.")
                continue

            print(f"\n=== Processing {department} ({dirname}) ===")

            for fname in json_files:
                fpath = os.path.join(dept_dir, fname)
                with open(fpath, encoding="utf-8") as f:
                    data = json.load(f)

                print(f"  File: {fname} ({len(data)} top-level cases)")

                for item in data:
                    meta = item.get("metadata", {})
                    case_number = meta.get("case_number")
                    case_title = meta.get("case_title", f"Case {case_number}")
                    full_content = item.get("content", "")
                    sub_cases_count = item.get("sub_cases_count", 1)

                    # Check for duplicates (same case_number in same department)
                    existing = db.query(ClinicalCase).filter(
                        ClinicalCase.case_number == case_number,
                        ClinicalCase.department == department,
                        ClinicalCase.source_type == SourceType.SYSTEM,
                    ).first()
                    if existing:
                        print(f"    Skipping duplicate: case {case_number}")
                        continue

                    # Insert clinical case with new fields
                    case = ClinicalCase(
                        # Basic info
                        title=case_title,
                        case_number=case_number,
                        department=department,
                        source_type=SourceType.SYSTEM,
                        user_id=None,
                        source_file=fname,
                        processing_status=ProcessingStatus.COMPLETED,
                        processed_at=datetime.utcnow(),

                        # Original content
                        raw_markdown=full_content[:50000] if full_content else None,  # Limit size

                        # Generate summary from title
                        summary=case_title,
                    )
                    db.add(case)
                    db.flush()
                    total_cases += 1

                    # Insert full_case section
                    full_section = CaseSection(
                        case_id=case.id,
                        sub_case_number=1,
                        section_type="full_case",
                        content=full_content,
                        content_length=len(full_content) if full_content else 0,
                    )
                    db.add(full_section)
                    total_sections += 1

                    # Insert sub-case sections
                    sub_cases = item.get("sub_cases", [])
                    for sc in sub_cases:
                        sc_meta = sc.get("metadata", {})
                        sub_case_number = sc_meta.get("sub_case_number", 1)
                        sections = sc.get("sections", {})
                        if not sections:
                            continue
                        for stype in SECTION_TYPES:
                            content = sections.get(stype)
                            if content and content.strip():
                                sec = CaseSection(
                                    case_id=case.id,
                                    sub_case_number=sub_case_number,
                                    section_type=stype,
                                    content=content,
                                    content_length=len(content),
                                )
                                db.add(sec)
                                total_sections += 1

        db.commit()
        print(f"\n=== Summary ===")
        print(f"Loaded {total_cases} cases, {total_sections} sections.")
    except Exception as e:
        db.rollback()
        print(f"ERROR: {e}")
        raise
    finally:
        db.close()


if __name__ == "__main__":
    load_cases()