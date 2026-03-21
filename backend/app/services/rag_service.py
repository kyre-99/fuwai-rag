"""
RAG service: Hybrid retrieval (Vector + BM25) + multi-turn LLM + citation parsing.
"""
from __future__ import annotations

import re
import asyncio
from typing import List, Dict, Optional, Tuple
from datetime import datetime, timezone

import jieba
import httpx
from sqlalchemy.orm import Session
from sqlalchemy import text as sa_text

from ..config import settings
from ..models.case import CaseSection, ClinicalCase, TfidfIndex
from ..models.knowledge_graph import GraphEntity
from ..models.chat import ChatSession, ChatMessage
from ..services.embedding_service import EmbeddingService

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
# Tokenization
# ---------------------------------------------------------------------------
def _tokenize(text: str) -> List[str]:
    return [t for t in jieba.cut(text) if len(t.strip()) > 1]


# ---------------------------------------------------------------------------
# Case-level BM25 retrieval
# ---------------------------------------------------------------------------
BM25_K1 = 1.5
BM25_B = 0.75


def _compute_case_tfidf(case: ClinicalCase) -> dict:
    """Compute TF-IDF vector for a case based on its content."""
    # Combine all text fields
    text_parts = []
    if case.chief_complaint:
        text_parts.append(case.chief_complaint)
    if case.diseases:
        text_parts.extend(case.diseases)
    if case.key_treatments:
        text_parts.extend(case.key_treatments)
    if case.key_findings:
        text_parts.append(case.key_findings)
    if case.learning_points:
        text_parts.append(case.learning_points)
    if case.raw_markdown:
        text_parts.append(case.raw_markdown[:3000])  # Limit raw content

    text = " ".join(text_parts)
    terms = _tokenize(text)

    # Compute term frequencies
    tf = {}
    for term in terms:
        tf[term] = tf.get(term, 0) + 1

    return tf


def retrieve_cases_bm25(
    db: Session,
    query: str,
    top_k: int = 10
) -> List[Tuple[ClinicalCase, float]]:
    """
    Retrieve cases using BM25 scoring.

    Args:
        db: Database session
        query: Search query
        top_k: Number of results to return

    Returns:
        List of (ClinicalCase, score) tuples
    """
    _load_caches(db)
    query_terms = _tokenize(query)
    if not query_terms:
        return []

    # Get all cases with content
    cases = db.query(ClinicalCase).filter(
        ClinicalCase.raw_markdown.isnot(None)
    ).all()

    if not cases:
        return []

    # Compute average document length
    doc_lengths = []
    case_tfidfs = []
    for case in cases:
        tfidf = _compute_case_tfidf(case)
        doc_lengths.append(sum(tfidf.values()))
        case_tfidfs.append((case, tfidf))

    avg_dl = sum(doc_lengths) / max(len(doc_lengths), 1)

    # Score each case
    scored = []
    for case, tfidf in case_tfidfs:
        doc_len = sum(tfidf.values())
        score = 0.0

        for term in query_terms:
            idf = _idf_cache.get(term, 0.0)
            tf = tfidf.get(term, 0.0)
            numerator = tf * (BM25_K1 + 1)
            denominator = tf + BM25_K1 * (1 - BM25_B + BM25_B * doc_len / max(avg_dl, 1))
            score += idf * (numerator / max(denominator, 1e-9))

        if score > 0:
            scored.append((case, score))

    # Sort by score descending
    scored.sort(key=lambda x: x[1], reverse=True)
    return scored[:top_k]


# ---------------------------------------------------------------------------
# Hybrid retrieval: Vector + BM25
# ---------------------------------------------------------------------------
def retrieve_cases_hybrid(
    db: Session,
    query: str,
    query_embedding: Optional[List[float]],
    top_k: int = 2,
    vector_weight: float = 0.7,
    bm25_weight: float = 0.3
) -> List[Tuple[ClinicalCase, float]]:
    """
    Retrieve cases using hybrid retrieval: Vector similarity + BM25.

    Args:
        db: Database session
        query: Search query
        query_embedding: Pre-computed query embedding (or None)
        top_k: Number of results to return
        vector_weight: Weight for vector similarity (default 0.7)
        bm25_weight: Weight for BM25 score (default 0.3)

    Returns:
        List of (ClinicalCase, combined_score) tuples
    """
    results_with_scores: Dict[str, dict] = {}

    # 1. Vector retrieval (if embedding available)
    if query_embedding:
        vector_results = EmbeddingService.search_similar_cases(
            query_embedding, db, top_k=20
        )
        # Normalize scores to 0-1 range
        max_score = max((s for _, s in vector_results), default=1.0)
        for case, score in vector_results:
            case_id = str(case.id)
            normalized = score / max(max_score, 1e-9)
            results_with_scores[case_id] = {
                "case": case,
                "vector_score": normalized,
                "bm25_score": 0.0
            }

    # 2. BM25 retrieval
    bm25_results = retrieve_cases_bm25(db, query, top_k=20)
    # Normalize scores to 0-1 range
    max_bm25 = max((s for _, s in bm25_results), default=1.0)
    for case, score in bm25_results:
        case_id = str(case.id)
        normalized = score / max(max_bm25, 1e-9)
        if case_id in results_with_scores:
            results_with_scores[case_id]["bm25_score"] = normalized
        else:
            results_with_scores[case_id] = {
                "case": case,
                "vector_score": 0.0,
                "bm25_score": normalized
            }

    # 3. Combine scores
    combined = []
    for case_id, scores in results_with_scores.items():
        combined_score = (
            vector_weight * scores["vector_score"] +
            bm25_weight * scores["bm25_score"]
        )
        combined.append((scores["case"], combined_score))

    # Sort by combined score
    combined.sort(key=lambda x: x[1], reverse=True)
    return combined[:top_k]


# ---------------------------------------------------------------------------
# Build context from cases (not sections)
# ---------------------------------------------------------------------------
def _build_case_context(
    cases: List[Tuple[ClinicalCase, float]]
) -> Tuple[str, List[dict]]:
    """
    Build numbered context from cases.

    Returns:
        (context_text, case_map)
        case_map: list of {index, case_id, case_title, case_number}
    """
    case_map = []
    context_parts = []

    for i, (case, _) in enumerate(cases, start=1):
        # Build case content
        content_parts = []

        if case.chief_complaint:
            content_parts.append(f"主诉: {case.chief_complaint}")

        if case.diseases:
            content_parts.append(f"诊断: {', '.join(case.diseases)}")

        if case.key_treatments:
            content_parts.append(f"治疗: {', '.join(case.key_treatments)}")

        if case.key_findings:
            content_parts.append(f"关键发现: {case.key_findings}")

        if case.learning_points:
            content_parts.append(f"学习要点: {case.learning_points}")

        # Add truncated raw content for additional context
        if case.raw_markdown:
            raw_excerpt = case.raw_markdown[:1500]
            content_parts.append(f"\n原始病历摘要:\n{raw_excerpt}")

        content = "\n".join(content_parts)

        context_parts.append(
            f"[{i}] 病例{case.case_number or '?'}: {case.title}\n{content}"
        )

        case_map.append({
            "index": i,
            "case_id": str(case.id),
            "case_title": case.title,
            "case_number": case.case_number,
            "section_type": "病例概要",
        })

    context = "\n\n---\n\n".join(context_parts)
    return context, case_map


# ---------------------------------------------------------------------------
# LLM call — supports multi-turn messages list
# ---------------------------------------------------------------------------
def _call_llm(messages: List[dict]) -> str:
    try:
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
    context: str,
    history: List[ChatMessage],
) -> List[dict]:
    """
    Build messages for LLM with case context.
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

    return messages


# ---------------------------------------------------------------------------
# Parse citations and entities from LLM response
# ---------------------------------------------------------------------------
def _parse_response(raw: str, case_map: List[dict]) -> Tuple[str, List[dict], List[str]]:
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

    # Build sources only for cited cases
    cited_sources = [s for s in case_map if s["index"] in cited_indices]

    # If LLM cited nothing, fall back to all retrieved cases
    if not cited_sources:
        cited_sources = case_map

    # Add section_id for backward compatibility (use case_id)
    for s in cited_sources:
        s["section_id"] = s["case_id"]

    # Remove index from source dicts before returning
    sources = [{k: v for k, v in s.items() if k != "index"} for s in cited_sources]

    return raw, sources, entities


# ---------------------------------------------------------------------------
# Legacy section retrieval (for backward compatibility)
# ---------------------------------------------------------------------------
def retrieve_sections(db: Session, query: str, top_k: int = 5) -> List[Tuple[CaseSection, float]]:
    """
    Legacy function: Retrieve sections using BM25.
    Kept for backward compatibility.
    """
    _load_caches(db)
    query_terms = _tokenize(query)
    if not query_terms:
        return []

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
        score = 0.0
        for term in query_terms:
            idf = _idf_cache.get(term, 0.0)
            tf = vec.get(term, 0.0)
            numerator = tf * (BM25_K1 + 1)
            denominator = tf + BM25_K1 * (1 - BM25_B + BM25_B * section.content_length / max(avg_dl, 1))
            score += idf * (numerator / max(denominator, 1e-9))
        scored.append((section, score))

    scored.sort(key=lambda x: x[1], reverse=True)
    top = scored[:top_k]
    if top:
        threshold = top[0][1] * 0.2
        top = [(s, sc) for s, sc in top if sc >= threshold and sc > 0]
    return top


# ---------------------------------------------------------------------------
# Chat service
# ---------------------------------------------------------------------------
def handle_chat_message(
    db: Session,
    user_id: str,
    message: str,
    session_id: Optional[str] = None,
    api_config: Optional[dict] = None,
    case_ids: Optional[List[str]] = None,
) -> dict:
    """
    Handle chat message with hybrid retrieval.

    Uses vector similarity (70%) + BM25 (30%) to find relevant cases.
    Falls back to pure BM25 if pgvector is not available.

    If case_ids is provided, use those cases directly as context instead of retrieval.
    """
    _load_caches(db)

    # Get API config or use defaults
    if not api_config:
        api_config = {
            "llm_api_key": settings.OPENAI_API_KEY,
            "llm_api_base": settings.OPENAI_BASE_URL,
            "llm_model": settings.OPENAI_MODEL,
            "embedding_model": settings.EMBEDDING_MODEL,
        }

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

    # Check if user specified cases as context
    top_cases = []
    if case_ids:
        # Use specified cases directly as context
        print(f"[RAG] Using {len(case_ids)} specified cases as context")
        for case_id in case_ids:
            case = db.query(ClinicalCase).filter(ClinicalCase.id == case_id).first()
            if case:
                top_cases.append((case, 1.0))  # score=1.0 for specified cases
    else:
        # Check if pgvector is available
        has_vector_support = False
        try:
            from sqlalchemy import text as sa_text
            result = db.execute(sa_text("SELECT 1 FROM pg_extension WHERE extname = 'vector'"))
            has_vector_support = result.fetchone() is not None
        except Exception:
            pass

        # Generate query embedding (async) - only if vector support is available
        query_embedding = None
        if has_vector_support:
            try:
                print(f"[RAG] Generating embedding with model: {api_config.get('embedding_model')}, base: {api_config.get('llm_api_base')}")
                loop = asyncio.new_event_loop()
                asyncio.set_event_loop(loop)
                query_embedding = loop.run_until_complete(
                    EmbeddingService.generate_embedding(
                        message,
                        api_config["llm_api_key"],
                        api_config["llm_api_base"],
                        api_config["embedding_model"]
                    )
                )
                loop.close()
                if query_embedding:
                    print(f"[RAG] Embedding generated: {len(query_embedding)} dimensions")
                else:
                    print("[RAG] Embedding generation returned None")
            except Exception as e:
                print(f"[RAG] Embedding error: {e}")
                import traceback
                traceback.print_exc()
        else:
            print("[RAG] pgvector not available, using pure BM25 retrieval")

        # Hybrid retrieval: get top 2 cases
        top_cases = retrieve_cases_hybrid(
            db, message, query_embedding,
            top_k=2,
            vector_weight=settings.VECTOR_WEIGHT,
            bm25_weight=settings.BM25_WEIGHT
        )

        # Fallback to section retrieval if no cases found
        if not top_cases:
            print("[RAG] No cases found, falling back to section retrieval")
            top_sections = retrieve_sections(db, message)
            # Convert sections to cases
            case_ids_set = set()
            for section, _ in top_sections:
                case_ids_set.add(str(section.case_id))
            if case_ids_set:
                top_cases = [
                    (db.query(ClinicalCase).filter(ClinicalCase.id == cid).first(), 0.0)
                    for cid in case_ids_set
                    if db.query(ClinicalCase).filter(ClinicalCase.id == cid).first()
                ]

    # Build context from cases
    context, case_map = _build_case_context(top_cases)

    # Build multi-turn messages
    messages = _build_messages(message, context, history)

    # Call LLM
    raw_response = _call_llm(messages)

    # Parse citations and entities
    ai_text, sources, entities_mentioned = _parse_response(raw_response, case_map)

    # Get case IDs for retrieval tracking
    retrieved_ids = [s["case_id"] for s in sources]

    # Save AI message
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