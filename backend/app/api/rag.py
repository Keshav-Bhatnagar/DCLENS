import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.auth import get_current_user, verify_decision_access
from app.database import get_db
from app.models import Decision, User
from app.schemas import (
    RagAskRequest,
    RagAskResponse,
    RagCitation,
    RagPrecedentItem,
    RagPrecedentOutcome,
    RagPrecedentsResponse,
    RagQueryRequest,
    RagQueryResponse,
    RagReindexResponse,
    RagSearchResultItem,
    RagStatusResponse,
)
from app.services.rag.answer import answer_question
from app.services.rag.decision_memory import retrieve_cross_workspace_precedents
from app.services.rag.document_rag import get_document_rag_service

logger = logging.getLogger("decisionlens.api.rag")

router = APIRouter(prefix="/decisions/{decision_id}/rag", tags=["RAG & Knowledge Grounding"])
bulk_router = APIRouter(prefix="/rag", tags=["RAG & Knowledge Grounding"])


def _get_owned_decision(decision_id: int, db: Session, current_user: User) -> Decision:
    decision = db.get(Decision, decision_id)
    if not decision:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Decision {decision_id} not found",
        )
    verify_decision_access(db, decision, current_user)
    return decision


@router.post(
    "/query",
    response_model=RagQueryResponse,
    summary="Hybrid semantic + BM25 search across decision documents and meeting transcript",
)
def query_decision_documents(
    decision_id: int,
    body: RagQueryRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Search indexed decision attachments and meeting transcript using Hybrid Dense + BM25 + RRF.
    Returns top_k most relevant excerpts with scores and source attribution.
    """
    _get_owned_decision(decision_id, db, current_user)

    rag_service = get_document_rag_service()
    raw_results = rag_service.retrieve_relevant_excerpts(
        decision_id=decision_id,
        query=body.query,
        top_k=body.top_k,
    )

    items = []
    for r in raw_results:
        meta = r.get("metadata", {}) or {}
        items.append(
            RagSearchResultItem(
                id=str(r.get("id", "chunk")),
                content=r.get("content", ""),
                score=r.get("score", 0.0),
                document_name=meta.get("document_name") or "Attached Document",
                metadata=meta,
            )
        )

    return RagQueryResponse(
        decision_id=decision_id,
        query=body.query,
        count=len(items),
        results=items,
    )


@router.post(
    "/ask",
    response_model=RagAskResponse,
    summary="Ask a question and get an answer grounded in the decision's documents & transcript, with citations",
)
def ask_decision_documents(
    decision_id: int,
    body: RagAskRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    decision = _get_owned_decision(decision_id, db, current_user)
    result = answer_question(
        decision_id=decision_id,
        question=body.question,
        decision_title=decision.title or "",
        top_k=body.top_k,
        domain=decision.domain,
        db=db,
        decision=decision,
        current_user=current_user,
    )
    return RagAskResponse(
        decision_id=decision_id,
        question=body.question,
        answer=result["answer"],
        covered=result["covered"],
        citations=[RagCitation(**c) for c in result["citations"]],
        documents_used=result["documents_used"],
        documents_indexed=result["documents_indexed"],
        engine=result["engine"],
        embedding_model=result["embedding_model"],
        semantic=result["semantic"],
    )


@router.get(
    "/precedents",
    response_model=RagPrecedentsResponse,
    summary="Retrieve outcome-weighted historical decision precedents across accessible workspaces",
)
def get_cross_workspace_precedents(
    decision_id: int,
    top_k: int = Query(5, ge=1, le=10),
    query: Optional[str] = Query(None, max_length=500),
    include_same_folder: bool = Query(True),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Semantically search historical decisions across all workspaces the current user owns
    or collaborates in, boosting decisions with logged real-world outcomes and cautionary lessons.
    """
    decision = _get_owned_decision(decision_id, db, current_user)
    raw = retrieve_cross_workspace_precedents(
        decision=decision,
        db=db,
        current_user=current_user,
        query_override=query,
        top_k=top_k,
        include_same_folder=include_same_folder,
    )

    items = []
    for p in raw:
        oi = p.get("outcome_info")
        items.append(
            RagPrecedentItem(
                id=p["id"],
                title=p["title"],
                domain=p.get("domain") or "GENERAL",
                folder_id=p.get("folder_id"),
                folder_name=p.get("folder_name"),
                same_folder=bool(p.get("same_folder")),
                record_type=p.get("record_type") or "decision",
                created_at=p.get("created_at"),
                problem_statement=p.get("problem_statement") or "",
                verdict_headline=p.get("verdict_headline"),
                verdict_winner=p.get("verdict_winner"),
                verdict_summary=p.get("verdict_summary") or "",
                outcome_signal=p.get("outcome_signal") or "no_outcome_logged",
                outcome_info=RagPrecedentOutcome(**oi) if isinstance(oi, dict) else None,
                similarity_score=float(p.get("similarity_score", 0.0)),
                outcome_boost=float(p.get("outcome_boost", 0.0)),
                relevance_score=float(p.get("relevance_score", 0.0)),
            )
        )

    rag_service = get_document_rag_service()
    preferred = rag_service.embedding_engine.preferred_model_id()
    return RagPrecedentsResponse(
        decision_id=decision_id,
        count=len(items),
        embedding_model=preferred,
        semantic=rag_service.embedding_engine.is_semantic(preferred),
        precedents=items,
    )


@router.get(
    "/status",
    response_model=RagStatusResponse,
    summary="Get RAG indexing status and chunk count for a decision",
)
def get_decision_rag_status(
    decision_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _get_owned_decision(decision_id, db, current_user)
    info = get_document_rag_service().get_index_status(decision_id)
    return RagStatusResponse(
        decision_id=decision_id,
        has_indexed_documents=info["chunk_count"] > 0,
        chunk_count=info["chunk_count"],
        storage_engine=info["storage_engine"],
        document_count=info["document_count"],
        transcript_indexed=bool(info.get("transcript_indexed", False)),
        transcript_chunks=int(info.get("transcript_chunks", 0)),
        embedding_model=info["embedding_model"],
        semantic=info["semantic"],
        stale_chunks=info["stale_chunks"],
    )


@router.post(
    "/reindex",
    response_model=RagReindexResponse,
    summary="Rebuild the document and transcript index for one decision",
)
def reindex_decision_documents(
    decision_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _get_owned_decision(decision_id, db, current_user)
    rag_service = get_document_rag_service()
    chunks = rag_service.reindex_decision(decision_id, db=db)
    preferred = rag_service.embedding_engine.preferred_model_id()
    return RagReindexResponse(
        decisions_reindexed=1,
        chunk_count=chunks,
        embedding_model=preferred,
        semantic=rag_service.embedding_engine.is_semantic(preferred),
    )


@bulk_router.post(
    "/reindex",
    response_model=RagReindexResponse,
    summary="Rebuild the document and transcript index for all of your decisions",
)
def reindex_all_documents(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rag_service = get_document_rag_service()
    decision_ids = [
        row[0] for row in db.query(Decision.id).filter(Decision.owner_id == current_user.id).all()
    ]
    total_chunks = 0
    done = 0
    failed = []
    for dec_id in decision_ids:
        try:
            total_chunks += rag_service.reindex_decision(dec_id, db=db)
            done += 1
        except Exception as exc:
            logger.warning("Re-index failed for decision %s: %s", dec_id, exc)
            failed.append(dec_id)
    preferred = rag_service.embedding_engine.preferred_model_id()
    return RagReindexResponse(
        decisions_reindexed=done,
        chunk_count=total_chunks,
        embedding_model=preferred,
        semantic=rag_service.embedding_engine.is_semantic(preferred),
        failed_decision_ids=failed,
    )
