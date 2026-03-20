"""Initialize database tables."""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from app.database import engine, Base
# Import all models so Base knows about them
from app.models import (
    User, RefreshToken, ClinicalCase, CaseSection, TfidfIndex,
    ChatSession, ChatMessage, GraphEntity, GraphRelationship, EntityCaseMention
)

if __name__ == "__main__":
    print("Creating all tables...")
    Base.metadata.create_all(bind=engine)
    print("Done.")
