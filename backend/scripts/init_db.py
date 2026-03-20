"""Initialize database tables (drops existing tables and recreates them)."""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from app.database import engine, Base
# Import all models so Base knows about them
from app.models import (
    User, RefreshToken, UserApiConfig,
    ClinicalCase, CaseSection, TfidfIndex, SourceType, ProcessingStatus,
    ChatSession, ChatMessage,
    GraphEntity, GraphRelationship, EntityCaseMention
)

if __name__ == "__main__":
    print("Dropping all tables...")
    Base.metadata.drop_all(bind=engine)
    print("Creating all tables...")
    Base.metadata.create_all(bind=engine)
    print("Done.")