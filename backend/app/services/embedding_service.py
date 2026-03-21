"""Service for generating embeddings and vector similarity search."""
import httpx
import requests
from typing import List, Optional, Tuple
from sqlalchemy.orm import Session
from sqlalchemy import text

from ..config import settings
from ..models.case import ClinicalCase


class EmbeddingService:
    """Service for generating embeddings and vector similarity search."""

    DEFAULT_EMBEDDING_MODEL = "text-embedding-3-small"
    EMBEDDING_DIMENSION = 1536

    @staticmethod
    def generate_embedding_sync(
        text: str,
        api_key: str,
        api_base: str,
        model: str = None
    ) -> Optional[List[float]]:
        """
        Synchronous version: Call OpenAI embedding API to generate vector embedding.
        """
        if not text or not text.strip():
            return None

        embedding_model = model or EmbeddingService.DEFAULT_EMBEDDING_MODEL

        try:
            response = requests.post(
                f"{api_base}/embeddings",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json"
                },
                json={
                    "model": embedding_model,
                    "input": text[:8000],
                    "dimensions": EmbeddingService.EMBEDDING_DIMENSION
                },
                timeout=60,
                verify=False
            )

            if response.status_code != 200:
                print(f"[Embedding] API error: {response.status_code} - {response.text[:200]}")
                return None

            result = response.json()
            return result["data"][0]["embedding"]

        except Exception as e:
            print(f"[Embedding] Error: {e}")
            import traceback
            traceback.print_exc()
            return None

    @staticmethod
    async def generate_embedding(
        text: str,
        api_key: str,
        api_base: str,
        model: str = None
    ) -> Optional[List[float]]:
        """
        Call OpenAI embedding API to generate vector embedding.
        Uses synchronous requests internally for reliability.
        """
        return EmbeddingService.generate_embedding_sync(text, api_key, api_base, model)

    @staticmethod
    def prepare_embedding_content(case: ClinicalCase) -> str:
        """
        Prepare text content for embedding by combining key fields.

        Combines: chief_complaint + diseases + key_treatments + key_findings + learning_points

        Args:
            case: ClinicalCase instance

        Returns:
            Combined text for embedding
        """
        parts = []

        if case.chief_complaint:
            parts.append(f"主诉: {case.chief_complaint}")

        if case.diseases:
            parts.append(f"诊断: {', '.join(case.diseases)}")

        if case.key_treatments:
            parts.append(f"治疗: {', '.join(case.key_treatments)}")

        if case.key_findings:
            parts.append(f"关键发现: {case.key_findings}")

        if case.learning_points:
            parts.append(f"学习要点: {case.learning_points}")

        return "\n".join(parts)

    @staticmethod
    def search_similar_cases(
        query_embedding: List[float],
        db: Session,
        top_k: int = 10,
        exclude_ids: Optional[List[str]] = None
    ) -> List[Tuple[ClinicalCase, float]]:
        """
        Search for similar cases using cosine similarity.

        Uses pgvector's <=> operator for cosine distance (1 - cosine_similarity).
        Returns cases ordered by similarity (highest first).

        Args:
            query_embedding: Query vector
            db: Database session
            top_k: Number of results to return
            exclude_ids: Optional list of case IDs to exclude

        Returns:
            List of (ClinicalCase, similarity_score) tuples
        """
        if not query_embedding:
            return []

        # Convert embedding to string format for SQL
        embedding_str = "[" + ",".join(str(x) for x in query_embedding) + "]"

        # Build query with optional exclusions
        exclude_clause = ""
        if exclude_ids:
            ids_str = ",".join(f"'{id}'" for id in exclude_ids)
            exclude_clause = f"AND id NOT IN ({ids_str})"

        # Use cosine distance operator (<=>) and convert to similarity (1 - distance)
        # Note: We embed the vector literal directly because pgvector requires specific syntax
        sql = text(f"""
            SELECT id, 1 - (embedding <=> '{embedding_str}'::vector) as similarity
            FROM clinical_cases
            WHERE embedding IS NOT NULL
            {exclude_clause}
            ORDER BY embedding <=> '{embedding_str}'::vector
            LIMIT {top_k}
        """)

        result = db.execute(sql)
        rows = result.fetchall()

        # Fetch cases by IDs
        case_ids = [row[0] for row in rows]
        similarities = {str(row[0]): row[1] for row in rows}

        if not case_ids:
            return []

        cases = db.query(ClinicalCase).filter(ClinicalCase.id.in_(case_ids)).all()
        case_map = {str(c.id): c for c in cases}

        # Return in order of similarity
        results = []
        for case_id in case_ids:
            case = case_map.get(str(case_id))
            if case:
                results.append((case, similarities[str(case_id)]))

        return results

    @staticmethod
    async def generate_case_embedding(
        case: ClinicalCase,
        api_key: str,
        api_base: str,
        model: str = None
    ) -> Optional[List[float]]:
        """
        Generate embedding for a clinical case.

        Args:
            case: ClinicalCase instance
            api_key: OpenAI API key
            api_base: OpenAI API base URL
            model: Embedding model to use

        Returns:
            Embedding vector or None
        """
        content = EmbeddingService.prepare_embedding_content(case)
        if not content.strip():
            # Fall back to raw markdown if no extracted fields
            content = case.raw_markdown[:2000] if case.raw_markdown else ""

        return await EmbeddingService.generate_embedding(content, api_key, api_base, model)