"""Migrate database to add new fields without dropping data."""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from sqlalchemy import text
from app.database import engine

def migrate():
    """Add new columns to existing tables."""
    print("Starting database migration...")

    # Check pgvector availability
    has_pgvector = False
    try:
        with engine.connect() as conn:
            conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
            conn.commit()
            has_pgvector = True
            print("pgvector extension is available")
    except Exception as e:
        print(f"pgvector NOT available: {e}")
        print("Will skip vector columns. Install pgvector on PostgreSQL server to enable vector search.")

    # Add non-vector fields first
    print("\nAdding non-vector fields...")

    with engine.connect() as conn:
        # Add learning_points to clinical_cases
        try:
            conn.execute(text("""
                ALTER TABLE clinical_cases
                ADD COLUMN IF NOT EXISTS learning_points TEXT
            """))
            conn.commit()
            print("  ✓ learning_points column added to clinical_cases")
        except Exception as e:
            conn.rollback()
            if "already exists" not in str(e).lower():
                print(f"  ✗ learning_points: {e}")
            else:
                print("  ✓ learning_points column already exists")

        # Add embedding_model to clinical_cases
        try:
            conn.execute(text("""
                ALTER TABLE clinical_cases
                ADD COLUMN IF NOT EXISTS embedding_model VARCHAR(100)
            """))
            conn.commit()
            print("  ✓ embedding_model column added to clinical_cases")
        except Exception as e:
            conn.rollback()
            if "already exists" not in str(e).lower():
                print(f"  ✗ embedding_model: {e}")
            else:
                print("  ✓ embedding_model column already exists")

        # Add embedding_generated_at to clinical_cases
        try:
            conn.execute(text("""
                ALTER TABLE clinical_cases
                ADD COLUMN IF NOT EXISTS embedding_generated_at TIMESTAMP
            """))
            conn.commit()
            print("  ✓ embedding_generated_at column added to clinical_cases")
        except Exception as e:
            conn.rollback()
            if "already exists" not in str(e).lower():
                print(f"  ✗ embedding_generated_at: {e}")
            else:
                print("  ✓ embedding_generated_at column already exists")

        # Add embedding_model to user_api_configs
        try:
            conn.execute(text("""
                ALTER TABLE user_api_configs
                ADD COLUMN IF NOT EXISTS embedding_model VARCHAR(100) DEFAULT 'text-embedding-3-small'
            """))
            conn.commit()
            print("  ✓ embedding_model column added to user_api_configs")
        except Exception as e:
            conn.rollback()
            if "already exists" not in str(e).lower():
                print(f"  ✗ embedding_model: {e}")
            else:
                print("  ✓ embedding_model column already exists")

        # Add vector column if pgvector is available
        if has_pgvector:
            print("\nAdding vector column...")
            try:
                conn.execute(text("""
                    ALTER TABLE clinical_cases
                    ADD COLUMN IF NOT EXISTS embedding vector(1536)
                """))
                conn.commit()
                print("  ✓ embedding vector column added")

                # Create index
                conn.execute(text("""
                    CREATE INDEX IF NOT EXISTS idx_clinical_cases_embedding
                    ON clinical_cases
                    USING ivfflat (embedding vector_cosine_ops)
                    WITH (lists = 100)
                """))
                conn.commit()
                print("  ✓ Vector index created")
            except Exception as e:
                conn.rollback()
                if "already exists" not in str(e).lower():
                    print(f"  ✗ Vector column: {e}")
                else:
                    print("  ✓ Vector column already exists")

    print("\n" + "="*50)
    print("Migration complete!")
    if not has_pgvector:
        print("\n⚠ WARNING: pgvector not available")
        print("Vector search features will be disabled.")
        print("To enable vector search, install pgvector on PostgreSQL server:")
        print("  Ubuntu/Debian: apt install postgresql-<version>-pgvector")
        print("  Or see: https://github.com/pgvector/pgvector")


if __name__ == "__main__":
    migrate()