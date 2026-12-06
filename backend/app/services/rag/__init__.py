"""
DecisionLens RAG (Retrieval-Augmented Generation) Subsystem.
Provides modular, three-tier vector + BM25/RRF retrieval:
1. Document & Transcript RAG: Private uploaded documents + full meeting transcripts (BYOC).
2. Dynamic Multi-Domain RAG: Multi-label domain routing, jurisdiction filtering,
   tenant-scoped custom workspace playbooks, outcome-promoted rules, and optional live web refresh.
3. Cross-Workspace Decision Memory RAG: Tenant-scoped, outcome-weighted organizational precedents & post-mortems.
"""

from app.services.rag.chunking import TextChunker, TextChunk
from app.services.rag.embeddings import EmbeddingEngine, get_embedding_engine
from app.services.rag.vector_store import (
    InMemoryVectorStore,
    bm25_scores,
    fuse_hybrid_bm25_rrf,
    get_vector_store,
)
from app.services.rag.router import (
    DomainRouter,
    DomainType,
    classify_decision_domain,
    classify_multi_domain,
    detect_jurisdictions,
    detect_volatility_signals,
)
from app.services.rag.domain_rag import (
    DomainRAGService,
    format_domain_knowledge_for_prompt,
    get_domain_rag_service,
)
from app.services.rag.document_rag import DocumentRAGService, get_document_rag_service
from app.services.rag.decision_memory import (
    format_decision_memory_for_prompt,
    retrieve_cross_workspace_precedents,
)

__all__ = [
    "TextChunker",
    "TextChunk",
    "EmbeddingEngine",
    "get_embedding_engine",
    "InMemoryVectorStore",
    "bm25_scores",
    "fuse_hybrid_bm25_rrf",
    "get_vector_store",
    "DomainRouter",
    "DomainType",
    "classify_decision_domain",
    "classify_multi_domain",
    "detect_jurisdictions",
    "detect_volatility_signals",
    "DomainRAGService",
    "format_domain_knowledge_for_prompt",
    "get_domain_rag_service",
    "DocumentRAGService",
    "get_document_rag_service",
    "retrieve_cross_workspace_precedents",
    "format_decision_memory_for_prompt",
]
