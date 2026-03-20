"""Load clinical cases from JSON data files into the database."""
import sys
import os
import json

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from app.database import SessionLocal
from app.models.case import ClinicalCase, CaseSection

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "data")

DATA_FILES = [
    "阜外深圳医院临床案例·心血管急重症病例1.json",
    "阜外深圳医院临床案例·心血管急重症病例2.json",
]

SECTION_TYPES = ["case_presentation", "treatment_process", "discussion", "references", "overview"]


def load_cases():
    db = SessionLocal()
    total_cases = 0
    total_sections = 0

    try:
        for fname in DATA_FILES:
            fpath = os.path.join(DATA_DIR, fname)
            if not os.path.exists(fpath):
                print(f"WARNING: {fpath} not found, skipping.")
                continue

            with open(fpath, encoding="utf-8") as f:
                data = json.load(f)

            print(f"Processing {fname}: {len(data)} top-level cases")

            for item in data:
                meta = item.get("metadata", {})
                case_number = meta.get("case_number")
                case_title = meta.get("case_title", f"Case {case_number}")
                full_content = item.get("content", "")
                sub_cases_count = item.get("sub_cases_count", 1)

                # Check for duplicates
                existing = db.query(ClinicalCase).filter(
                    ClinicalCase.case_number == case_number,
                    ClinicalCase.source_file == fname,
                ).first()
                if existing:
                    print(f"  Skipping duplicate: case {case_number} from {fname}")
                    continue

                # Insert clinical case
                case = ClinicalCase(
                    case_number=case_number,
                    case_title=case_title,
                    source_file=fname,
                    full_content=full_content,
                    sub_cases_count=sub_cases_count,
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
        print(f"\nLoaded {total_cases} cases, {total_sections} sections.")
    except Exception as e:
        db.rollback()
        print(f"ERROR: {e}")
        raise
    finally:
        db.close()


if __name__ == "__main__":
    load_cases()
