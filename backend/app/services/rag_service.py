"""
RAG service: BM25 retrieval + multi-turn LLM + citation parsing + LLM entity extraction.
"""
from __future__ import annotations

import re
from typing import List, Dict, Optional, Tuple

import jieba
from sqlalchemy.orm import Session

from ..config import settings
from ..models.case import CaseSection, ClinicalCase, TfidfIndex
from ..models.knowledge_graph import GraphEntity
from ..models.chat import ChatSession, ChatMessage

# ---------------------------------------------------------------------------
# In-memory caches (populated lazily)
# ---------------------------------------------------------------------------
_entity_cache: Dict[str, dict] = {}
_idf_cache: Dict[str, float] = {}
_caches_loaded = False


def _load_caches(db: Session):
    global _entity_cache, _idf_cache, _caches_loaded
    if _caches_loaded:
        return
    entities = db.query(GraphEntity).all()
    _entity_cache = {e.name: {"id": str(e.id), "type": e.entity_type} for e in entities}
    terms = db.query(TfidfIndex).all()
    _idf_cache = {t.term: t.idf for t in terms}
    _caches_loaded = True


# ---------------------------------------------------------------------------
# BM25 retrieval
# ---------------------------------------------------------------------------
BM25_K1 = 1.5
BM25_B = 0.75


def _tokenize(text: str) -> List[str]:
    return [t for t in jieba.cut(text) if len(t.strip()) > 1]


def _bm25_score(query_terms: List[str], tfidf_vector: dict, avg_dl: float, doc_len: int) -> float:
    score = 0.0
    for term in query_terms:
        idf = _idf_cache.get(term, 0.0)
        tf = tfidf_vector.get(term, 0.0)
        numerator = tf * (BM25_K1 + 1)
        denominator = tf + BM25_K1 * (1 - BM25_B + BM25_B * doc_len / max(avg_dl, 1))
        score += idf * (numerator / max(denominator, 1e-9))
    return score


def retrieve_sections(db: Session, query: str, top_k: int = 5) -> List[Tuple[CaseSection, float]]:
    _load_caches(db)
    query_terms = _tokenize(query)
    if not query_terms:
        return []

    from sqlalchemy import text as sa_text
    terms_list = ",".join(f"'{t}'" for t in query_terms)
    candidates = db.query(CaseSection).filter(
        CaseSection.tfidf_vector.isnot(None),
        sa_text(f"tfidf_vector ?| ARRAY[{terms_list}]::text[]")
    ).all()

    if not candidates:
        candidates = db.query(CaseSection).filter(
            CaseSection.section_type != "full_case",
            CaseSection.content.isnot(None),
        ).limit(20).all()

    avg_dl = sum(s.content_length for s in candidates) / max(len(candidates), 1)
    scored = []
    for section in candidates:
        vec = section.tfidf_vector or {}
        score = _bm25_score(query_terms, vec, avg_dl, section.content_length)
        scored.append((section, score))

    scored.sort(key=lambda x: x[1], reverse=True)
    # Filter by threshold: keep only sections with score >= 20% of top score
    top = scored[:top_k]
    if top:
        threshold = top[0][1] * 0.2
        top = [(s, sc) for s, sc in top if sc >= threshold and sc > 0]
    return top


# ---------------------------------------------------------------------------
# LLM call — supports multi-turn messages list
# ---------------------------------------------------------------------------
def _call_llm(messages: List[dict]) -> str:
    try:
        import httpx
        headers = {
            "Authorization": f"Bearer {settings.OPENAI_API_KEY}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": settings.OPENAI_MODEL,
            "messages": messages,
            "temperature": 0.3,
            "max_tokens": 1500,
        }
        with httpx.Client(timeout=60) as client:
            resp = client.post(
                f"{settings.OPENAI_BASE_URL}/chat/completions",
                headers=headers,
                json=payload,
            )
            resp.raise_for_status()
            return resp.json()["choices"][0]["message"]["content"]
    except Exception as e:
        return f"AI服务暂时不可用: {str(e)}"


# ---------------------------------------------------------------------------
# Prompt builder — numbered citations + entity extraction instruction
# ---------------------------------------------------------------------------
def _build_messages(
    query: str,
    sections: List[Tuple[CaseSection, float]],
    history: List[ChatMessage],
    db: Session,
) -> Tuple[List[dict], List[dict]]:
    """
    Returns (messages_for_llm, section_map).
    section_map: list of {index, case_title, case_number, section_type, section_id}
    """
    system_prompt = (
        "你是阜外深圳医院临床AI助手。请基于以下编号病例资料，用中文回答问题。\n"
        "回答要循证、准确。\n\n"
        "【引用标注规则】\n"
        "- 每当你引用某个病例资料的信息时，必须在该句子的末尾紧跟标注来源编号，如[1]或[1][2]\n"
        "- 标注必须紧跟在引用句子之后，不能集中放在段落末尾\n"
        "- 示例：'患者主要表现为胸痛和呼吸困难[1]。心电图提示ST段抬高[2]。'\n\n"
        "【实体提取】\n"
        "回答结束后，另起一行输出：[ENTITIES: 实体1, 实体2, ...]，列出回答中涉及的关键医学实体（疾病、药物、手术、检查等），不超过10个。"
    )

    # Build numbered context
    section_map = []
    context_parts = []
    for i, (section, _) in enumerate(sections, start=1):
        case = db.query(ClinicalCase).filter(ClinicalCase.id == section.case_id).first()
        if case and section.content:
            context_parts.append(
                f"[{i}] 病例{case.case_number}: {case.case_title} | {section.section_type}\n"
                f"{section.content[:800]}"
            )
            section_map.append({
                "index": i,
                "case_title": case.case_title,
                "case_number": case.case_number,
                "section_type": section.section_type,
                "section_id": str(section.id),
            })

    context = "\n\n---\n\n".join(context_parts)
    user_content = (
        f"参考病例资料：\n{context}\n\n"
        f"用户问题：{query}\n\n"
        f"请回答问题，并记得在每个引用信息的句子末尾标注[编号]。"
    )

    # Build messages: system + history (last 6 rounds) + current user
    messages: List[dict] = [{"role": "system", "content": system_prompt}]
    for msg in history[-12:]:  # 6 rounds = 12 messages
        role = "assistant" if msg.role == "ai" else "user"
        # Strip [ENTITIES:...] tag from history assistant messages
        content = re.sub(r'\[ENTITIES:.*?\]', '', msg.content, flags=re.DOTALL).strip()
        messages.append({"role": role, "content": content})
    messages.append({"role": "user", "content": user_content})

    return messages, section_map


# ---------------------------------------------------------------------------
# Parse citations and entities from LLM response
# ---------------------------------------------------------------------------
def _parse_response(raw: str, section_map: List[dict]) -> Tuple[str, List[dict], List[str]]:
    """
    Returns (clean_content, cited_sources, entities).
    Only sources actually cited with [n] are returned.
    """
    # Extract entities tag
    entities: List[str] = []
    entity_match = re.search(r'\[ENTITIES:\s*(.*?)\]', raw, re.DOTALL)
    if entity_match:
        entities = [e.strip() for e in entity_match.group(1).split(',') if e.strip()]
        raw = re.sub(r'\[ENTITIES:.*?\]', '', raw, flags=re.DOTALL).strip()

    # Find which citation indices appear in the text
    cited_indices = set(int(m) for m in re.findall(r'\[(\d+)\]', raw))

    # Build sources only for cited sections
    cited_sources = [s for s in section_map if s["index"] in cited_indices]

    # If LLM cited nothing, fall back to all retrieved sections
    if not cited_sources:
        cited_sources = section_map

    # Remove index from source dicts before returning
    sources = [{k: v for k, v in s.items() if k != "index"} for s in cited_sources]

    return raw, sources, entities


# ---------------------------------------------------------------------------
# Chat service
# ---------------------------------------------------------------------------
def handle_chat_message(
    db: Session,
    user_id: str,
    message: str,
    session_id: Optional[str] = None,
) -> dict:
    _load_caches(db)

    # Get or create session
    session = None
    if session_id:
        session = db.query(ChatSession).filter(
            ChatSession.id == session_id,
            ChatSession.user_id == user_id,
        ).first()

    if not session:
        session = ChatSession(
            user_id=user_id,
            title=message[:40] + ("..." if len(message) > 40 else ""),
        )
        db.add(session)
        db.flush()

    # Load conversation history (exclude current user message not yet saved)
    history = db.query(ChatMessage).filter(
        ChatMessage.session_id == session.id,
    ).order_by(ChatMessage.created_at).all()

    # Save user message
    user_msg = ChatMessage(session_id=session.id, role="user", content=message)
    db.add(user_msg)
    db.flush()

    # RAG retrieval
    top_sections = retrieve_sections(db, message)

    # Build multi-turn messages with numbered citations
    messages, section_map = _build_messages(message, top_sections, history, db)

    # Call LLM
    raw_response = _call_llm(messages)

    # Parse citations and entities
    ai_text, sources, entities_mentioned = _parse_response(raw_response, section_map)

    retrieved_ids = [s["section_id"] for s in sources]

    # Save AI message
    from datetime import datetime, timezone
    ai_msg = ChatMessage(
        session_id=session.id,
        role="ai",
        content=ai_text,
        sources=sources,
        retrieved_ids=retrieved_ids,
        entities_mentioned=entities_mentioned,
    )
    db.add(ai_msg)
    session.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(ai_msg)

    return {
        "id": str(ai_msg.id),
        "session_id": str(session.id),
        "role": "ai",
        "content": ai_text,
        "sources": sources,
        "entities_mentioned": entities_mentioned,
        "created_at": ai_msg.created_at,
    }
