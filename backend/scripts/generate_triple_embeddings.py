"""
Generate embeddings for all triples in the knowledge graph.

Triple text format: "{source_name}的{relation}是{target_name}"
Example: "心肌梗死的症状是胸痛"

This enables semantic similarity search for graph reasoning mode.
"""
import sys
import os
import time
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from app.database import SessionLocal
from app.models.knowledge_graph import GraphEntity, GraphRelationship
from app.services.embedding_service import EmbeddingService
from app.config import settings


# Relationship type Chinese labels
REL_TYPE_LABELS = {
    'HAS_SYMPTOM': '症状',
    'NEEDS_CHECK': '检查',
    'BELONGS_DEPARTMENT': '科室',
    'HAS_DOCTOR': '医生',
    'TREATED_BY': '治疗',
    'LOCATED_AT': '部位',
    'CAUSED_BY': '病因',
    'DIAGNOSED_BY': '诊断',
    'PREVENTED_BY': '预防',
    'HAS_COMPLICATION': '并发症',
    'RELATED_TO': '相关',
    'HAS_TABOO': '禁忌',
    'HAS_RISK_FACTOR': '危险因素',
    'HAS_PATHOGENESIS': '发病机制',
    'RISK_FACTOR_FOR': '危险因素',
    'COMPLICATION_OF': '并发症',
    'ASSOCIATED_WITH': '相关',
    'TREATS': '治疗',
    'DIAGNOSES': '诊断',
}


def get_triple_text(source_name: str, rel_type: str, target_name: str) -> str:
    """
    Convert a triple to natural language text for embedding.

    Format: "{source_name}的{relation}是{target_name}"
    Example: "心肌梗死的症状是胸痛"
    """
    rel_label = REL_TYPE_LABELS.get(rel_type, rel_type)
    return f"{source_name}的{rel_label}是{target_name}"


def generate_triple_embeddings(
    batch_size: int = 50,
    delay: float = 0.1,
    force_regenerate: bool = False,
):
    """
    Generate embeddings for all triples in the knowledge graph.

    Args:
        batch_size: Number of triples to process per batch
        delay: Delay between API calls to avoid rate limiting
        force_regenerate: If True, regenerate embeddings for all triples
    """
    db = SessionLocal()

    try:
        # Check if pgvector is available
        try:
            from pgvector.sqlalchemy import Vector
            print("[OK] pgvector is available")
        except ImportError:
            print("[ERROR] pgvector is not installed. Run: pip install pgvector")
            return

        # Get all triples
        query = db.query(GraphRelationship)
        if not force_regenerate:
            query = query.filter(GraphRelationship.embedding.is_(None))

        triples = query.all()
        total = len(triples)

        if total == 0:
            print("[INFO] No triples to process (all have embeddings or no triples exist)")
            return

        print(f"[INFO] Processing {total} triples...")

        # Get API config
        api_key = settings.OPENAI_API_KEY
        api_base = settings.OPENAI_BASE_URL
        embedding_model = settings.EMBEDDING_MODEL

        if not api_key:
            print("[ERROR] No OPENAI_API_KEY configured")
            return

        print(f"[INFO] Using embedding model: {embedding_model}")
        print(f"[INFO] API base: {api_base}")

        # Process in batches
        processed = 0
        failed = 0

        for i in range(0, total, batch_size):
            batch = triples[i:i + batch_size]

            for triple in batch:
                try:
                    # Get source and target entities
                    source = db.query(GraphEntity).filter(GraphEntity.id == triple.source_id).first()
                    target = db.query(GraphEntity).filter(GraphEntity.id == triple.target_id).first()

                    if not source or not target:
                        print(f"[WARN] Missing entity for triple {triple.id}")
                        failed += 1
                        continue

                    # Generate triple text
                    text = get_triple_text(source.name, triple.rel_type, target.name)

                    # Generate embedding
                    embedding = EmbeddingService.generate_embedding_sync(
                        text, api_key, api_base, embedding_model
                    )

                    if embedding:
                        triple.embedding = embedding
                        triple.embedding_generated_at = datetime.utcnow()
                        processed += 1

                        if processed % 10 == 0:
                            print(f"[PROGRESS] Processed {processed}/{total} triples...")
                    else:
                        print(f"[WARN] Failed to generate embedding for: {text[:50]}...")
                        failed += 1

                    # Small delay to avoid rate limiting
                    time.sleep(delay)

                except Exception as e:
                    print(f"[ERROR] Error processing triple {triple.id}: {e}")
                    failed += 1

            # Commit after each batch
            db.commit()
            print(f"[BATCH] Committed batch {i // batch_size + 1}")

        print(f"\n[DONE] Processed: {processed}, Failed: {failed}, Total: {total}")

        # Create vector index if not exists
        print("\n[INFO] Creating vector index...")
        try:
            from sqlalchemy import text
            db.execute(text("""
                CREATE INDEX IF NOT EXISTS idx_graph_relationships_embedding
                ON graph_relationships
                USING ivfflat (embedding vector_cosine_ops)
                WITH (lists = 100);
            """))
            db.commit()
            print("[OK] Vector index created successfully")
        except Exception as e:
            print(f"[WARN] Could not create vector index (may already exist): {e}")

    except Exception as e:
        db.rollback()
        print(f"[ERROR] {e}")
        import traceback
        traceback.print_exc()
    finally:
        db.close()


def check_embedding_status():
    """Check the status of triple embeddings."""
    db = SessionLocal()
    try:
        total_triples = db.query(GraphRelationship).count()
        with_embeddings = db.query(GraphRelationship).filter(
            GraphRelationship.embedding.isnot(None)
        ).count()

        print(f"\n[STATUS] Triple Embedding Status:")
        print(f"  - Total triples: {total_triples}")
        print(f"  - With embeddings: {with_embeddings}")
        print(f"  - Without embeddings: {total_triples - with_embeddings}")

        if total_triples > 0:
            coverage = (with_embeddings / total_triples) * 100
            print(f"  - Coverage: {coverage:.1f}%")

    finally:
        db.close()


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="Generate embeddings for knowledge graph triples")
    parser.add_argument("--force", action="store_true", help="Force regenerate all embeddings")
    parser.add_argument("--status", action="store_true", help="Check embedding status only")
    parser.add_argument("--batch-size", type=int, default=50, help="Batch size for processing")
    parser.add_argument("--delay", type=float, default=0.1, help="Delay between API calls")

    args = parser.parse_args()

    if args.status:
        check_embedding_status()
    else:
        print("=" * 60)
        print("Triple Embedding Generator")
        print("=" * 60)
        check_embedding_status()
        print()
        generate_triple_embeddings(
            batch_size=args.batch_size,
            delay=args.delay,
            force_regenerate=args.force,
        )
        print()
        check_embedding_status()