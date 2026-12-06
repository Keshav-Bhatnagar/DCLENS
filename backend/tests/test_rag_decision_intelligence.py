"""
Comprehensive tests for DecisionLens upgraded RAG Decision Intelligence:
1. Native Gemini REST embeddings (gemini-embedding-2) + header-based auth + fallback
2. Heading-aware & table-safe chunking
3. Okapi BM25 + Dense Cosine + Reciprocal Rank Fusion (RRF) hybrid search
4. Full meeting transcript indexing + auto-reindexing on transcript edits + multi-query retrieval
5. Cross-workspace outcome-weighted Decision Memory RAG + strict tenant isolation
6. Evidence-aware gap grounding, per-option synthesis RAG, and deep-transcript Decision Q&A
"""

from types import SimpleNamespace
from typing import Any, Dict, List

import pytest
from sqlalchemy.orm import Session

from app.auth import create_token, hash_password
from app.config import settings
from app.models import Attachment, Decision, DecisionOutcome, Folder, User
from app.services.decision_qa import _build_decision_context
from app.services.gaps import build_evidence_and_memory_block
from app.services.rag.chunking import TextChunker
from app.services.rag.decision_memory import (
    format_decision_memory_for_prompt,
    retrieve_cross_workspace_precedents,
)
from app.services.rag.document_rag import DocumentRAGService, get_document_rag_service
from app.services.rag.embeddings import EmbeddingEngine
from app.services.rag.vector_store import InMemoryVectorStore, bm25_scores, fuse_hybrid_bm25_rrf
from app.services.recommendation import _build_synthesis_rag_queries, generate_mock_synthesis


def _auth(user: dict) -> dict:
    return {"Authorization": f"Bearer {user['token']}"}


# ---------------------------------------------------------------------------
# 1. Native Gemini Embeddings (gemini-embedding-2)
# ---------------------------------------------------------------------------
def test_gemini_embeddings_auto_selection_and_header_auth(monkeypatch):
    captured: Dict[str, Any] = {}

    class FakeResponse:
        status_code = 200
        text = "ok"

        def json(self):
            return {
                "embeddings": [
                    {"values": [1.0, 0.0, 0.0, 0.0]},
                    {"values": [0.0, 1.0, 0.0, 0.0]},
                ]
            }

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, url, headers=None, json=None):
            captured["url"] = url
            captured["headers"] = headers or {}
            captured["json"] = json
            return FakeResponse()

    monkeypatch.setattr(settings, "embedding_provider", "auto")
    monkeypatch.setattr(settings, "azure_openai_embedding_deployment", "")
    monkeypatch.setattr(settings, "gemini_api_key", "test-gemini-secret-key")
    monkeypatch.setattr(settings, "gemini_embedding_model", "gemini-embedding-2")
    monkeypatch.setattr("app.services.rag.embeddings.httpx.Client", FakeClient)

    eng = EmbeddingEngine(dimension=4)
    assert eng._remote_provider() == "gemini"
    assert eng.remote_model_id == "gemini:gemini-embedding-2@4"

    vecs, model_id = eng.encode_batch_with_model(
        ["PostgreSQL connection pool limit", "Redis cluster failover latency"],
        task_type="RETRIEVAL_DOCUMENT",
    )
    assert model_id == "gemini:gemini-embedding-2@4"
    assert len(vecs) == 2
    assert "gemini-embedding-2:batchEmbedContents" in captured["url"]
    # Security check: API key must be in header, never leaked into URL query string
    assert "test-gemini-secret-key" not in captured["url"]
    assert captured["headers"].get("x-goog-api-key") == "test-gemini-secret-key"
    assert captured["json"]["requests"][0]["outputDimensionality"] == 4
    assert captured["json"]["requests"][0]["taskType"] == "RETRIEVAL_DOCUMENT"


def test_gemini_embeddings_failure_falls_back_cleanly(monkeypatch):
    class FailingClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, url, headers=None, json=None):
            raise RuntimeError("Upstream 503 unavailable")

    monkeypatch.setattr(settings, "embedding_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "test-gemini-key")
    monkeypatch.setattr(settings, "gemini_embedding_model", "gemini-embedding-2")
    monkeypatch.setattr("app.services.rag.embeddings.httpx.Client", FailingClient)

    eng = EmbeddingEngine(dimension=16)
    vecs, model_id = eng.encode_batch_with_model(["budget forecast"])
    assert model_id == "local-hash@16"
    assert len(vecs) == 1 and len(vecs[0]) == 16
    assert eng.last_error is not None


# ---------------------------------------------------------------------------
# 2. Heading-Aware & Table-Safe Chunking
# ---------------------------------------------------------------------------
def test_heading_aware_and_table_safe_chunking():
    chunker = TextChunker(chunk_size=180, chunk_overlap=30, min_chunk_size=40)
    doc = (
        "## Pricing & SLA Terms\n\n"
        "The vendor commits to 99.95% monthly uptime across primary regions. "
        "Any breach below 99.9% triggers a 15% service credit on the monthly invoice. "
        "Annual renewal increases are strictly capped at 4% year over year.\n\n"
        "## Vendor Cost Comparison\n\n"
        "| Vendor | Annual Cost | Notice Period |\n"
        "| --- | --- | --- |\n"
        "| AlphaCloud | $42,000 | 30 days |\n"
        "| BetaInfra | $58,000 | 90 days |\n"
        "| GammaHost | $39,500 | 60 days |\n"
    )
    chunks = chunker.split_text(doc, document_id="contract")
    assert len(chunks) >= 2
    assert any(c.metadata.get("section_heading") == "Pricing & SLA Terms" for c in chunks)
    table_chunks = [c for c in chunks if c.metadata.get("has_table")]
    assert table_chunks, "Expected Markdown table chunk to be flagged with has_table=True"
    for tc in table_chunks:
        assert "| Vendor | Annual Cost | Notice Period |" in tc.content


# ---------------------------------------------------------------------------
# 3. BM25 + Dense Cosine + RRF Hybrid Search
# ---------------------------------------------------------------------------
def test_bm25_rrf_prioritizes_exact_clauses_and_numbers():
    contents = [
        "General discussion of software licensing terms and procurement strategy.",
        "Clause 14.2 specifies a 60-day termination notice and $18,000 early exit cap.",
        "Team notes about quarterly vendor alignment and stakeholder onboarding.",
    ]
    bm = bm25_scores("Clause 14.2 $18,000 termination notice", contents)
    assert bm[1] > bm[0] and bm[1] > bm[2]

    fused = fuse_hybrid_bm25_rrf([0.42, 0.40, 0.41], bm)
    assert fused[1] > fused[0] and fused[1] > fused[2]

    store = InMemoryVectorStore(embedding_engine=EmbeddingEngine(dimension=64, use_remote=False))
    store.add_texts("hybrid_col", contents, ids=["d0", "d1", "d2"])
    hits = store.similarity_search("hybrid_col", "Clause 14.2 $18,000 exit cap", top_k=1)
    assert hits and hits[0]["id"] == "d1"


# ---------------------------------------------------------------------------
# 4. Full Transcript Indexing + Multi-Query Retrieval + Auto-Reindex Hook
# ---------------------------------------------------------------------------
def test_full_transcript_indexing_and_multi_query_retrieval():
    class MockAtt:
        def __init__(self, id, name, text):
            self.id = id
            self.original_name = name
            self.extracted_text = text

    long_filler = "We discussed general sprint velocity and routine standup logistics. " * 45
    deep_transcript = (
        f"{long_filler}\n\n"
        "CTO final warning: PostgreSQL connection pool saturation occurred at 4,200 concurrent connections "
        "and PgBouncer transaction pooling cut p99 checkout latency from 820ms down to 45ms."
    )
    att = MockAtt(
        101,
        "redis_quote.txt",
        "Managed Redis Enterprise cluster quote is $34,000 per year with 99.99% SLA and 14-day onboarding.",
    )

    svc = DocumentRAGService(vector_store=InMemoryVectorStore(EmbeddingEngine(dimension=128, use_remote=False)))
    count = svc.index_decision_sources(decision_id=777, attachments=[att], transcript=deep_transcript)
    assert count >= 3

    status = svc.get_index_status(777)
    assert status["document_count"] == 1
    assert status["transcript_indexed"] is True
    assert status["transcript_chunks"] >= 2

    # Retrieve deep fact buried far beyond the old 1,600-character truncation limit
    t_hits = svc.retrieve_relevant_excerpts(777, "PgBouncer p99 checkout latency 4200 connections", top_k=2)
    assert any("PgBouncer" in h["content"] for h in t_hits)
    assert any(h["metadata"].get("source_type") == "transcript" for h in t_hits)

    # Multi-query retrieval pulls evidence from BOTH attachment and transcript
    multi_hits = svc.retrieve_multi_query(
        777,
        queries=["Redis Enterprise annual quote SLA", "PgBouncer connection pool latency"],
        top_k=4,
        per_query_k=2,
    )
    source_types = {h["metadata"].get("source_type") for h in multi_hits}
    assert "attachment" in source_types
    assert "transcript" in source_types

    svc.delete_decision_index(777)


def test_patch_transcript_endpoint_auto_indexes_rag(client, db_session: Session, registered_user: dict):
    user = registered_user["user"]
    dec = Decision(
        owner_id=user.id,
        title="Cloud Region Failover Strategy",
        problem_statement="Evaluate active-active vs warm standby failover",
    )
    db_session.add(dec)
    db_session.commit()
    db_session.refresh(dec)

    headers = _auth(registered_user)
    resp = client.patch(
        f"/api/decisions/{dec.id}/transcription/transcript",
        json={
            "transcript": (
                "SRE Lead noted our RPO requirement is strictly under 5 minutes and RTO must stay below 15 minutes. "
                "Active-active adds $120,000 annually in cross-region replication charges."
            ),
            "mark_reviewed": True,
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    st = client.get(f"/api/decisions/{dec.id}/rag/status", headers=headers)
    assert st.status_code == 200
    body = st.json()
    assert body["transcript_indexed"] is True
    assert body["transcript_chunks"] >= 1

    q = client.post(
        f"/api/decisions/{dec.id}/rag/query",
        json={"query": "cross-region replication charges RPO RTO", "top_k": 2},
        headers=headers,
    )
    assert q.status_code == 200
    assert any("120,000" in item["content"] for item in q.json()["results"])


# ---------------------------------------------------------------------------
# 5. Cross-Workspace Outcome-Weighted Memory & Strict Tenant Isolation
# ---------------------------------------------------------------------------
def test_cross_workspace_outcome_memory_and_tenant_isolation(
    client, db_session: Session, registered_user: dict
):
    user_a = registered_user["user"]
    folder_infra = Folder(name="Infrastructure", owner_id=user_a.id)
    folder_payments = Folder(name="Payments & Checkout", owner_id=user_a.id)
    db_session.add_all([folder_infra, folder_payments])
    db_session.commit()

    # Past decision in Infrastructure folder with a CAUTIONARY real-world outcome
    past_cautionary = Decision(
        owner_id=user_a.id,
        folder_id=folder_infra.id,
        title="Self-Hosted Kafka Migration for Order Events",
        domain="SOFTWARE",
        problem_statement="Evaluate self-managed Kafka cluster vs managed PubSub for order events",
        recommendation={"headline": "Adopt self-hosted Kafka on EC2"},
    )
    # Past decision in Infrastructure folder WITHOUT any logged outcome
    past_no_outcome = Decision(
        owner_id=user_a.id,
        folder_id=folder_infra.id,
        title="Order Event Streaming Broker Evaluation",
        domain="SOFTWARE",
        problem_statement="Evaluate self-managed Kafka cluster vs managed PubSub for order events",
    )
    # Current decision in a DIFFERENT workspace (Payments & Checkout)
    current_dec = Decision(
        owner_id=user_a.id,
        folder_id=folder_payments.id,
        title="Payments Event Bus: Self-Hosted Kafka vs Managed Queue",
        domain="SOFTWARE",
        problem_statement="Deciding whether our 3-person SRE team should operate Kafka for payment events",
    )

    # Second tenant (User B) with an almost identical decision — MUST NEVER LEAK to User A
    user_b = User(email="tenant_b@example.com", password_hash=hash_password("SecretPass123!"))
    db_session.add(user_b)
    db_session.commit()
    db_session.refresh(user_b)

    tenant_b_decision = Decision(
        owner_id=user_b.id,
        title="TOP SECRET TENANT B Kafka Payment Event Bus Architecture",
        domain="SOFTWARE",
        problem_statement="Confidential Tenant B Kafka migration with 3-person SRE team",
    )
    db_session.add_all([past_cautionary, past_no_outcome, current_dec, tenant_b_decision])
    db_session.commit()

    outcome_cautionary = DecisionOutcome(
        decision_id=past_cautionary.id,
        owner_id=user_a.id,
        chosen_option="Self-Hosted Kafka",
        implementation_status="pivoted_to_alternative",
        utility_rating=2,
        lessons_learned="Operating self-hosted Kafka with only 3 SREs caused two broker outages during peak load.",
        unexpected_challenges=["ZooKeeper split-brain during AZ failover", "On-call fatigue"],
    )
    db_session.add(outcome_cautionary)
    db_session.commit()

    precedents = retrieve_cross_workspace_precedents(
        decision=current_dec,
        db=db_session,
        current_user=user_a,
        top_k=5,
    )
    returned_ids = [p["id"] for p in precedents]
    assert past_cautionary.id in returned_ids
    assert tenant_b_decision.id not in returned_ids, "Tenant isolation breach: User B decision leaked!"

    # Cautionary outcome decision should outrank the similar unlogged decision
    caut_item = next(p for p in precedents if p["id"] == past_cautionary.id)
    assert caut_item["outcome_signal"] == "cautionary_lesson"
    assert caut_item["outcome_boost"] > 0
    assert caut_item["same_folder"] is False
    assert caut_item["folder_name"] == "Infrastructure"
    if past_no_outcome.id in returned_ids:
        assert returned_ids.index(past_cautionary.id) < returned_ids.index(past_no_outcome.id)

    # Prompt formatting wraps memory safely in <UNTRUSTED_ORGANIZATIONAL_MEMORY>
    mem_prompt = format_decision_memory_for_prompt(precedents)
    assert "<UNTRUSTED_ORGANIZATIONAL_MEMORY>" in mem_prompt
    assert "CAUTIONARY LESSON" in mem_prompt
    assert "broker outages" in mem_prompt

    # API endpoint returns precedents for User A
    r_a = client.get(
        f"/api/decisions/{current_dec.id}/rag/precedents",
        headers=_auth(registered_user),
    )
    assert r_a.status_code == 200, r_a.text
    api_ids = [p["id"] for p in r_a.json()["precedents"]]
    assert past_cautionary.id in api_ids
    assert tenant_b_decision.id not in api_ids

    # API endpoint returns 404 for User B attempting to access User A's decision precedents
    r_b = client.get(
        f"/api/decisions/{current_dec.id}/rag/precedents",
        headers={"Authorization": f"Bearer {create_token(user_b.id)}"},
    )
    assert r_b.status_code == 404


# ---------------------------------------------------------------------------
# 6. Evidence-Aware Gaps, Multi-Query Synthesis & Deep-Transcript Q&A
# ---------------------------------------------------------------------------
def test_evidence_gap_block_synthesis_and_qa_grounding(db_session: Session, registered_user: dict):
    user = registered_user["user"]
    dec = Decision(
        owner_id=user.id,
        title="Adopt PgBouncer vs ProxySQL for Checkout Database",
        domain="SOFTWARE",
        problem_statement="Resolve connection pool exhaustion during flash sales",
        transcript=("Routine intro chatter. " * 120)
        + "\nDBA confirmed peak checkout bursts require 3,500 pooled connections with 40ms p99 SLA.",
        points={
            "options": ["PgBouncer Transaction Pooling", "AWS RDS Proxy"],
            "facts": ["Checkout hit 94% CPU during flash sale"],
            "unknowns": ["What is the exact connection pool target during flash sales?"],
        },
        analysis={
            "decision_matrix": {
                "results": [
                    {"option_id": "OPT_001", "option_name": "PgBouncer Transaction Pooling", "weighted_score": 8.6, "rank": 1},
                    {"option_id": "OPT_002", "option_name": "AWS RDS Proxy", "weighted_score": 7.4, "rank": 2},
                ]
            }
        },
    )
    db_session.add(dec)
    db_session.commit()
    db_session.refresh(dec)

    att = Attachment(
        owner_id=user.id,
        decision_id=dec.id,
        original_name="aws_pricing.txt",
        stored_path="/tmp/aws_pricing.txt",
        media_type="text/plain",
        file_size=120,
        extracted_text="AWS RDS Proxy costs $0.015 per vCPU hour (~$1,400/month) and adds 3ms network hop latency.",
    )
    db_session.add(att)
    db_session.commit()

    rag = get_document_rag_service()
    rag.reindex_decision(dec.id, db=db_session)

    # Gap grounding block includes indexed evidence & contradiction check instructions
    gap_block = build_evidence_and_memory_block(dec, dec.problem_statement or "", db=db_session)
    assert "<UNTRUSTED_INDEXED_EVIDENCE>" in gap_block
    assert "evidence_contradiction" in gap_block

    # Synthesis builds per-option multi-queries and includes cross-workspace outcome precedents
    queries = _build_synthesis_rag_queries(dec, dec.points or {}, dec.analysis or {}, {})
    assert any("PgBouncer Transaction Pooling" in q for q in queries)
    assert any("AWS RDS Proxy" in q for q in queries)

    mock_cw = [
        {
            "id": 9999,
            "title": "Prior Connection Pooling Rollout",
            "outcome_signal": "cautionary_lesson",
            "outcome_info": {
                "implementation_status": "delayed",
                "utility_rating": 3,
                "lessons_learned": "Prepared statements broke under transaction pooling until disabled in ORM.",
                "unexpected_challenges": ["Prepared statement errors"],
            },
        }
    ]
    synth = generate_mock_synthesis(dec, version=1, cross_workspace_precedents=mock_cw)
    assert any(ev.evidence_type == "outcome_precedent" for ev in synth.supporting_evidence)

    # Decision Q&A retrieves the deep transcript fact beyond 1,600 chars
    ctx, sources = _build_decision_context(
        dec,
        question="What pooled connection count and p99 SLA did the DBA confirm?",
        db=db_session,
        current_user=user,
    )
    assert "3,500 pooled connections" in ctx
    assert any("Meeting Transcript RAG" in s for s in sources)

    rag.delete_decision_index(dec.id)
