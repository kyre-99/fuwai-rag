"""
Import knowledge graph from JSON files into PostgreSQL.

Data structure:
- 84 cardiovascular disease JSON files
- Each file contains: disease node -> category nodes (临床表现, 检查, 科室...) -> entity nodes

Entity types mapped:
- 疾病 -> Disease
- 临床表现 -> Symptom
- 检查 -> Check
- 科室 -> Department
- 相关医生 -> Doctor
- 治疗 -> Treatment (contains drugs)
- 发病部位 -> Site
- 病因 -> Cause
- 诊断 -> Diagnosis
- 预防 -> Prevention
- 并发症 -> Complication
- 相关疾病 -> RelatedDisease
- 禁忌 -> Taboo
"""
import sys
import os
import json
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from app.database import SessionLocal
from app.models.knowledge_graph import GraphEntity, GraphRelationship

# Category name to entity type mapping
CATEGORY_TO_ENTITY_TYPE = {
    "临床表现": "Symptom",
    "检查": "Check",
    "科室": "Department",
    "相关医生": "Doctor",
    "治疗": "Treatment",
    "发病部位": "Site",
    "病因": "Cause",
    "诊断": "Diagnosis",
    "预防": "Prevention",
    "并发症": "Complication",
    "相关疾病": "RelatedDisease",
    "禁忌": "Taboo",
    "发病机制": "Pathogenesis",
    "危险因素": "RiskFactor",
}

# Category name to relationship type mapping
CATEGORY_TO_REL_TYPE = {
    "临床表现": "HAS_SYMPTOM",
    "检查": "NEEDS_CHECK",
    "科室": "BELONGS_DEPARTMENT",
    "相关医生": "HAS_DOCTOR",
    "治疗": "TREATED_BY",
    "发病部位": "LOCATED_AT",
    "病因": "CAUSED_BY",
    "诊断": "DIAGNOSED_BY",
    "预防": "PREVENTED_BY",
    "并发症": "HAS_COMPLICATION",
    "相关疾病": "RELATED_TO",
    "禁忌": "HAS_TABOO",
    "发病机制": "HAS_PATHOGENESIS",
    "危险因素": "HAS_RISK_FACTOR",
}


def import_knowledge_graph(json_dir: str = None):
    """Import all disease JSON files into PostgreSQL."""
    if json_dir is None:
        json_dir = "/root/Project/knowledge_graph-master/disease/json_data/"

    db = SessionLocal()

    try:
        # Clear existing data
        print("Clearing existing knowledge graph data...")
        db.query(GraphRelationship).delete()
        db.query(GraphEntity).delete()
        db.commit()

        # Statistics
        entity_count = 0
        rel_count = 0
        entity_name_to_db = {}  # name -> GraphEntity (for deduplication)

        # Get all JSON files
        json_files = [f for f in os.listdir(json_dir) if f.endswith('.json')]
        print(f"Found {len(json_files)} disease JSON files")

        for idx, filename in enumerate(json_files):
            filepath = os.path.join(json_dir, filename)
            with open(filepath, 'r', encoding='utf-8') as f:
                data = json.load(f)

            # Build id -> item mapping
            id_to_item = {item['id']: item for item in data}

            # Find disease node (category=0)
            disease_node = None
            for item in data:
                if item['category'] == 0:
                    disease_node = item
                    break

            if not disease_node:
                print(f"  Warning: No disease node found in {filename}")
                continue

            disease_name = disease_node['name']

            # Create disease entity
            if disease_name not in entity_name_to_db:
                disease_entity = GraphEntity(
                    name=disease_name,
                    entity_type="Disease",
                    description=f"{disease_name}相关疾病信息",
                    mention_count=1,
                )
                db.add(disease_entity)
                db.flush()
                entity_name_to_db[disease_name] = disease_entity
                entity_count += 1

            disease_entity = entity_name_to_db[disease_name]

            # Process other nodes
            for item in data:
                if item['category'] == 0:
                    continue  # Skip disease node

                target_id = item.get('target')
                if target_id is None:
                    continue

                parent = id_to_item.get(target_id)
                if not parent:
                    continue

                # Check if parent is a category node (一级属性分类)
                parent_name = parent['name']
                if parent_name in CATEGORY_TO_ENTITY_TYPE:
                    # This is a leaf entity under a category
                    entity_name = item['name']
                    entity_type = CATEGORY_TO_ENTITY_TYPE[parent_name]
                    rel_type = CATEGORY_TO_REL_TYPE[parent_name]

                    # Create or get entity
                    if entity_name not in entity_name_to_db:
                        # Use specific entity type based on name patterns
                        actual_type = entity_type

                        # Refine entity type for Treatment (check if it's a drug)
                        if entity_type == "Treatment":
                            # Check if this is under "药物治疗" or similar
                            grandparent = id_to_item.get(parent.get('target'))
                            if grandparent and "药物" in grandparent.get('name', ''):
                                actual_type = "Drug"

                        entity = GraphEntity(
                            name=entity_name,
                            entity_type=actual_type,
                            description=None,
                            mention_count=1,
                        )
                        db.add(entity)
                        db.flush()
                        entity_name_to_db[entity_name] = entity
                        entity_count += 1

                    target_entity = entity_name_to_db[entity_name]

                    # Check if relationship already exists
                    existing_rel = db.query(GraphRelationship).filter(
                        GraphRelationship.source_id == disease_entity.id,
                        GraphRelationship.target_id == target_entity.id,
                        GraphRelationship.rel_type == rel_type,
                    ).first()

                    if not existing_rel:
                        rel = GraphRelationship(
                            source_id=disease_entity.id,
                            target_id=target_entity.id,
                            rel_type=rel_type,
                            weight=1.0,
                            evidence_text=None,
                        )
                        db.add(rel)
                        rel_count += 1

            # Commit after each disease
            db.commit()

            if (idx + 1) % 10 == 0:
                print(f"  Processed {idx + 1}/{len(json_files)} files...")

        # Update mention counts based on relationship counts
        print("Updating mention counts...")
        for entity in db.query(GraphEntity).all():
            count = db.query(GraphRelationship).filter(
                (GraphRelationship.source_id == entity.id) |
                (GraphRelationship.target_id == entity.id)
            ).count()
            entity.mention_count = count

        db.commit()

        print(f"\n=== Import Summary ===")
        print(f"Entities imported: {entity_count}")
        print(f"Relationships imported: {rel_count}")

        # Print entity type distribution
        from sqlalchemy import func
        type_counts = db.query(
            GraphEntity.entity_type,
            func.count(GraphEntity.id)
        ).group_by(GraphEntity.entity_type).all()

        print("\nEntity types:")
        for etype, count in sorted(type_counts, key=lambda x: -x[1]):
            print(f"  {etype}: {count}")

        # Print relationship type distribution
        rel_type_counts = db.query(
            GraphRelationship.rel_type,
            func.count(GraphRelationship.id)
        ).group_by(GraphRelationship.rel_type).all()

        print("\nRelationship types:")
        for rtype, count in sorted(rel_type_counts, key=lambda x: -x[1]):
            print(f"  {rtype}: {count}")

    except Exception as e:
        db.rollback()
        print(f"ERROR: {e}")
        import traceback
        traceback.print_exc()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    import_knowledge_graph()