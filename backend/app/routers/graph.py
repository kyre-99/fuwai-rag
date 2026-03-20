from typing import Optional, List
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..core.dependencies import get_db
from ..models.knowledge_graph import GraphEntity, GraphRelationship
from ..schemas.graph import EntityOut, EntityDetailOut, RelationshipOut, SubgraphOut, EntitiesListResponse
from ..services.graph_service import (
    list_entities, get_entity, get_neighbors_subgraph, get_subgraph_by_names
)

router = APIRouter()


@router.get("/entities", response_model=EntitiesListResponse)
def get_entities(
    entity_type: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    entities, total = list_entities(db, entity_type, search, limit, offset)
    return EntitiesListResponse(
        entities=[EntityOut.model_validate(e) for e in entities],
        total=total,
    )


@router.get("/entity/{entity_id}", response_model=EntityDetailOut)
def get_entity_detail(entity_id: str, db: Session = Depends(get_db)):
    entity = get_entity(db, entity_id)
    rels = []
    for r in entity.source_relationships + entity.target_relationships:
        rels.append(RelationshipOut(
            id=r.id,
            source_id=r.source_id,
            target_id=r.target_id,
            source_name=r.source.name if r.source else None,
            target_name=r.target.name if r.target else None,
            relationship=r.rel_type,
            weight=r.weight,
            evidence_text=r.evidence_text,
        ))
    return EntityDetailOut(
        id=entity.id,
        name=entity.name,
        entity_type=entity.entity_type,
        description=entity.description,
        mention_count=entity.mention_count,
        relationships=rels,
    )


@router.get("/neighbors", response_model=SubgraphOut)
def get_neighbors(
    entity_id: str = Query(...),
    hops: int = Query(1, ge=1, le=3),
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    return get_neighbors_subgraph(db, entity_id, hops, limit)


@router.get("/subgraph", response_model=SubgraphOut)
def get_subgraph(
    entity_names: str = Query(..., description="Comma-separated entity names"),
    hops: int = Query(1, ge=1, le=2),
    db: Session = Depends(get_db),
):
    names = [n.strip() for n in entity_names.split(",") if n.strip()]
    return get_subgraph_by_names(db, names, hops)
