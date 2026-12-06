"""
Tests for Dynamic Multi-Domain RAG:
1. Multi-domain weighted routing (e.g. Software + Legal + Finance)
2. Jurisdiction & volatility detection + regional filtering
3. Structured DB-backed custom workspace/user playbooks CRUD & Markdown bulk import
4. Strict cross-tenant & viewer-role access control on playbooks
5. Outcome-to-Playbook promotion feedback loop & authority weighting over generic .md guides
6. TTL-cached live domain web refresh (mocked search)
7. Gap detection & synthesis prompt integration with fenced <UNTRUSTED_CUSTOM_PLAYBOOKS>
"""

from sqlalchemy.orm import Session

from app.auth import create_token, hash_password
from app.models import Decision, DecisionOutcome, DomainKnowledgeEntry, Folder, FolderMember, User
from app.services.gaps import build_domain_reference_block
from app.services.rag.domain_rag import (
    DomainRAGService,
    format_domain_knowledge_for_prompt,
    get_domain_rag_service,
)
from app.services.rag.router import (
    DomainType,
    classify_multi_domain,
    detect_jurisdictions,
    detect_volatility_signals,
)
from app.services.recommendation import generate_mock_synthesis


def _auth(user: dict) -> dict:
    return {"Authorization": f"Bearer {user['token']}"}


def test_multi_domain_weighted_routing_and_jurisdictions():
    text = (
        "Redis License Revolt: migrating our PostgreSQL and Redis caching cluster to Valkey "
        "due to SSPL commercial licensing, indemnity liability caps, and $180k annual TCO budget "
        "under India DPDP Act 2023 data residency rules."
    )
    weighted = classify_multi_domain(text, max_domains=3)
    domains = [d for d, _ in weighted]
    assert DomainType.SOFTWARE in domains
    assert DomainType.LEGAL in domains
    assert abs(sum(w for _, w in weighted) - 1.0) < 0.02

    jurs = detect_jurisdictions(text)
    assert "IN" in jurs

    is_vol, sigs = detect_volatility_signals(text)
    assert is_vol is True
    assert any(s in sigs for s in ("license", "licensing", "sspl"))


def test_domain_playbooks_crud_markdown_import_and_isolation(
    client, db_session: Session, registered_user: dict
):
    user_a = registered_user["user"]
    headers_a = _auth(registered_user)

    folder_a = Folder(name="Platform Architecture", owner_id=user_a.id)
    db_session.add(folder_a)
    db_session.commit()
    db_session.refresh(folder_a)

    # Create a workspace-scoped playbook rule
    r_create = client.post(
        "/api/domain-knowledge",
        json={
            "title": "Mandatory SOC2 & PgBouncer Rule",
            "content": "Every new managed database vendor above $50k/yr requires SOC2 Type II and transaction pooling via PgBouncer.",
            "domain": "software",
            "sub_domain": "databases",
            "jurisdiction": "GLOBAL",
            "stage": "gaps",
            "severity": "critical",
            "scope": "workspace",
            "folder_id": folder_a.id,
            "red_flag_question": "Does the vendor hold a current SOC2 Type II report and support PgBouncer pooling?",
            "trigger_keywords": ["database", "postgresql", "vendor"],
            "source_url": "https://internal.example.com/db-policy",
        },
        headers=headers_a,
    )
    assert r_create.status_code == 201, r_create.text
    created = r_create.json()
    assert created["scope"] == "workspace"
    assert created["folder_id"] == folder_a.id

    # Reject unsafe non-http(s) URL
    r_bad_url = client.post(
        "/api/domain-knowledge",
        json={
            "title": "Bad URL Test",
            "content": "Testing URL scheme validation for security hardening.",
            "domain": "software",
            "source_url": "javascript:alert(1)",
        },
        headers=headers_a,
    )
    assert r_bad_url.status_code == 400

    # Bulk import Markdown playbook
    md = (
        "## Vendor Exit & Data Portability\n"
        "All SaaS contracts over $25k must include a 60-day data export window in open JSON/Parquet formats.\n\n"
        "## Indian Data Residency\n"
        "Customer PII for Indian merchants must stay inside Mumbai ap-south-1 per DPDP Act.\n"
    )
    r_imp = client.post(
        "/api/domain-knowledge/import-markdown",
        json={"markdown_text": md, "domain": "legal", "jurisdiction": "IN", "folder_id": folder_a.id},
        headers=headers_a,
    )
    assert r_imp.status_code == 201, r_imp.text
    assert len(r_imp.json()) == 2

    # Second user (User B) cannot read, edit, or retrieve User A's private workspace playbooks
    user_b = User(email="other_playbook_user@example.com", password_hash=hash_password("StrongPass123!"))
    db_session.add(user_b)
    db_session.commit()
    db_session.refresh(user_b)
    headers_b = {"Authorization": f"Bearer {create_token(user_b.id)}"}

    r_list_b = client.get("/api/domain-knowledge", headers=headers_b)
    assert r_list_b.status_code == 200
    assert all(e["id"] != created["id"] for e in r_list_b.json())

    r_patch_b = client.patch(
        f"/api/domain-knowledge/{created['id']}",
        json={"title": "Hijacked"},
        headers=headers_b,
    )
    assert r_patch_b.status_code == 404

    # Viewer member on folder_a can read, but cannot edit/delete workspace rules (403)
    viewer = User(email="viewer_member@example.com", password_hash=hash_password("StrongPass123!"))
    db_session.add(viewer)
    db_session.commit()
    db_session.refresh(viewer)
    db_session.add(
        FolderMember(
            folder_id=folder_a.id,
            user_id=viewer.id,
            email=viewer.email,
            role="viewer",
            status="active",
        )
    )
    db_session.commit()
    headers_v = {"Authorization": f"Bearer {create_token(viewer.id)}"}
    assert any(e["id"] == created["id"] for e in client.get("/api/domain-knowledge", headers=headers_v).json())
    assert client.delete(f"/api/domain-knowledge/{created['id']}", headers=headers_v).status_code == 403

    # Owner can toggle & retrieve dynamic multi-domain bundle prioritizing workspace playbook
    dec = Decision(
        owner_id=user_a.id,
        folder_id=folder_a.id,
        title="Adopt Managed PostgreSQL Vendor for India Payments",
        domain="SOFTWARE",
        problem_statement="Choosing a managed PostgreSQL database vendor costing $80k/yr under DPDP rules",
    )
    db_session.add(dec)
    db_session.commit()
    db_session.refresh(dec)

    r_ret = client.post(
        "/api/domain-knowledge/retrieve",
        json={
            "query": "Managed PostgreSQL vendor $80k SOC2 connection pooling DPDP data residency",
            "decision_id": dec.id,
            "stage": "gaps",
            "top_k": 5,
        },
        headers=headers_a,
    )
    assert r_ret.status_code == 200, r_ret.text
    ret_body = r_ret.json()
    assert "IN" in ret_body["jurisdictions"]
    assert any(res["id"] == f"dk_entry_{created['id']}" for res in ret_body["results"])

    # Gap prompt block includes fenced custom playbook + red-flag question
    gap_ref = build_domain_reference_block(dec, dec.problem_statement or "", db=db_session)
    assert "<UNTRUSTED_CUSTOM_PLAYBOOKS>" in gap_ref
    assert "Mandatory SOC2 & PgBouncer Rule" in gap_ref
    assert "Red-Flag Question:" in gap_ref

    # Stage 3 synthesis surfaces custom playbook in supporting_evidence
    synth = generate_mock_synthesis(dec, version=1, db=db_session)
    assert any(ev.evidence_type == "custom_playbook" for ev in synth.supporting_evidence)


def test_promote_outcome_to_domain_rule_feedback_loop(
    client, db_session: Session, registered_user: dict
):
    user = registered_user["user"]
    headers = _auth(registered_user)

    folder = Folder(name="Infra", owner_id=user.id)
    db_session.add(folder)
    db_session.commit()
    db_session.refresh(folder)

    dec = Decision(
        owner_id=user.id,
        folder_id=folder.id,
        title="Redis Cluster Migration",
        domain="SOFTWARE",
        problem_statement="Migrating caching layer to self-hosted Redis cluster",
    )
    db_session.add(dec)
    db_session.commit()
    db_session.refresh(dec)

    outcome = DecisionOutcome(
        decision_id=dec.id,
        owner_id=user.id,
        chosen_option="Self-Hosted Redis",
        implementation_status="pivoted_to_alternative",
        utility_rating=2,
        lessons_learned="Always budget 1.35x RAM overhead and test failover under write bursts before production cutover.",
        unexpected_challenges=["OOM eviction storm during flash sale"],
    )
    db_session.add(outcome)
    db_session.commit()
    db_session.refresh(outcome)

    r = client.post(
        f"/api/domain-knowledge/from-outcome/{outcome.id}",
        json={"scope": "workspace", "severity": "critical", "trigger_keywords": ["redis", "cache", "failover"]},
        headers=headers,
    )
    assert r.status_code == 201, r.text
    rule = r.json()
    assert rule["source_outcome_id"] == outcome.id
    assert rule["scope"] == "workspace"
    assert "1.35x RAM overhead" in rule["content"]
    assert "OOM eviction storm" in (rule["red_flag_question"] or "")


def test_live_domain_search_caching(monkeypatch):
    calls = {"count": 0}

    def fake_ddg(query: str):
        calls["count"] += 1
        return [
            {
                "title": "AWS RDS Official Pricing 2026",
                "url": "https://aws.amazon.com/rds/pricing/",
                "content": "Aurora PostgreSQL I/O-Optimized removes per-request I/O charges for write-heavy databases.",
            }
        ]

    monkeypatch.setattr("app.services.search._call_duckduckgo_search", fake_ddg)
    monkeypatch.setattr("app.config.settings.search_provider", "duckduckgo")

    svc = DomainRAGService()
    first = svc.retrieve_live_domain_updates("software", "AWS Aurora PostgreSQL pricing 2026", ["US"])
    second = svc.retrieve_live_domain_updates("software", "AWS Aurora PostgreSQL pricing 2026", ["US"])
    assert len(first) == 1
    assert first[0]["metadata"]["source_type"] == "live_web"
    assert first[0]["metadata"]["reliability"] == "primary_source"
    assert second == first
    assert calls["count"] == 1, "Expected second identical live domain query to be served from TTL cache"

    prompt_txt = format_domain_knowledge_for_prompt(
        {"weighted_domains": [{"domain": "software", "weight": 1.0}], "jurisdictions": ["US"], "results": first}
    )
    assert "[LIVE WEB |" in prompt_txt
    assert "https://aws.amazon.com/rds/pricing/" in prompt_txt
