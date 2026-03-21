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
from ..services.graph_service import get_subgraph_by_names, search_similar_triples
from ..schemas.graph import SubgraphOut


# ---------------------------------------------------------------------------
# Relationship type Chinese labels (for triple text generation)
# ---------------------------------------------------------------------------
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


# Default triple similarity threshold
DEFAULT_TRIPLE_SIMILARITY_THRESHOLD = 0.7
MAX_TRIPLES_IN_CONTEXT = 20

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
        "注意：只需要回答问题并标注引用，不需要额外输出其他内容。"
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
        messages.append({"role": role, "content": msg.content})
    messages.append({"role": "user", "content": user_content})

    return messages


# ---------------------------------------------------------------------------
# Parse citations and entities from LLM response
# ---------------------------------------------------------------------------
def _parse_response(raw: str, case_map: List[dict]) -> Tuple[str, List[dict], List[str]]:
    """
    Returns (clean_content, cited_sources, entities).
    Only sources actually cited with [n] are returned.
    Entities are matched from knowledge graph, not from LLM output.
    """
    # Remove entities tag from LLM (we don't use it anymore)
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

    # Match entities from knowledge graph in the response text
    entities = _match_entities_from_graph(raw)

    return raw, sources, entities


def _match_entities_from_graph(text: str) -> List[str]:
    """
    Match entity names from knowledge graph in the given text.
    Returns list of entity names that exist in the knowledge graph.
    """
    global _entity_cache

    if not _entity_cache:
        return []

    # Sort entities by length (longer first) to match "心肌梗死" before "心肌"
    sorted_entities = sorted(_entity_cache.keys(), key=len, reverse=True)

    matched = []
    matched_set = set()
    text_lower = text.lower()

    for entity_name in sorted_entities:
        if entity_name in matched_set:
            continue
        # Case-insensitive match for better coverage
        if entity_name.lower() in text_lower or entity_name in text:
            # Verify it's not a partial match within another word
            import re
            pattern = re.escape(entity_name)
            if re.search(pattern, text):
                matched.append(entity_name)
                matched_set.add(entity_name)
                if len(matched) >= 15:  # Limit to 15 entities
                    break

    return matched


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


# ---------------------------------------------------------------------------
# Graph Reasoning
# ---------------------------------------------------------------------------
def _extract_entity_names(text: str) -> List[str]:
    """
    Extract entity names from text by matching against knowledge graph entities.
    """
    global _entity_cache

    if not _entity_cache:
        return []

    matched = []
    matched_set = set()
    sorted_entities = sorted(_entity_cache.keys(), key=len, reverse=True)

    for entity_name in sorted_entities:
        if entity_name in matched_set:
            continue
        if entity_name in text:
            matched.append(entity_name)
            matched_set.add(entity_name)
            if len(matched) >= 10:
                break

    return matched


def _get_triples_by_entity_names(
    db: Session,
    entity_names: List[str],
    limit_per_entity: int = 10,
) -> List[Tuple[GraphRelationship, GraphEntity, GraphEntity, float]]:
    """
    Get all triples related to the given entity names directly from the graph.
    """
    from sqlalchemy import or_
    from ..models.knowledge_graph import GraphEntity as GE, GraphRelationship as GR

    if not entity_names:
        return []

    entities = db.query(GE).filter(GE.name.in_(entity_names)).all()
    entity_ids = [str(e.id) for e in entities]
    entity_map = {str(e.id): e for e in entities}

    if not entity_ids:
        return []

    rels = db.query(GR).filter(
        or_(
            GR.source_id.in_(entity_ids),
            GR.target_id.in_(entity_ids)
        )
    ).limit(len(entity_ids) * limit_per_entity).all()

    triples = []
    seen = set()

    for rel in rels:
        key = f"{rel.source_id}-{rel.target_id}-{rel.rel_type}"
        if key in seen:
            continue
        seen.add(key)

        source = entity_map.get(str(rel.source_id)) or db.query(GE).filter(GE.id == rel.source_id).first()
        target = entity_map.get(str(rel.target_id)) or db.query(GE).filter(GE.id == rel.target_id).first()

        if source and target:
            if str(source.id) in entity_ids and str(target.id) in entity_ids:
                sim = 1.0
            else:
                sim = 0.95
            triples.append((rel, source, target, sim))

    return triples


def _rewrite_accumulated_query(
    current_message: str,
    accumulated_query: str,
    api_config: dict,
) -> str:
    """
    使用 LLM 改写累积问题，使其更适合知识图谱检索。

    改写目标：
    1. 将代词（它、这个等）替换为具体实体名
    2. 总结多轮问题的核心意图
    3. 合并重复的查询意图
    4. 保持查询的语义完整性

    Args:
        current_message: 当前用户问题
        accumulated_query: 累积的问题文本
        api_config: API 配置

    Returns:
        改写后的查询文本
    """
    prompt = f"""你是一个医学知识图谱查询助手。用户正在进行多轮对话，以下是对话中累积的问题：

【累积问题】
{accumulated_query}

【当前问题】
{current_message}

请将累积问题改写为一个更适合知识图谱检索的查询。要求：
1. 将代词（它、这个、该疾病等）替换为具体的实体名称
2. 合并重复的查询意图
3. 提取核心医学概念和关系
4. 输出一个简洁、明确的查询语句

注意：只输出改写后的查询语句，不要输出其他内容。

改写后的查询："""

    try:
        headers = {
            "Authorization": f"Bearer {api_config.get('llm_api_key', settings.OPENAI_API_KEY)}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": api_config.get('llm_model', settings.OPENAI_MODEL),
            "messages": [{"role": "user", "content": prompt}],
            "temperature": 0.3,
            "max_tokens": 200,
        }
        with httpx.Client(timeout=30) as client:
            resp = client.post(
                f"{api_config.get('llm_api_base', settings.OPENAI_BASE_URL)}/chat/completions",
                headers=headers,
                json=payload,
            )
            resp.raise_for_status()
            rewritten = resp.json()["choices"][0]["message"]["content"].strip()
            return rewritten
    except Exception as e:
        print(f"[GraphReasoning] Query rewrite error: {e}")
        return accumulated_query


def handle_graph_reasoning(
    db: Session,
    user_id: str,
    message: str,
    session_id: Optional[str] = None,
    hops: int = 1,
    api_config: Optional[dict] = None,
    similarity_threshold: Optional[float] = None,
    accumulated_query: Optional[str] = None,
) -> dict:
    """
    图谱推理主流程 (重构版 - 语义相似度检索):

    1. 生成问题的 embedding（使用累积查询文本或当前问题）
    2. 语义检索相似三元组 (>= threshold)
    3. 构建三元组上下文 prompt
    4. LLM 回答
    5. 返回回答 + 关键三元组

    Args:
        db: Database session
        user_id: User ID
        message: User message
        session_id: Optional chat session ID
        hops: Number of hops for graph expansion (not used in new implementation)
        api_config: Optional API configuration
        similarity_threshold: Similarity threshold for triple filtering (0.5-0.9)
        accumulated_query: 累积查询文本（拼接历史问题），用于更全面的三元组检索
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

    # Use provided threshold or default
    threshold = similarity_threshold or DEFAULT_TRIPLE_SIMILARITY_THRESHOLD
    threshold = max(0.5, min(0.9, threshold))  # Clamp to valid range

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

    # Load conversation history
    history = db.query(ChatMessage).filter(
        ChatMessage.session_id == session.id,
    ).order_by(ChatMessage.created_at).all()

    # Save user message
    user_msg = ChatMessage(session_id=session.id, role="user", content=message)
    db.add(user_msg)
    db.flush()

    # ============================================================
    # Step 1: 用当前问题检索三元组
    # ============================================================
    all_triples = []  # (rel, source, target, similarity) tuples
    seen_triple_keys = set()

    def add_triples(new_triples: List):
        """Add triples to all_triples, avoiding duplicates."""
        for rel, source, target, sim in new_triples:
            key = f"{source.id}-{target.id}-{rel.rel_type}"
            if key not in seen_triple_keys:
                seen_triple_keys.add(key)
                all_triples.append((rel, source, target, sim))

    # 1a. 实体直接匹配
    entity_names = _extract_entity_names(message)
    print(f"[GraphReasoning] Step 1a: Extracted entities: {entity_names}")

    if entity_names:
        direct_triples = _get_triples_by_entity_names(db, entity_names, limit_per_entity=10)
        print(f"[GraphReasoning] Found {len(direct_triples)} triples by entity match")
        add_triples(direct_triples)

    # 1b. Embedding 检索（当前问题）
    query_embedding = None
    try:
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
    except Exception as e:
        print(f"[GraphReasoning] Embedding error: {e}")

    if query_embedding:
        embedding_triples = search_similar_triples(query_embedding, db, threshold=threshold, top_k=15)
        print(f"[GraphReasoning] Step 1b: Found {len(embedding_triples)} triples by embedding (threshold={threshold})")
        add_triples(embedding_triples)

    print(f"[GraphReasoning] After Step 1: {len(all_triples)} total triples")

    # ============================================================
    # Step 2: 如果结果不足，调用 LLM 改写累积问题后再检索
    # ============================================================
    MIN_TRIPLES_THRESHOLD = 3

    if len(all_triples) < MIN_TRIPLES_THRESHOLD and accumulated_query and len(accumulated_query) > len(message):
        print(f"[GraphReasoning] Step 2: Results insufficient ({len(all_triples)} < {MIN_TRIPLES_THRESHOLD}), rewriting query...")

        rewritten_query = _rewrite_accumulated_query(message, accumulated_query, api_config)
        print(f"[GraphReasoning] Rewritten query: {rewritten_query}")

        if rewritten_query and rewritten_query != message:
            # 实体匹配
            rewritten_entities = _extract_entity_names(rewritten_query)
            if rewritten_entities:
                rewritten_direct = _get_triples_by_entity_names(db, rewritten_entities, limit_per_entity=10)
                print(f"[GraphReasoning] Found {len(rewritten_direct)} triples by rewritten entity match")
                add_triples(rewritten_direct)

            # Embedding 检索
            try:
                loop = asyncio.new_event_loop()
                asyncio.set_event_loop(loop)
                rewritten_embedding = loop.run_until_complete(
                    EmbeddingService.generate_embedding(
                        rewritten_query,
                        api_config["llm_api_key"],
                        api_config["llm_api_base"],
                        api_config["embedding_model"]
                    )
                )
                loop.close()

                if rewritten_embedding:
                    rewritten_triples = search_similar_triples(rewritten_embedding, db, threshold=threshold, top_k=15)
                    print(f"[GraphReasoning] Found {len(rewritten_triples)} triples by rewritten embedding")
                    add_triples(rewritten_triples)
            except Exception as e:
                print(f"[GraphReasoning] Rewritten embedding error: {e}")

            print(f"[GraphReasoning] After Step 2: {len(all_triples)} total triples")

    # 按相似度排序并限制数量
    all_triples.sort(key=lambda x: x[3], reverse=True)
    all_triples = all_triples[:MAX_TRIPLES_IN_CONTEXT]

    # Build key_triples for response (with both English and Chinese relation types)
    key_triples = []
    for rel, source, target, similarity in all_triples:
        rel_label = REL_TYPE_LABELS.get(rel.rel_type, rel.rel_type)
        key_triples.append({
            "source": source.name,
            "relation": rel_label,  # 中文标签
            "relation_type": rel.rel_type,  # 英文关系类型（用于边匹配）
            "target": target.name,
            "similarity": round(similarity, 3),
        })

    # Step 3: Build triple context for LLM
    triple_context = _build_triple_context(all_triples)

    # Step 4: Build messages and call LLM
    messages = _build_graph_reasoning_messages(message, triple_context, history)
    raw_response = _call_llm_with_config(messages, api_config)

    # Step 5: Parse response
    ai_text, entities_mentioned = _parse_graph_reasoning_response(raw_response)

    # Build graph data for visualization (optional - for backward compatibility)
    # 从问题文本和三元组中提取实体名称作为种子实体
    question_entities = _extract_entity_names(message)  # 从问题中提取实体
    triple_entities = set()
    for triple in key_triples[:10]:  # 使用更多三元组的实体
        triple_entities.add(triple["source"])
        triple_entities.add(triple["target"])
    # 合并问题实体和三元组实体，优先使用问题中的实体
    extracted_entities = list(dict.fromkeys(question_entities + list(triple_entities)))[:10]
    graph_data = None

    if extracted_entities:
        subgraph = get_subgraph_by_names(db, extracted_entities, hops=1)
        key_node_names = set()  # 使用实体名称作为 ID
        key_edge_ids = set()  # 关键边ID集合

        # Mark nodes from key triples
        for triple in key_triples[:10]:  # 使用更多三元组
            for entity_name in [triple["source"], triple["target"]]:
                key_node_names.add(entity_name)

            # 标记关键边 (使用英文关系类型，与 edges 格式一致)
            rel_type = triple.get("relation_type", triple["relation"])
            key_edge_ids.add(f"{triple['source']}-{triple['target']}-{rel_type}")

        # 创建节点 ID 到名称的映射
        node_id_to_name = {n.id: n.name for n in subgraph.nodes}

        graph_data = {
            "nodes": [
                {
                    "id": n.name,  # 使用实体名称作为 ID，与前端一致
                    "name": n.name,
                    "entity_type": n.entity_type,
                    "mention_count": n.mention_count,
                    "is_key": n.name in key_node_names,
                }
                for n in subgraph.nodes
            ],
            "edges": [
                {
                    "source": node_id_to_name.get(e.source, e.source),  # 转换为实体名称
                    "target": node_id_to_name.get(e.target, e.target),  # 转换为实体名称
                    "relationship": e.relationship,
                    "weight": e.weight,
                }
                for e in subgraph.edges
            ],
            "extracted_entities": extracted_entities,
            "key_node_ids": list(key_node_names),  # 返回实体名称列表
            "key_edge_ids": list(key_edge_ids),  # 返回实体名称格式的边ID
            "used_triples": key_triples[:10],  # Limit for backward compatibility
        }

    # Save AI message
    ai_msg = ChatMessage(
        session_id=session.id,
        role="ai",
        content=ai_text,
        sources=[],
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
        "sources": [],
        "entities_mentioned": entities_mentioned,
        "graph_data": graph_data,
        "key_triples": key_triples,
        "triple_count": len(key_triples),
        "threshold_used": threshold,
        "created_at": ai_msg.created_at,
    }


def _build_triple_context(
    similar_triples: List[Tuple],
) -> str:
    """
    Build context string from similar triples for LLM prompt.
    不使用编号，让知识更自然地呈现。
    """
    if not similar_triples:
        return "未找到相关知识。"

    lines = ["以下是相关知识要点：", ""]

    for rel, source, target, similarity in similar_triples:
        rel_label = REL_TYPE_LABELS.get(rel.rel_type, rel.rel_type)
        # 更自然的表述方式
        line = f"• {source.name}的{rel_label}包括：{target.name}"
        if rel.evidence_text:
            evidence = rel.evidence_text[:80] + "..." if len(rel.evidence_text) > 80 else rel.evidence_text
            line += f"（{evidence}）"
        lines.append(line)

    return "\n".join(lines)


def _build_graph_reasoning_messages(
    query: str,
    triple_context: str,
    history: List[ChatMessage],
) -> List[dict]:
    """
    Build messages for graph reasoning mode.
    让回答自然流畅，不显示引用来源。
    """
    system_prompt = """你是阜外深圳医院临床AI助手，专业、亲切、可靠。

回答要求：
1. 将知识要点自然融入回答中，不要标注"根据三元组"、"参考知识"等
2. 用通俗易懂的语言解释医学概念
3. 回答要完整、有条理，可以适当展开说明
4. 如果知识不足，可以用常识补充，但不要特别说明
5. 语气自然，像一位专业的医生在解答患者疑问

记住：用户看不到知识来源，你的回答要像是自己掌握的知识一样自然流畅。"""

    user_content = (
        f"相关知识：\n{triple_context}\n\n"
        f"问题：{query}\n\n"
        f"请回答："
    )

    messages: List[dict] = [{"role": "system", "content": system_prompt}]
    for msg in history[-12:]:
        role = "assistant" if msg.role == "ai" else "user"
        messages.append({"role": role, "content": msg.content})
    messages.append({"role": "user", "content": user_content})

    return messages


def _call_llm_with_config(messages: List[dict], api_config: dict) -> str:
    """使用指定配置调用 LLM"""
    try:
        headers = {
            "Authorization": f"Bearer {api_config.get('llm_api_key', settings.OPENAI_API_KEY)}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": api_config.get('llm_model', settings.OPENAI_MODEL),
            "messages": messages,
            "temperature": 0.3,
            "max_tokens": 1500,
        }
        with httpx.Client(timeout=60) as client:
            resp = client.post(
                f"{api_config.get('llm_api_base', settings.OPENAI_BASE_URL)}/chat/completions",
                headers=headers,
                json=payload,
            )
            resp.raise_for_status()
            return resp.json()["choices"][0]["message"]["content"]
    except Exception as e:
        return f"AI服务暂时不可用: {str(e)}"


def _parse_graph_reasoning_response(raw: str) -> Tuple[str, List[str]]:
    """
    Parse graph reasoning response.

    Returns:
        (clean_text, entities)
    """
    # Remove any special markers
    clean_text = re.sub(r'\[推理路径\][\s\S]*?(?:```|$)', '', raw).strip()

    # Match entities from knowledge graph
    entities = _match_entities_from_graph(clean_text)

    return clean_text, entities