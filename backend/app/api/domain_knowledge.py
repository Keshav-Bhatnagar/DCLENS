"""
Structured Domain Knowledge & Workspace Playbooks API.

Enables users and teams to go far beyond static markdown files:
- Create/edit/deactivate structured domain rules scoped to their account or workspace
- Bulk-import company playbooks from Markdown (auto-split by headings into structured rules)
- Promote real-world DecisionOutcome post-mortems into verified reusable domain rules
- Test/preview multi-domain, jurisdiction-filtered + playbook + live retrieval
"""

import logging
import re
from typing import List, Optional
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.auth import (
    get_accessible_folder_ids,
    get_current_user,
    verify_decision_access,
    verify_folder_access,
    verify_ownership,
)
from app.database import get_db
from app.models import Decision, DecisionOutcome, DomainKnowledgeEntry, Folder, User
from app.schemas import (
    DomainKnowledgeCreate,
    DomainKnowledgeResponse,
    DomainKnowledgeRetrieveRequest,
    DomainKnowledgeRetrieveResponse,
    DomainKnowledgeUpdate,
    DomainPlaybookMarkdownImport,
    PromoteOutcomeToRuleRequest,
    RagSearchResultItem,
)
from app.services.rag.domain_rag import get_domain_rag_service
from app.services.rag.router import DomainType, resolve_domain_enum

logger = logging.getLogger("decisionlens.api.domain_knowledge")

router = APIRouter(prefix="/domain-knowledge", tags=["Domain Playbooks & Dynamic RAG"])

VALID_STAGES = {"all", "gaps", "maut", "synthesis"}
VALID_SEVERITIES = {"critical", "high", "medium", "low"}
VALID_SCOPES = {"user", "workspace"}


def _normalize_domain(raw: str) -> str:
    dom = resolve_domain_enum(raw)
    if dom is None or dom == DomainType.GENERAL:
        allowed = ", ".join(d.value for d in DomainType if d != DomainType.GENERAL)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported domain '{raw}'. Choose one of: {allowed}",
        )
    return dom.value


def _validate_stage(stage: str) -> str:
    s = (stage or "all").strip().lower()
    if s not in VALID_STAGES:
        raise HTTPException(status_code=400, detail=f"Invalid stage '{stage}'. Allowed: {sorted(VALID_STAGES)}")
    return s


def _validate_severity(severity: str) -> str:
    s = (severity or "high").strip().lower()
    if s not in VALID_SEVERITIES:
        raise HTTPException(status_code=400, detail=f"Invalid severity '{severity}'. Allowed: {sorted(VALID_SEVERITIES)}")
    return s


def _validate_source_url(url: Optional[str]) -> Optional[str]:
    if not url or not url.strip():
        return None
    cleaned = url.strip()
    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="source_url must be a valid http(s) URL",
        )
    return cleaned[:500]


def _clean_keywords(keywords: Optional[List[str]]) -> List[str]:
    if not keywords:
        return []
    out: List[str] = []
    seen = set()
    for kw in keywords[:20]:
        norm = str(kw or "").strip()[:60]
        if norm and norm.lower() not in seen:
            seen.add(norm.lower())
            out.append(norm)
    return out


def _get_accessible_entry(
    db: Session,
    entry_id: int,
    current_user: User,
    require_editor: bool = False,
) -> DomainKnowledgeEntry:
    entry = db.get(DomainKnowledgeEntry, entry_id)
    if not entry:
        raise HTTPException(status_code=404, detail="Domain knowledge rule not found")
    if entry.scope == "global":
        if require_editor:
            raise HTTPException(status_code=403, detail="System global rules cannot be modified")
        return entry
    if entry.scope == "workspace" and entry.folder_id is not None:
        folder = db.get(Folder, entry.folder_id)
        if not folder:
            raise HTTPException(status_code=404, detail="Domain knowledge rule not found")
        verify_folder_access(db, folder, current_user, require_editor=require_editor)
        return entry
    verify_ownership(entry.owner_id or -1, current_user.id, resource_name="Domain knowledge rule")
    return entry


@router.get(
    "",
    response_model=List[DomainKnowledgeResponse],
    summary="List custom domain playbooks and team rules accessible to the current user",
)
def list_domain_knowledge(
    domain: Optional[str] = Query(None),
    folder_id: Optional[int] = Query(None),
    jurisdiction: Optional[str] = Query(None),
    stage: Optional[str] = Query(None),
    include_inactive: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    accessible_folders = get_accessible_folder_ids(db, current_user)
    scope_filters = [
        (DomainKnowledgeEntry.scope == "user") & (DomainKnowledgeEntry.owner_id == current_user.id),
        DomainKnowledgeEntry.scope == "global",
    ]
    if accessible_folders:
        scope_filters.append(
            (DomainKnowledgeEntry.scope == "workspace")
            & (DomainKnowledgeEntry.folder_id.in_(accessible_folders))
        )

    q = db.query(DomainKnowledgeEntry).filter(or_(*scope_filters))
    if not include_inactive:
        q = q.filter(DomainKnowledgeEntry.is_active.is_(True))
    if domain:
        q = q.filter(DomainKnowledgeEntry.domain == _normalize_domain(domain))
    if folder_id is not None:
        folder = db.get(Folder, folder_id)
        if not folder:
            raise HTTPException(status_code=404, detail="Workspace not found")
        verify_folder_access(db, folder, current_user)
        q = q.filter(DomainKnowledgeEntry.folder_id == folder_id)
    if jurisdiction:
        q = q.filter(DomainKnowledgeEntry.jurisdiction == jurisdiction.strip().upper())
    if stage:
        q = q.filter(DomainKnowledgeEntry.stage == _validate_stage(stage))

    entries = q.order_by(DomainKnowledgeEntry.updated_at.desc(), DomainKnowledgeEntry.id.desc()).limit(200).all()
    return [DomainKnowledgeResponse.model_validate(e) for e in entries]


@router.post(
    "",
    response_model=DomainKnowledgeResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a structured custom domain playbook rule (account-wide or workspace-scoped)",
)
def create_domain_knowledge(
    payload: DomainKnowledgeCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scope = (payload.scope or "user").strip().lower()
    if payload.folder_id is not None:
        scope = "workspace"
    if scope not in VALID_SCOPES:
        raise HTTPException(status_code=400, detail=f"Invalid scope '{payload.scope}'. Allowed: user, workspace")
    if scope == "workspace":
        if payload.folder_id is None:
            raise HTTPException(status_code=400, detail="folder_id is required when scope is 'workspace'")
        folder = db.get(Folder, payload.folder_id)
        if not folder:
            raise HTTPException(status_code=404, detail="Workspace not found")
        verify_folder_access(db, folder, current_user, require_editor=True)

    entry = DomainKnowledgeEntry(
        owner_id=current_user.id,
        folder_id=payload.folder_id if scope == "workspace" else None,
        scope=scope,
        domain=_normalize_domain(payload.domain),
        sub_domain=payload.sub_domain.strip()[:80],
        jurisdiction=(payload.jurisdiction or "GLOBAL").strip().upper()[:30],
        stage=_validate_stage(payload.stage),
        severity=_validate_severity(payload.severity),
        title=payload.title.strip(),
        content=payload.content.strip(),
        red_flag_question=payload.red_flag_question.strip() if payload.red_flag_question else None,
        trigger_keywords=_clean_keywords(payload.trigger_keywords),
        source_url=_validate_source_url(payload.source_url),
        priority_weight=float(payload.priority_weight),
        is_active=True,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return DomainKnowledgeResponse.model_validate(entry)


@router.post(
    "/import-markdown",
    response_model=List[DomainKnowledgeResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Bulk-import a Markdown playbook by auto-splitting headings into structured domain rules",
)
def import_markdown_playbook(
    payload: DomainPlaybookMarkdownImport,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scope = "workspace" if payload.folder_id is not None else "user"
    if payload.folder_id is not None:
        folder = db.get(Folder, payload.folder_id)
        if not folder:
            raise HTTPException(status_code=404, detail="Workspace not found")
        verify_folder_access(db, folder, current_user, require_editor=True)

    dom = _normalize_domain(payload.domain)
    jur = (payload.jurisdiction or "GLOBAL").strip().upper()[:30]
    stg = _validate_stage(payload.stage)
    sev = _validate_severity(payload.severity)
    safe_url = _validate_source_url(payload.source_url)

    # Split Markdown by ## or ### headings into discrete structured rule cards
    sections = re.split(r"(?m)^(?=#{1,4}\s+)", payload.markdown_text.strip())
    created: List[DomainKnowledgeEntry] = []
    for sec in sections:
        sec = sec.strip()
        if len(sec) < 20:
            continue
        lines = sec.splitlines()
        first = lines[0].strip()
        if first.startswith("#"):
            title = re.sub(r"^#{1,6}\s*", "", first).strip()[:255]
            body = "\n".join(lines[1:]).strip()
        else:
            title = first[:120]
            body = sec
        if len(body) < 15:
            continue
        sub_slug = re.sub(r"[^a-z0-9]+", "_", title.lower()).strip("_")[:64]
        entry = DomainKnowledgeEntry(
            owner_id=current_user.id,
            folder_id=payload.folder_id,
            scope=scope,
            domain=dom,
            sub_domain=sub_slug,
            jurisdiction=jur,
            stage=stg,
            severity=sev,
            title=title,
            content=body[:6000],
            source_url=safe_url,
            priority_weight=1.3 if scope == "workspace" else 1.2,
            is_active=True,
        )
        db.add(entry)
        created.append(entry)
        if len(created) >= 40:
            break

    if not created:
        raise HTTPException(
            status_code=400,
            detail="Could not extract any substantive rule sections from the provided Markdown.",
        )

    db.commit()
    for e in created:
        db.refresh(e)
    return [DomainKnowledgeResponse.model_validate(e) for e in created]


@router.post(
    "/from-outcome/{outcome_id}",
    response_model=DomainKnowledgeResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Promote a real-world DecisionOutcome post-mortem into a verified reusable domain rule",
)
def promote_outcome_to_domain_rule(
    outcome_id: int,
    payload: PromoteOutcomeToRuleRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    outcome = db.get(DecisionOutcome, outcome_id)
    if not outcome:
        raise HTTPException(status_code=404, detail="Decision outcome not found")
    decision = db.get(Decision, outcome.decision_id)
    if not decision:
        raise HTTPException(status_code=404, detail="Parent decision not found")
    verify_decision_access(db, decision, current_user, require_editor=True)

    lessons = (outcome.lessons_learned or "").strip()
    challenges = [str(c).strip() for c in (outcome.unexpected_challenges or []) if str(c).strip()]
    if not lessons and not challenges:
        raise HTTPException(
            status_code=400,
            detail="Outcome must contain lessons_learned or unexpected_challenges before promoting to a domain rule.",
        )

    scope = (payload.scope or "workspace").strip().lower()
    if scope not in VALID_SCOPES:
        scope = "user"
    target_folder_id = decision.folder_id if (scope == "workspace" and decision.folder_id) else None
    if target_folder_id is None:
        scope = "user"
    else:
        folder = db.get(Folder, target_folder_id)
        if not folder:
            target_folder_id = None
            scope = "user"
        else:
            verify_folder_access(db, folder, current_user, require_editor=True)

    raw_domain = payload.domain or decision.domain or "business"
    dom_enum = resolve_domain_enum(raw_domain)
    dom = dom_enum.value if (dom_enum and dom_enum != DomainType.GENERAL) else "business"

    title = (payload.title or f"Lesson from: {decision.title or f'Decision #{decision.id}'}").strip()[:255]
    parts = [
        f"Outcome ({outcome.implementation_status}, Utility {outcome.utility_rating}/5, Option: {outcome.chosen_option or 'N/A'})."
    ]
    if lessons:
        parts.append(f"Lesson Learned: {lessons}")
    if challenges:
        parts.append("Unexpected Challenges: " + "; ".join(challenges[:4]))
    content = " ".join(parts)

    default_rfq = payload.red_flag_question
    if not default_rfq and challenges:
        default_rfq = f"Have we explicitly mitigated '{challenges[0]}', which occurred in '{decision.title}'?"

    entry = DomainKnowledgeEntry(
        owner_id=current_user.id,
        folder_id=target_folder_id,
        scope=scope,
        domain=dom,
        sub_domain=payload.sub_domain.strip()[:80],
        jurisdiction=(payload.jurisdiction or "GLOBAL").strip().upper()[:30],
        stage=_validate_stage(payload.stage),
        severity=_validate_severity(payload.severity),
        title=title,
        content=content,
        red_flag_question=default_rfq.strip()[:600] if default_rfq else None,
        trigger_keywords=_clean_keywords(payload.trigger_keywords),
        source_outcome_id=outcome.id,
        priority_weight=1.4,
        is_active=True,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return DomainKnowledgeResponse.model_validate(entry)


@router.patch(
    "/{entry_id}",
    response_model=DomainKnowledgeResponse,
    summary="Update or toggle a custom domain playbook rule",
)
def update_domain_knowledge(
    entry_id: int,
    payload: DomainKnowledgeUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    entry = _get_accessible_entry(db, entry_id, current_user, require_editor=True)

    if payload.title is not None:
        entry.title = payload.title.strip()
    if payload.content is not None:
        entry.content = payload.content.strip()
    if payload.domain is not None:
        entry.domain = _normalize_domain(payload.domain)
    if payload.sub_domain is not None:
        entry.sub_domain = payload.sub_domain.strip()[:80]
    if payload.jurisdiction is not None:
        entry.jurisdiction = payload.jurisdiction.strip().upper()[:30]
    if payload.stage is not None:
        entry.stage = _validate_stage(payload.stage)
    if payload.severity is not None:
        entry.severity = _validate_severity(payload.severity)
    if payload.red_flag_question is not None:
        entry.red_flag_question = payload.red_flag_question.strip() or None
    if payload.trigger_keywords is not None:
        entry.trigger_keywords = _clean_keywords(payload.trigger_keywords)
    if payload.source_url is not None:
        entry.source_url = _validate_source_url(payload.source_url)
    if payload.priority_weight is not None:
        entry.priority_weight = float(payload.priority_weight)
    if payload.is_active is not None:
        entry.is_active = bool(payload.is_active)

    db.commit()
    db.refresh(entry)
    return DomainKnowledgeResponse.model_validate(entry)


@router.delete(
    "/{entry_id}",
    summary="Delete a custom domain playbook rule",
)
def delete_domain_knowledge(
    entry_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    entry = _get_accessible_entry(db, entry_id, current_user, require_editor=True)
    db.delete(entry)
    db.commit()
    return {"status": "deleted", "id": entry_id}


@router.post(
    "/retrieve",
    response_model=DomainKnowledgeRetrieveResponse,
    summary="Preview dynamic multi-domain, jurisdiction-filtered, and custom playbook RAG retrieval",
)
def retrieve_dynamic_domain_knowledge(
    payload: DomainKnowledgeRetrieveRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    decision: Optional[Decision] = None
    if payload.decision_id is not None:
        decision = db.get(Decision, payload.decision_id)
        if not decision:
            raise HTTPException(status_code=404, detail="Decision not found")
        verify_decision_access(db, decision, current_user)

    bundle = get_domain_rag_service().retrieve_multi_domain_knowledge(
        query=payload.query,
        decision=decision,
        db=db,
        current_user=current_user,
        stage=_validate_stage(payload.stage),
        top_k=payload.top_k,
        include_live_search=payload.include_live_search,
    )

    items = []
    for r in bundle.get("results") or []:
        meta = r.get("metadata") or {}
        items.append(
            RagSearchResultItem(
                id=str(r.get("id", "dk")),
                content=r.get("content", ""),
                score=float(r.get("score", 0.0)),
                document_name=meta.get("title") or meta.get("source_file") or f"{meta.get('domain', 'domain').title()} Standard",
                metadata=meta,
            )
        )

    return DomainKnowledgeRetrieveResponse(
        weighted_domains=bundle.get("weighted_domains") or [],
        jurisdictions=bundle.get("jurisdictions") or [],
        volatile_signals=bundle.get("volatile_signals") or [],
        count=len(items),
        results=items,
    )
