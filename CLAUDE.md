# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

阜外深圳医院临床 AI RAG 系统 - A clinical AI assistant for cardiovascular cases with RAG retrieval, knowledge graph, and multi-turn conversation.

## Tech Stack

- **Backend**: FastAPI + PostgreSQL + SQLAlchemy + jieba (BM25) + OpenAI-compatible API
- **Frontend**: React 19 + TypeScript + Vite + TailwindCSS 4 + D3.js (knowledge graph visualization)
- **Auth**: JWT (access + refresh tokens), bcrypt passwords

## Commands

### Backend
```bash
cd backend
pip install -r requirements.txt
cp .env.example .env  # Fill in OPENAI_API_KEY, SECRET_KEY, DATABASE_URL
python scripts/init_db.py          # Create database tables
python scripts/load_cases.py       # Load 36 cardiovascular cases from data/
python scripts/build_tfidf_index.py # Build BM25 index for retrieval
python scripts/extract_graph.py    # Extract knowledge graph entities/relationships
uvicorn app.main:app --reload      # Start dev server on :8000
```

### Frontend
```bash
cd frontend
npm install
npm run dev      # Start dev server on :3000
npm run build    # Production build
npm run lint     # TypeScript check
```

## Architecture

### Backend Structure
```
backend/app/
├── main.py              # FastAPI app, router registration
├── config.py            # Settings from .env (OPENAI_API_KEY, DATABASE_URL, etc.)
├── database.py          # SQLAlchemy engine, session factory
├── models/              # SQLAlchemy ORM models
│   ├── user.py          # User model
│   ├── case.py          # ClinicalCase, CaseSection, TfidfIndex
│   ├── chat.py          # ChatSession, ChatMessage
│   knowledge_graph.py  # GraphEntity, GraphRelationship
├── schemas/             # Pydantic request/response models
├── routers/             # API endpoints
│   ├── auth.py          # Login, register, refresh token
│   ├── chat.py          # /chat/message, /chat/sessions
│   ├── cases.py         # /cases, /cases/sections/{id}
│   └── graph.py         # /graph/subgraph, /graph/neighbors
└── services/
    ├── rag_service.py   # Core RAG: BM25 retrieval, LLM call, citation parsing
    ├── auth_service.py  # JWT token generation, password hashing
    └── graph_service.py # Knowledge graph queries
```

### Frontend Structure
```
frontend/src/
├── main.tsx             # Entry point
├── App.tsx              # Routes: /login, /chat, /history, /knowledge, /settings
├── pages/
│   ├── ChatPage.tsx     # Main chat UI, D3 graph, citation hover, entity highlighting
│   ├── KnowledgeBasePage.tsx  # Browse clinical cases
│   └── ...
└── services/
    ├── api.ts           # Fetch wrapper with JWT auth, auto-refresh on 401
    └── auth.ts          # Login/register/logout, localStorage user/token
```

### Key Data Flow

1. **RAG Pipeline** (`rag_service.py`):
   - jieba tokenize query
   - BM25 score sections via PostgreSQL `tfidf_vector ?| ARRAY[terms]`
   - Build numbered context prompt with `[1][2]` citation markers
   - Multi-turn: include last 6 rounds of history
   - LLM returns answer with `[n]` citations and `[ENTITIES: ...]` at end
   - Parse citations → return only cited sources

2. **Knowledge Graph**:
   - Entities extracted from cases (diseases, symptoms, medications, procedures)
   - D3.js force-directed graph with incremental expansion (click to expand neighbors)
   - Node colors by entity type (Disease=red, Medication=purple, etc.)

3. **Auth Flow**:
   - JWT stored in localStorage (access_token, refresh_token)
   - `apiRequest()` in `api.ts` auto-refreshes on 401

## API Endpoints

Base URL: `http://localhost:8000/api/v1/`

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/auth/login` | POST | Returns JWT tokens |
| `/auth/register` | POST | Create user |
| `/chat/message` | POST | Send message, returns AI response with sources, entities |
| `/chat/sessions/{id}` | GET | Get session with message history |
| `/cases/sections/{id}` | GET | Get full section content for source viewing |
| `/graph/subgraph` | GET | Get subgraph by entity names |
| `/graph/neighbors` | GET | Get 1-hop neighbors for incremental expansion |

## Database Models

- `users`: id, email, hashed_password, is_active
- `clinical_cases`: id, case_number, case_title, source
- `case_sections`: id, case_id, section_type, content, tfidf_vector (JSONB)
- `chat_sessions`: id, user_id, title
- `chat_messages`: id, session_id, role, content, sources (JSONB), entities_mentioned (JSONB)
- `graph_entities`: id, name, entity_type, mention_count
- `graph_relationships`: id, source_id, target_id, relationship, weight

## Important Patterns

- **Citation hover**: `hoveredCitation` state links `[n]` markers in text to source cards
- **Graph expansion**: `expandedNodeIds` tracks which nodes have been expanded; clicking expands/collapses neighbors
- **Entity highlighting**: `msg.entities` from backend, regex match in `renderMessageContent()`
- **Route ordering in FastAPI**: `/sections/{id}` must come before `/{case_id}` to avoid route conflicts

使用python3