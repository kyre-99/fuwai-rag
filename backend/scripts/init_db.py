"""Initialize database tables (drops existing tables and recreates them)."""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from sqlalchemy import text
from app.database import engine, Base
# Import all models so Base knows about them
from app.models import (
    User, RefreshToken, UserApiConfig,
    ClinicalCase, CaseSection, TfidfIndex, SourceType, ProcessingStatus,
    ChatSession, ChatMessage,
    GraphEntity, GraphRelationship, EntityCaseMention
)

if __name__ == "__main__":
    print("Enabling pgvector extension...")
    with engine.connect() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        conn.commit()
    print("Dropping all tables...")
    Base.metadata.drop_all(bind=engine)
    print("Creating all tables...")
    Base.metadata.create_all(bind=engine)
    # Create vector similarity index
    print("Creating vector index...")
    with engine.connect() as conn:
        conn.execute(text("""
            CREATE INDEX IF NOT EXISTS idx_clinical_cases_embedding
            ON clinical_cases
            USING ivfflat (embedding vector_cosine_ops)
            WITH (lists = 100)
        """))
        conn.commit()
    print("Done.")