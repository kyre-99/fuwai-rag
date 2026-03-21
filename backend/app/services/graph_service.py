from typing import Optional, List, Tuple
from uuid import UUID
from datetime import datetime
from sqlalchemy.orm import Session
from sqlalchemy import func, text

from ..models.knowledge_graph import GraphEntity, GraphRelationship
from ..schemas.graph import GraphNode, GraphEdge, SubgraphOut


def search_similar_triples(
    query_embedding: List[float],
    db: Session,
    threshold: float = 0.7,
    top_k: int = 20,
) -> List[Tuple[GraphRelationship, GraphEntity, GraphEntity, float]]:
    """
    Search for similar triples using vector similarity.

    Args:
        query_embedding: Query embedding vector
        db: Database session
        threshold: Similarity threshold (0-1). Only return triples with similarity >= threshold
        top_k: Maximum number of results to return

    Returns:
        List of (GraphRelationship, source_entity, target_entity, similarity) tuples
    """
    if not query_embedding:
        return []

    # Convert embedding to string format for SQL
    embedding_str = "[" + ",".join(str(x) for x in query_embedding) + "]"

    # Use cosine distance operator (<=>) and convert to similarity (1 - distance)
    # Note: We embed the vector literal directly because pgvector requires specific syntax
    sql = text(f"""
        SELECT
            r.id, r.source_id, r.target_id, r.rel_type, r.weight, r.evidence_text,
            1 - (r.embedding <=> '{embedding_str}'::vector) as similarity
        FROM graph_relationships r
        WHERE r.embedding IS NOT NULL
          AND 1 - (r.embedding <=> '{embedding_str}'::vector) >= {threshold}
        ORDER BY r.embedding <=> '{embedding_str}'::vector
        LIMIT {top_k}
    """)

    try:
        result = db.execute(sql)
        rows = result.fetchall()
    except Exception as e:
        print(f"[search_similar_triples] SQL error: {e}")
        return []

    # Build results with entity lookups
    triples = []
    entity_cache = {}

    for row in rows:
        rel_id = row[0]
        source_id = row[1]
        target_id = row[2]
        similarity = row[6]

        # Get source entity
        if source_id not in entity_cache:
            entity_cache[source_id] = db.query(GraphEntity).filter(GraphEntity.id == source_id).first()
        source = entity_cache.get(source_id)

        # Get target entity
        if target_id not in entity_cache:
            entity_cache[target_id] = db.query(GraphEntity).filter(GraphEntity.id == target_id).first()
        target = entity_cache.get(target_id)

        if source and target:
            # Get the relationship object
            rel = db.query(GraphRelationship).filter(GraphRelationship.id == rel_id).first()
            if rel:
                triples.append((rel, source, target, similarity))

    return triples


def list_entities(
    db: Session,
    entity_type: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
) -> Tuple[List[GraphEntity], int]:
    q = db.query(GraphEntity)
    if entity_type:
        q = q.filter(GraphEntity.entity_type == entity_type)
    if search:
        q = q.filter(GraphEntity.name.ilike(f"%{search}%"))
    total = q.count()
    entities = q.order_by(GraphEntity.mention_count.desc()).offset(offset).limit(limit).all()
    return entities, total


def get_entity(db: Session, entity_id: str) -> GraphEntity:
    from fastapi import HTTPException
    entity = db.query(GraphEntity).filter(GraphEntity.id == entity_id).first()
    if not entity:
        raise HTTPException(status_code=404, detail="Entity not found")
    return entity


def get_neighbors_subgraph(
    db: Session,
    entity_id: str,
    hops: int = 1,
    limit: int = 20,
) -> SubgraphOut:
    from fastapi import HTTPException
    center = db.query(GraphEntity).filter(GraphEntity.id == entity_id).first()
    if not center:
        raise HTTPException(status_code=404, detail="Entity not found")

    visited_ids = {str(center.id)}
    nodes = {str(center.id): center}
    edges_set = set()
    edge_list = []

    current_frontier = [str(center.id)]
    for _ in range(hops):
        next_frontier = []
        for node_id in current_frontier:
            rels = db.query(GraphRelationship).filter(
                (GraphRelationship.source_id == node_id) |
                (GraphRelationship.target_id == node_id)
            ).limit(limit).all()
            for rel in rels:
                src_id = str(rel.source_id)
                tgt_id = str(rel.target_id)
                edge_key = f"{src_id}-{tgt_id}-{rel.rel_type}"
                if edge_key not in edges_set:
                    edges_set.add(edge_key)
                    edge_list.append(rel)
                for nbr_id in [src_id, tgt_id]:
                    if nbr_id not in visited_ids:
                        visited_ids.add(nbr_id)
                        next_frontier.append(nbr_id)
                        nbr = db.query(GraphEntity).filter(GraphEntity.id == nbr_id).first()
                        if nbr:
                            nodes[nbr_id] = nbr
        current_frontier = next_frontier

    graph_nodes = [
        GraphNode(id=str(e.id), name=e.name, entity_type=e.entity_type, mention_count=e.mention_count)
        for e in nodes.values()
    ]
    graph_edges = [
        GraphEdge(
            source=str(r.source_id),
            target=str(r.target_id),
            relationship=r.rel_type,
            weight=r.weight,
        )
        for r in edge_list
    ]
    return SubgraphOut(nodes=graph_nodes, edges=graph_edges)


def get_subgraph_by_names(
    db: Session,
    entity_names: List[str],
    hops: int = 1,
) -> SubgraphOut:
    seed_entities = db.query(GraphEntity).filter(GraphEntity.name.in_(entity_names)).all()
    if not seed_entities:
        return SubgraphOut(nodes=[], edges=[])

    visited_ids = {str(e.id) for e in seed_entities}
    nodes = {str(e.id): e for e in seed_entities}
    edges_set = set()
    edge_list = []

    current_frontier = list(visited_ids)
    for _ in range(hops):
        next_frontier = []
        for node_id in current_frontier:
            rels = db.query(GraphRelationship).filter(
                (GraphRelationship.source_id == node_id) |
                (GraphRelationship.target_id == node_id)
            ).limit(30).all()
            for rel in rels:
                src_id = str(rel.source_id)
                tgt_id = str(rel.target_id)
                edge_key = f"{src_id}-{tgt_id}-{rel.rel_type}"
                if edge_key not in edges_set:
                    edges_set.add(edge_key)
                    edge_list.append(rel)
                for nbr_id in [src_id, tgt_id]:
                    if nbr_id not in visited_ids:
                        visited_ids.add(nbr_id)
                        next_frontier.append(nbr_id)
                        nbr = db.query(GraphEntity).filter(GraphEntity.id == nbr_id).first()
                        if nbr:
                            nodes[nbr_id] = nbr
        current_frontier = next_frontier

    graph_nodes = [
        GraphNode(id=str(e.id), name=e.name, entity_type=e.entity_type, mention_count=e.mention_count)
        for e in nodes.values()
    ]
    graph_edges = [
        GraphEdge(source=str(r.source_id), target=str(r.target_id),
                  relationship=r.rel_type, weight=r.weight)
        for r in edge_list
    ]
    return SubgraphOut(nodes=graph_nodes, edges=graph_edges)
