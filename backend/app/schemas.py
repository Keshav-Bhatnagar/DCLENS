import re
import uuid
from datetime import datetime
from enum import Enum
from typing import Optional, Dict, Any, List, Union
from pydantic import BaseModel, EmailStr, Field, ConfigDict, field_validator, model_validator


class DecisionDomain(str, Enum):
    REAL_ESTATE = "REAL_ESTATE"
    FINANCE = "FINANCE"
    CAREER = "CAREER"
    EDUCATION = "EDUCATION"
    BUSINESS = "BUSINESS"
    PRODUCT = "PRODUCT"
    SOFTWARE = "SOFTWARE"
    OPERATIONS = "OPERATIONS"
    PERSONAL = "PERSONAL"


class DecisionLifecycleStatus(str, Enum):
    """
    Consistent state lifecycle across DecisionLens:
    - draft: Initial decision setup, inputs being gathered
    - evaluating: Analysis underway (structuring, gaps, framework matrix)
    - conditional: Critical checks remain / awaiting validation (conditional recommendation)
    - decided: Final decision approved (conclusive recommendation accepted)
    - archived: Decision no longer active / superseded
    """
    DRAFT = "draft"
    EVALUATING = "evaluating"
    CONDITIONAL = "conditional"
    DECIDED = "decided"
    ARCHIVED = "archived"


# Central gap status definitions for consistent cross-stage interpretation
UNRESOLVED_GAP_STATUSES = {
    "pending",
    "unanswered",
    "skipped",
    "research_queued",
    "unresolved_research",
    "failed_research",
    "blocked",
}

RESOLVED_GAP_STATUSES = {
    "answered",
    "researched",
    "research_completed",
    "resolved",
}


# ==========================================
# User & Auth Schemas
# ==========================================

class UserBase(BaseModel):
    email: EmailStr


class UserRegister(BaseModel):
    email: EmailStr
    password: str = Field(
        ...,
        min_length=8,
        description="Password must be at least 8 characters long",
    )

    @field_validator("password")
    @classmethod
    def validate_password_complexity(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("Password must be at least 8 characters long.")
        if not re.search(r"[A-Z]", v):
            raise ValueError("Password must contain at least one uppercase letter.")
        if not re.search(r"[a-z]", v):
            raise ValueError("Password must contain at least one lowercase letter.")
        if not re.search(r"\d", v):
            raise ValueError("Password must contain at least one digit.")
        if not re.search(r"[!@#$%^&*(),.?\":{}|<>\-_=+[\]/\\`~]", v):
            raise ValueError("Password must contain at least one special character.")
        return v


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class UserResponse(UserBase):
    id: int
    created_at: datetime
    oauth_provider: Optional[str] = None
    avatar_url: Optional[str] = None
    display_name: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class UserUpdateProfile(BaseModel):
    display_name: Optional[str] = Field(None, min_length=1, max_length=150, description="User display name")


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class OAuthLoginRequest(BaseModel):
    provider: str = Field(..., description="Provider: google, github, microsoft")
    code: Optional[str] = Field(None, description="OAuth authorization code returned from provider")
    token: Optional[str] = Field(None, description="OAuth credential/token/id_token")
    redirect_uri: Optional[str] = Field(None, description="Redirect URI used during auth flow")
    email: Optional[EmailStr] = Field(None, description="Direct verified email in sandbox mode")
    display_name: Optional[str] = None
    avatar_url: Optional[str] = None


class OAuthProviderInfo(BaseModel):
    id: str
    name: str
    configured: bool
    client_id: Optional[str] = None
    auth_url: Optional[str] = None


def _validate_password_strength(v: str) -> str:
    """Validate password complexity requirements."""
    if len(v) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if not re.search(r"[A-Z]", v):
        raise ValueError("Password must contain at least one uppercase letter.")
    if not re.search(r"[a-z]", v):
        raise ValueError("Password must contain at least one lowercase letter.")
    if not re.search(r"\d", v):
        raise ValueError("Password must contain at least one digit.")
    if not re.search(r"[!@#$%^&*(),.?\":{}|<>\-_=+[\]/\\`~]", v):
        raise ValueError("Password must contain at least one special character.")
    return v


class UserChangePassword(BaseModel):
    current_password: str
    new_password: str = Field(
        ...,
        min_length=8,
        description="Password must be at least 8 characters long",
    )

    @field_validator("new_password")
    @classmethod
    def validate_password_complexity(cls, v: str) -> str:
        return _validate_password_strength(v)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ForgotPasswordResponse(BaseModel):
    message: str
    reset_url: Optional[str] = None


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=10)
    new_password: str = Field(
        ...,
        min_length=8,
        description="Password must be at least 8 characters long",
    )

    @field_validator("new_password")
    @classmethod
    def validate_password_complexity(cls, v: str) -> str:
        return _validate_password_strength(v)


# ==========================================
# Folder Schemas
# ==========================================

class FolderBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    description: Optional[str] = ""
    color: Optional[str] = "#4F46E5"
    domain: Optional[str] = Field("AUTO", description="Decision domain for this folder (e.g. SOFTWARE, REAL_ESTATE, BUSINESS)")


class FolderCreate(FolderBase):
    pass


class FolderUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=150)
    description: Optional[str] = None
    color: Optional[str] = None
    domain: Optional[str] = None


class FolderResponse(FolderBase):
    id: int
    owner_id: int
    created_at: datetime
    updated_at: datetime
    decision_count: int = 0

    model_config = ConfigDict(from_attributes=True)


# ==========================================
# Decision Schemas
# ==========================================

class DecisionBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    description: Optional[str] = ""
    problem_statement: Optional[str] = ""
    record_type: Optional[str] = Field("decision", description="'decision' or 'meeting'")
    status: Optional[str] = Field(
        DecisionLifecycleStatus.DRAFT.value,
        description="'draft' (initial), 'evaluating' (underway), 'conditional' (awaiting validation), 'decided' (approved), or 'archived'",
    )
    language: Optional[str] = Field("en", description="'en' or 'hi'")
    domain: Optional[str] = Field("AUTO", description="Decision domain (e.g. AUTO, REAL_ESTATE, FINANCE, SOFTWARE)")
    domain_source: Optional[str] = Field(default="manual", description="'manual', 'inherited', or 'ai_detected'")
    domain_confidence: Optional[float] = Field(default=1.0, description="Confidence score between 0.0 and 1.0")


class DecisionCreate(DecisionBase):
    folder_id: int


class DecisionUpdate(BaseModel):
    folder_id: Optional[int] = None
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    description: Optional[str] = None
    problem_statement: Optional[str] = None
    record_type: Optional[str] = None
    status: Optional[str] = None
    language: Optional[str] = None
    domain: Optional[str] = None
    domain_source: Optional[str] = None
    domain_confidence: Optional[float] = None
    raw_input: Optional[str] = None
    fault_lines: Optional[Dict[str, int]] = None


class DecisionResponse(DecisionBase):
    id: int
    owner_id: int
    folder_id: int
    folder_seq: Optional[int] = Field(default=None, description="Chronological sequence number within parent folder (1-based)")
    raw_input: str
    transcript: str
    transcript_reviewed: bool
    points: Dict[str, Any]
    points_reviewed: bool = False
    fault_lines: Dict[str, Any] = Field(default_factory=dict)
    gaps: Dict[str, Any]
    research: Dict[str, Any]
    analysis: Dict[str, Any]
    recommendation: Dict[str, Any]
    roadmap: Dict[str, Any]
    domain_source: Optional[str] = Field(default="manual", description="'manual', 'inherited', or 'ai_detected'")
    domain_confidence: Optional[float] = Field(default=1.0, description="Confidence score 0.0-1.0")
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==========================================
# Attachment Schemas
# ==========================================

class AttachmentResponse(BaseModel):
    id: int
    owner_id: int
    decision_id: int
    original_name: str
    media_type: str
    file_size: int
    extracted_text: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class GoogleDriveImportRequest(BaseModel):
    file_id: Optional[str] = None
    drive_url: Optional[str] = None
    access_token: Optional[str] = None
    original_name: Optional[str] = None
    mime_type: Optional[str] = None


# ==========================================
# Audio & Transcription Schemas (Phase 5)
# ==========================================

class AudioRecordingResponse(BaseModel):
    id: int
    owner_id: int
    decision_id: int
    original_filename: str
    media_type: str
    file_size: int
    duration_seconds: Optional[float] = None
    language: str
    used_enhanced: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TranscriptUpdate(BaseModel):
    transcript: str = Field(..., description="Edited transcript text")
    mark_reviewed: bool = Field(True, description="Whether to mark transcript as reviewed")


class TranscriptionResponse(BaseModel):
    transcript: str
    language: str
    transcript_reviewed: bool
    used_enhanced: bool
    audio_id: Optional[int] = None
    audio_recording: Optional[AudioRecordingResponse] = None
    message: Optional[str] = None
    tangents_filtered_count: int = 0
    signal_ratio: float = 1.0
    removed_tangents: List[Dict[str, Any]] = Field(default_factory=list)


class TranscriptFilterResponse(BaseModel):
    decision_id: int
    original_transcript: str
    filtered_transcript: str
    tangents_filtered_count: int
    signal_ratio: float
    removed_tangents: List[Dict[str, Any]] = Field(default_factory=list)


# ==========================================
# Input Structuring Schemas (Phase 6)
# ==========================================

class GroundedCognitiveItem(BaseModel):
    id: str = Field(default_factory=lambda: f"cog_{uuid.uuid4().hex[:8]}")
    category: str = Field(
        ...,
        description="Cognitive category (facts, assumptions, feelings, pros, cons, mixed_points, contradictions, unknowns)",
    )
    text: str = Field(..., description="The epistemically precise statement text")
    statement: Optional[str] = Field(None, description="Alias for statement text")
    source_statement: Optional[str] = Field(
        None,
        description="Verbatim or near-verbatim quote of what the user actually said in the source",
    )
    source_spans: List[str] = Field(
        default_factory=list,
        description="Verbatim or near-verbatim quote/excerpt from source material supporting this claim",
    )
    source_ids: List[str] = Field(
        default_factory=list,
        description="IDs or section tags of source documents/transcripts where this originated",
    )
    derivation_type: str = Field(
        "direct_extraction",
        description="Derivation type: direct_extraction, normalized_extraction, inference, model_inference, explicit_user_inference, or analytical_derivation",
    )
    epistemic_status: str = Field(
        "confirmed_fact",
        description="Epistemic status: stated, assumed, uncertain, inferred, unknown, confirmed_fact, estimate, expectation, projection, target, aspiration, hypothesis, unvalidated_premise, subjective_preference, explicit_risk, inferred_risk, trade_off, true_contradiction, or open_question",
    )
    confidence: float = Field(
        0.95,
        ge=0.0,
        le=1.0,
        description="Epistemic confidence rating between 0.0 and 1.0",
    )
    why_classified: Optional[str] = Field(None, description="Specific epistemic explanation justifying why this item belongs in this category")
    is_direct_extraction: bool = Field(
        True,
        description="True if directly extracted from source without model-driven extrapolation",
    )

    @model_validator(mode="before")
    @classmethod
    def sync_statement_and_text(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "statement" in data and "text" not in data:
                data["text"] = data["statement"]
            elif "text" in data and "statement" not in data:
                data["statement"] = data["text"]
            if "source_statement" in data and not data.get("source_spans"):
                data["source_spans"] = [str(data["source_statement"])]
            elif data.get("source_spans") and not data.get("source_statement"):
                data["source_statement"] = data["source_spans"][0]
        return data


class PrivateTranscriptFeedback(BaseModel):
    potential_biases: List[str] = Field(
        default_factory=list, description="Detected logic and planning fallacies with contextual notes"
    )
    feedback_notes: str = Field(
        "", description="Methodological guardrails and recommendations to refine the decision basis"
    )
    tone_observations: Optional[str] = Field("", description="Deprecated")
    clarity_rating: Optional[str] = Field("", description="Deprecated")


class StructuredFindings(BaseModel):
    facts: List[str] = Field(
        default_factory=list, description="Concrete verified facts, metrics, and hard constraints"
    )
    assumptions: List[str] = Field(
        default_factory=list, description="Unverified hypotheses, untested premises, projections"
    )
    feelings: List[str] = Field(
        default_factory=list, description="Emotional reactions, team sentiment, gut instincts, and morale concerns"
    )
    pros: List[str] = Field(
        default_factory=list, description="Strengths, positive benefits, and favorable outcomes"
    )
    cons: List[str] = Field(
        default_factory=list, description="Downsides, negative risks, drawbacks, and limitations"
    )
    mixed_points: List[str] = Field(
        default_factory=list, description="Nuanced trade-offs containing both upside and downside"
    )
    contradictions: List[str] = Field(
        default_factory=list, description="Conflicting statements or opposing claims found in the inputs"
    )
    unknowns: List[str] = Field(
        default_factory=list, description="Missing data, unanswered questions, and open uncertainties"
    )
    grounded_items: Optional[Dict[str, List[GroundedCognitiveItem]]] = Field(
        default_factory=dict,
        description="Internal source-grounding metadata mapping category to traceable items",
    )
    private_feedback: Optional[PrivateTranscriptFeedback] = Field(
        default_factory=PrivateTranscriptFeedback, description="Private feedback on inputs/transcript"
    )
    summary: str = Field("", description="Objective summary of the input data")
    reviewed: bool = Field(False, description="Whether the user has reviewed and approved these findings")
    reviewed_at: Optional[datetime] = None

    @model_validator(mode="before")
    @classmethod
    def normalize_grounded_data(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data

        categories = [
            "facts",
            "assumptions",
            "feelings",
            "pros",
            "cons",
            "mixed_points",
            "contradictions",
            "unknowns",
        ]
        grounded = data.get("grounded_items") or {}
        if not isinstance(grounded, dict):
            grounded = {}

        for cat in categories:
            raw_list = data.get(cat) or []
            normalized_strings: List[str] = []
            category_grounded_items: List[Dict[str, Any]] = (
                grounded.get(cat, []) if isinstance(grounded.get(cat), list) else []
            )

            if raw_list and isinstance(raw_list, list):
                for item in raw_list:
                    if isinstance(item, dict):
                        text = str(item.get("text") or item.get("statement") or "").strip()
                        if text:
                            normalized_strings.append(text)
                            if not any(
                                isinstance(g, dict) and g.get("text") == text
                                for g in category_grounded_items
                            ):
                                item_copy = dict(item)
                                if not item_copy.get("category"):
                                    item_copy["category"] = cat
                                if not item_copy.get("id"):
                                    item_copy["id"] = f"cog_{uuid.uuid4().hex[:8]}"
                                if not item_copy.get("source_spans"):
                                    item_copy["source_spans"] = [text[:120]]
                                if not item_copy.get("derivation_type"):
                                    item_copy["derivation_type"] = (
                                        "direct_extraction" if cat in {"facts", "feelings"} else "normalized_extraction"
                                    )
                                if not item_copy.get("epistemic_status"):
                                    item_copy["epistemic_status"] = (
                                        "confirmed_fact" if cat in {"facts", "pros"} else "open_question"
                                    )
                                category_grounded_items.append(item_copy)
                    elif isinstance(item, str):
                        clean_text = item.strip()
                        if clean_text:
                            normalized_strings.append(clean_text)
                            if not any(
                                isinstance(g, dict) and g.get("text") == clean_text
                                for g in category_grounded_items
                            ):
                                # Infer baseline derivation and epistemic status
                                derivation = (
                                    "direct_extraction"
                                    if cat in {"facts", "feelings"}
                                    else (
                                        "explicit_user_inference"
                                        if cat == "assumptions"
                                        else "normalized_extraction"
                                    )
                                )
                                status_val = (
                                    "confirmed_fact"
                                    if cat == "facts"
                                    else (
                                        "subjective_preference"
                                        if cat == "feelings"
                                        else (
                                            "projection"
                                            if cat == "assumptions"
                                            else (
                                                "trade_off"
                                                if cat == "mixed_points"
                                                else (
                                                    "true_contradiction"
                                                    if cat == "contradictions"
                                                    else (
                                                        "open_question"
                                                        if cat == "unknowns"
                                                        else "inferred_risk"
                                                    )
                                                )
                                            )
                                        )
                                    )
                                )
                                category_grounded_items.append({
                                    "id": f"cog_{uuid.uuid4().hex[:8]}",
                                    "category": cat,
                                    "text": clean_text,
                                    "source_spans": [clean_text[:120]],
                                    "source_ids": [],
                                    "derivation_type": derivation,
                                    "epistemic_status": status_val,
                                    "confidence": 0.95,
                                    "is_direct_extraction": cat in {"facts", "feelings"},
                                })
                data[cat] = normalized_strings
            grounded[cat] = category_grounded_items

        data["grounded_items"] = grounded
        return data


class StructuringUpdate(BaseModel):
    facts: Optional[List[str]] = None
    assumptions: Optional[List[str]] = None
    feelings: Optional[List[str]] = None
    pros: Optional[List[str]] = None
    cons: Optional[List[str]] = None
    mixed_points: Optional[List[str]] = None
    contradictions: Optional[List[str]] = None
    unknowns: Optional[List[str]] = None
    grounded_items: Optional[Dict[str, List[GroundedCognitiveItem]]] = None
    private_feedback: Optional[PrivateTranscriptFeedback] = None
    summary: Optional[str] = None
    mark_reviewed: bool = Field(True, description="Whether to mark the findings as reviewed")


class StructuringResponse(BaseModel):
    decision_id: int
    findings: StructuredFindings
    points_reviewed: bool
    source_summary: Optional[str] = None
    message: Optional[str] = None


# ==========================================
# Gap Detection & Resolution Schemas (Phase 7)
# ==========================================

class GapItem(BaseModel):
    id: str = Field(..., description="Unique gap identifier (e.g. gap_1)")
    title: Optional[str] = Field(None, description="Concise label describing the information gap")
    question: str = Field(..., description="Targeted question to resolve the information deficit")
    reason: str = Field(..., description="Explanation of why this information matters for the decision")
    gap_type: Optional[str] = Field(
        "REQUIREMENT",
        description="Dynamic classification: CONTEXT, CONSTRAINT, GOAL, PREFERENCE, ELIGIBILITY, REQUIREMENT, QUANTITATIVE, COMPARATIVE, OPERATIONAL, RISK, TEMPORAL, STAKEHOLDER, EVIDENCE, CAUSAL",
    )
    importance: str = Field(
        ..., description="'critical', 'high', 'medium', or 'low'"
    )
    priority_score: int = Field(1, description="Numerical priority rank (1 is highest)")
    affected_options: List[str] = Field(
        default_factory=list, description="Alternative decision options impacted by this uncertainty"
    )
    affected_dimensions: List[str] = Field(
        default_factory=list, description="Decision dimensions impacted when explicit options are absent"
    )
    recommended_resolution_method: str = Field(
        "ask_user", description="'ask_user' (internal/preference/criteria) or 'web_research' (external/benchmark facts)"
    )
    status: str = Field(
        "pending",
        description="'pending', 'answered', 'skipped', 'research_queued', 'researched', 'unresolved_research', 'partially_resolved', or 'blocked'",
    )
    answer: Optional[str] = Field(None, description="User-provided answer or research synthesis")
    research_query: Optional[str] = Field(None, description="Validated web research query")
    source_origin: Optional[str] = Field(
        None, description="Provenance tag indicating origin of gap generation"
    )
    source_ids: List[str] = Field(
        default_factory=list, description="IDs of source inputs/transcripts supporting this gap"
    )
    source_spans: List[str] = Field(
        default_factory=list, description="Substrings or excerpts from source text that motivated the gap"
    )
    derived_from: List[str] = Field(
        default_factory=list, description="Origin derivation: e.g. ['decision_context', 'stage_2_unknown', 'missing_requirement']"
    )
    discovery_reason: Optional[str] = Field(
        None, description="Clear justification of why Stage 3 discovered this gap if not explicitly stated in Stage 2 unknowns"
    )
    dependencies: List[str] = Field(
        default_factory=list, description="IDs of prerequisite gaps that must be resolved first"
    )
    materiality_reason: Optional[str] = Field(
        None, description="Explicit justification of how resolving this gap could change the recommendation, strategy, or outcome"
    )
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class GapAnswerRequest(BaseModel):
    answer: Optional[str] = Field(None, description="User's answer to the gap question")
    skip: bool = Field(False, description="If true, marks the gap as skipped and keeps it as unknown")


class GapResearchRequest(BaseModel):
    resolution_method: str = Field(
        "web_research", description="Must be 'web_research' (strictly validated)"
    )
    custom_query: Optional[str] = Field(
        None, description="Optional custom search query. If omitted, derived from question"
    )
    execute: bool = Field(
        False, description="Whether to execute web research immediately (Phase 8). Default False preserves queue flow."
    )
    force_mock: bool = Field(
        False, description="Force deterministic mock search provider for testing"
    )


class GapsResponse(BaseModel):
    decision_id: int
    gaps: List[GapItem]
    detected_at: Optional[str] = None
    total_gaps: int = 0
    pending_count: int = 0
    answered_count: int = 0
    skipped_count: int = 0
    research_queued_count: int = 0
    researched_count: int = 0
    unresolved_research_count: int = 0
    message: Optional[str] = None


# ==========================================
# External Web Search & Research Schemas (Phase 8)
# ==========================================

class ResearchSourceItem(BaseModel):
    source_title: str = Field(..., description="Title of the retrieved web page or document")
    url: str = Field(..., description="Direct URL of the source")
    retrieval_timestamp: str = Field(..., description="ISO 8601 UTC timestamp of retrieval")
    relevant_claims: List[str] = Field(
        default_factory=list, description="Factual claims and data snippets extracted from this source"
    )
    reliability_label: str = Field(
        "secondary_source",
        description="'primary_source', 'secondary_source', 'community_opinion', or 'low_confidence'",
    )


class ResearchClaimItem(BaseModel):
    claim: str = Field(..., description="Synthesized factual claim statement")
    sources_count: int = Field(1, description="Number of independent sources asserting this claim")
    evidence_type: str = Field("secondary_source", description="Predominant source classification")
    consensus: str = Field(
        "single_source",
        description="'corroborated', 'single_source', 'conflicting_evidence', or 'unsupported'",
    )
    is_verified: bool = Field(
        False,
        description="Strict invariant: True ONLY if corroborated/primary without conflict; False for unsupported or conflicting",
    )


class ResearchFindingItem(BaseModel):
    id: str = Field(..., description="Unique finding ID (e.g. res_gap_1)")
    gap_id: str = Field(..., description="Associated gap question identifier")
    question: str = Field(..., description="Target question that initiated the research")
    narrow_query: str = Field(..., description="Narrowly scoped query executed against search provider")
    synthesis: str = Field(..., description="Objective, citation-backed factual synthesis")
    consensus: str = Field(
        "single_source",
        description="Overall evidence consensus: 'corroborated', 'single_source', 'conflicting_evidence', or 'unsupported'",
    )
    is_verified: bool = Field(
        False, description="Strict verification state. Unsupported claims are NEVER marked True."
    )
    sources: List[ResearchSourceItem] = Field(
        default_factory=list, description="List of retrieved web sources"
    )
    claims: List[ResearchClaimItem] = Field(
        default_factory=list, description="Extracted claims with per-claim consensus and verification"
    )
    created_at: str = Field(..., description="ISO 8601 UTC creation timestamp")


class ResearchExecuteResponse(BaseModel):
    decision_id: int
    gap_id: str
    finding: ResearchFindingItem
    updated_gap: GapItem
    message: Optional[str] = None


class DecisionResearchResponse(BaseModel):
    decision_id: int
    requests: List[dict] = Field(default_factory=list)
    findings: List[ResearchFindingItem] = Field(default_factory=list)
    total_findings: int = 0


# ==========================================
# Thinking Frameworks Schemas (Phase 9)
# ==========================================

# --- 1. Six Thinking Hats ---
class HatPerspective(BaseModel):
    hat: str = Field(..., description="'white', 'red', 'black', 'yellow', 'green', or 'blue'")
    name: str = Field(..., description="Full hat name, e.g. 'White Hat (Facts & Information)'")
    color: str = Field(..., description="UI hex code or color token")
    focus: str = Field(..., description="Cognitive focus of this hat")
    points: List[str] = Field(default_factory=list, description="Extracted points from this perspective")
    key_takeaway: Optional[str] = Field(None, description="Primary takeaway from this hat")


class SixHatsAnalysis(BaseModel):
    applicable: bool = Field(True, description="Whether Six Hats is applicable to this decision")
    inapplicability_reason: Optional[str] = None
    hats: Dict[str, HatPerspective] = Field(default_factory=dict)
    synthesis: Optional[str] = Field(None, description="Overall synthesis across all 6 hats")


# --- 2. SWOT Analysis ---
class SWOTItem(BaseModel):
    id: str = Field(..., description="Unique item ID, e.g. s_1, w_1")
    text: str = Field(..., description="Description of the factor")
    impact: str = Field("medium", description="'high', 'medium', or 'low'")
    source_reference: Optional[str] = Field(None, description="Context source or citation")


class SWOTAnalysis(BaseModel):
    applicable: bool = Field(True, description="Whether SWOT is applicable to this decision")
    inapplicability_reason: Optional[str] = None
    strengths: List[SWOTItem] = Field(default_factory=list, description="Internal positive capabilities/assets")
    weaknesses: List[SWOTItem] = Field(default_factory=list, description="Internal negative gaps/limitations")
    opportunities: List[SWOTItem] = Field(default_factory=list, description="External positive trends/tailwinds")
    threats: List[SWOTItem] = Field(default_factory=list, description="External negative risks/headwinds")
    strategic_implications: List[str] = Field(
        default_factory=list, description="Cross-quadrant strategies (SO, WO, ST, WT)"
    )


# --- 3. Weighted Decision Matrix ---
class MatrixCriterion(BaseModel):
    id: str = Field(..., description="Unique criterion ID, e.g. crit_cost")
    name: str = Field(..., description="Criterion label, e.g. 'Implementation Cost'")
    weight: float = Field(..., ge=0, le=100, description="Criterion weight in % (must sum to 100)")
    description: Optional[str] = ""


class MatrixOption(BaseModel):
    id: str = Field(..., description="Stable unique option ID, e.g. OPT_001")
    name: str = Field(..., description="Option label, e.g. 'Option A: Cloud Platform'")
    description: Optional[str] = ""
    origin: str = Field("provided", description="'provided', 'derived', or 'researched'")
    derived_from: Optional[List[str]] = Field(default_factory=list, description="IDs of parent options if derived")
    derivation_reason: Optional[str] = Field(None, description="Explicit reason why this hybrid or derived option exists")


class MatrixScoreItem(BaseModel):
    option_id: str
    criterion_id: str
    rating: float = Field(..., description="Rating on agreed scale (e.g. 1.0 to 10.0)")
    reason: Optional[str] = Field(None, description="Explicit justification for the rating")
    notes: Optional[str] = None
    supporting_finding_ids: List[str] = Field(default_factory=list, description="IDs/keys of findings justifying this rating")
    supporting_gap_ids: List[str] = Field(default_factory=list, description="IDs of resolved gaps informing this score")
    supporting_evidence_ids: List[str] = Field(default_factory=list, description="IDs of verified research claims")
    status: str = Field("verified", description="'verified' or 'insufficient_evidence'")


class MatrixResultOption(BaseModel):
    option_id: str
    option_name: str
    weighted_score: float = Field(..., description="Deterministic weighted sum: sum(weight * rating) / 100")
    normalized_score: float = Field(..., description="Score normalized as percentage of maximum possible")
    rank: int = Field(..., description="Rank among options (1 is highest)")
    criteria_scores: Dict[str, float] = Field(default_factory=dict, description="Criterion ID -> raw rating")
    criteria_weighted_scores: Dict[str, float] = Field(default_factory=dict, description="Criterion ID -> (weight * rating) / 100")


class CanonicalDecisionResult(BaseModel):
    decision_id: int
    version: int = 1
    domain: str = Field("BUSINESS", description="Classified decision domain (REAL_ESTATE, FINANCE, SOFTWARE, etc.)")
    selected_frameworks: List[str] = Field(default_factory=list)
    options: List[MatrixOption] = Field(default_factory=list)
    criteria: List[MatrixCriterion] = Field(default_factory=list)
    ratings: List[MatrixScoreItem] = Field(default_factory=list)
    results: List[MatrixResultOption] = Field(default_factory=list)
    winner_option_id: str
    winner_option_name: str
    winner_score: float
    winner_rank: int = 1
    decision_status: str = Field("READY", description="'READY', 'CONDITIONAL', or 'NOT_READY'")
    unresolved_critical_gap_ids: List[str] = Field(default_factory=list)
    critical_conditions: List[str] = Field(default_factory=list)
    is_stale: bool = Field(False, description="True if upstream findings/gaps were modified since evaluation")
    override: Optional[Dict[str, Any]] = Field(None, description="Structured override metadata if winner was formally overridden")


class DecisionMatrixAnalysis(BaseModel):
    applicable: bool = Field(True, description="Whether Weighted Decision Matrix is applicable")
    inapplicability_reason: Optional[str] = None
    scale_min: float = Field(1.0, description="Minimum rating on scale")
    scale_max: float = Field(10.0, description="Maximum rating on scale")
    criteria: List[MatrixCriterion] = Field(default_factory=list)
    options: List[MatrixOption] = Field(default_factory=list)
    ratings: List[MatrixScoreItem] = Field(default_factory=list)
    results: List[MatrixResultOption] = Field(default_factory=list, description="Deterministic calculated scores and ranks")
    winner_option_id: Optional[str] = None
    winner_option_name: Optional[str] = None
    sensitivity_notes: Optional[str] = None
    canonical_result: Optional[CanonicalDecisionResult] = None
    is_stale: bool = Field(False, description="True if upstream state changed since last evaluation")


class MatrixEvaluationRequest(BaseModel):
    criteria: List[MatrixCriterion]
    options: List[MatrixOption]
    ratings: List[MatrixScoreItem]
    scale_min: float = 1.0
    scale_max: float = 10.0


class MatrixEvaluationResponse(BaseModel):
    valid: bool
    scale_min: float
    scale_max: float
    total_weight: float
    criteria: List[MatrixCriterion]
    options: List[MatrixOption]
    ratings: List[MatrixScoreItem]
    results: List[MatrixResultOption]
    winner_option_id: Optional[str] = None
    winner_option_name: Optional[str] = None


# --- 4. Five Whys ---
class WhyStep(BaseModel):
    step_number: int = Field(..., ge=1, le=5, description="Level of the why sequence (1 to 5)")
    why_question: str = Field(..., description="The specific iterative question: 'Why did [previous statement] occur?'")
    answer: str = Field(..., description="Answer grounded in facts or marked as unknown")
    is_known_fact: bool = Field(True, description="False if this step requires validation")
    evidence_reference: Optional[str] = Field(None, description="Direct quote or source from input context")


class FiveWhysAnalysis(BaseModel):
    applicable: bool = Field(True, description="Whether Five Whys is applicable")
    inapplicability_reason: Optional[str] = None
    problem_statement: str = Field(..., description="Starting symptom/incident statement")
    steps: List[WhyStep] = Field(default_factory=list, description="Sequential iterative whys")
    root_cause: Optional[str] = Field(
        None,
        description="Identified root cause. Invariant: Never invented; marked as 'Unverified Root Cause' if not directly proven"
    )
    is_root_cause_verified: bool = Field(False, description="True only if root cause is directly substantiated by facts")
    countermeasures: List[str] = Field(
        default_factory=list, description="Actionable countermeasures targeting the root cause"
    )


# --- 5. Decision Tree ---
class DecisionTreeBranch(BaseModel):
    branch_id: str
    label: str = Field(..., description="Action, branch name, or scenario")
    probability: Optional[float] = Field(
        None,
        ge=0.0,
        le=1.0,
        description="Probability (0.0 to 1.0). Invariant: Strictly None if unknown; never invented!"
    )
    is_probability_estimated: bool = Field(False, description="True if provided by user; False if unknown")
    payoff: Optional[float] = Field(None, description="Financial or utility payoff/value if available")
    payoff_unit: Optional[str] = Field(None, description="e.g. 'USD', 'Points', 'Hours'")
    outcome_description: str = Field(..., description="Scenario description")
    sub_branches: List["DecisionTreeBranch"] = Field(default_factory=list)


DecisionTreeBranch.model_rebuild()


class DecisionTreeNode(BaseModel):
    node_id: str
    node_type: str = Field(..., description="'decision', 'chance', or 'terminal'")
    label: str
    description: Optional[str] = ""
    branches: List[DecisionTreeBranch] = Field(default_factory=list)
    expected_value: Optional[float] = Field(
        None,
        description="Deterministic expected value. Strictly None if probabilities or payoffs are missing"
    )


class DecisionTreeAnalysis(BaseModel):
    applicable: bool = Field(True, description="Whether Decision Tree is applicable")
    inapplicability_reason: Optional[str] = None
    root_question: str = Field(..., description="Primary choice question")
    nodes: List[DecisionTreeNode] = Field(default_factory=list)
    has_deterministic_probabilities: bool = Field(
        False, description="True ONLY if valid probabilities summing to 1.0 are present"
    )
    expected_values_by_option: Dict[str, float] = Field(
        default_factory=dict, description="Option name/ID -> deterministic Expected Value"
    )
    probabilities_note: str = Field(
        ...,
        description="Explanation of probability status. Invariant: Highlights that unstated probabilities are not invented."
    )
    best_expected_value_option: Optional[str] = None


# --- Overall Framework Analysis Request & Response ---
class FrameworkAnalysisRequest(BaseModel):
    selected_frameworks: Optional[List[str]] = Field(
        None,
        description="Frameworks to run: 'six_hats', 'swot', 'decision_matrix', 'five_whys', 'decision_tree'. Null runs all."
    )
    matrix_custom_criteria: Optional[List[MatrixCriterion]] = None
    matrix_custom_options: Optional[List[MatrixOption]] = None
    matrix_custom_ratings: Optional[List[MatrixScoreItem]] = None
    force_mock: bool = Field(False, description="Force deterministic mock mode for testing")


class RecommendedTechnique(BaseModel):
    framework_id: str = Field(..., description="'decision_matrix', 'six_hats', 'swot', 'five_whys', or 'decision_tree'")
    role: str = Field("primary_evaluation", description="Role: 'primary_evaluation', 'risk_stress_test', 'strategic_alignment', 'root_cause_diagnosis', 'scenario_branching'")
    role_label: str = Field("Primary Focus", description="Human-readable label, e.g. 'Primary Trade-Off Engine', 'Adversarial Stress-Test'")
    validation_reason: str = Field(..., description="Specific justification why this technique is chosen for this problem")
    priority: int = Field(1, description="Order / priority (1 = primary, 2 = secondary, etc.)")


class FrameworkAnalysisResponse(BaseModel):
    decision_id: int
    evaluated_at: str
    selected_frameworks: List[str]
    recommended_framework: Optional[str] = Field(None, description="Primary recommended framework ID")
    recommended_techniques: List[RecommendedTechnique] = Field(
        default_factory=list,
        description="Curated N techniques validated specifically for this decision context",
    )
    methodology_rationale: Optional[str] = Field(
        None,
        description="High-level synthesis explaining why this specific ensemble of N techniques was selected",
    )
    six_hats: Optional[SixHatsAnalysis] = None
    swot: Optional[SWOTAnalysis] = None
    decision_matrix: Optional[DecisionMatrixAnalysis] = None
    five_whys: Optional[FiveWhysAnalysis] = None
    decision_tree: Optional[DecisionTreeAnalysis] = None
    summary_insights: List[str] = Field(default_factory=list)
    canonical_result: Optional[CanonicalDecisionResult] = None
    is_stale: bool = Field(False, description="True if upstream data was modified after this evaluation")
    domain: Optional[str] = Field("BUSINESS", description="Decision domain classification")
    message: Optional[str] = None


# ==========================================
# Phase 10: Final Decision Synthesis & Roadmap Schemas
# ==========================================

class AlternativeOption(BaseModel):
    name: str = Field(..., description="Name of option or alternative")
    description: str = Field(..., description="Brief overview of the alternative")
    pros: List[str] = Field(default_factory=list, description="Direct advantages")
    cons: List[str] = Field(default_factory=list, description="Downsides or risks")
    tradeoffs: str = Field(..., description="Strategic trade-offs involved")
    is_recommended: bool = Field(False, description="Whether this is the recommended path")
    why_not_recommended: Optional[str] = Field(None, description="Reason if not chosen or deferred")


class SupportingEvidenceItem(BaseModel):
    claim: str = Field(..., description="The factual claim supporting the synthesis")
    source_title: Optional[str] = Field(None, description="Actual cited source title (never invented)")
    source_url: Optional[str] = Field(None, description="Source URL if from research")
    evidence_type: str = Field(
        "user_fact",
        description="'user_fact' (user-reported), 'document_excerpt' (uploaded document), 'research_claim' (externally verified), 'assumption', 'framework_metric' (AI inference), or 'conflicting_or_unknown'",
    )
    reliability: Optional[str] = Field(None, description="'high', 'medium', or 'low'")


class AssumptionItem(BaseModel):
    assumption: str = Field(..., description="Assumption statement")
    is_verified: bool = Field(False, description="True only if confirmed by facts or research")
    impact_if_false: str = Field(..., description="Potential consequence if this assumption fails")


class RiskMitigationItem(BaseModel):
    risk: str = Field(..., description="Identified threat or failure mode")
    severity: str = Field("medium", description="'low', 'medium', 'high', or 'critical'")
    mitigation: str = Field(..., description="Specific preventative action")
    contingency_plan: str = Field(..., description="Fallback action if risk materializes")


class CounterargumentItem(BaseModel):
    argument: str = Field(..., description="Steel-manned counterargument or objection")
    rebuttal_or_concession: str = Field(..., description="Rebuttal or thoughtful concession")


class ConfidenceAssessment(BaseModel):
    level: str = Field("MEDIUM", description="'HIGH', 'MEDIUM', or 'LOW'")
    score: Optional[float] = Field(None, description="Optional mathematical score if defined, never fabricated")
    status: str = Field("CONDITIONAL", description="'READY', 'CONDITIONAL', or 'NOT_READY'")
    rationale: str = Field(..., description="Why this confidence status was assigned")
    limitations: List[str] = Field(
        default_factory=list,
        description="Explicit limitations, unresolved unknowns, or missing information"
    )


class RoadmapTask(BaseModel):
    task_id: str = Field(..., description="Unique task identifier, e.g. task-1")
    title: str = Field(..., description="Short actionable task title")
    description: str = Field("", description="Detailed task requirements")
    owner_role: str = Field("Lead", description="Role or team responsible")
    timeline: str = Field("Week 1", description="Target timeframe or milestone")
    dependencies: List[str] = Field(default_factory=list, description="List of prerequisite task IDs")
    success_criteria: str = Field("", description="Objective completion definition")
    is_completed: bool = Field(False, description="Completion toggle")
    source_type: Optional[str] = Field(None, description="'gap', 'risk', 'condition', or 'framework'")
    source_ids: List[str] = Field(default_factory=list, description="IDs of origin gaps, risks, or conditions")
    depends_on_gap_ids: List[str] = Field(default_factory=list, description="Gap IDs that must be resolved for this task")
    depends_on_risk_ids: List[str] = Field(default_factory=list, description="Risk IDs addressed by this task")
    depends_on_condition_ids: List[str] = Field(default_factory=list, description="Condition IDs addressed by this task")
    reason: Optional[str] = Field(None, description="Explicit justification for why this task exists in the roadmap")


class RoadmapPhase(BaseModel):
    phase_id: str = Field(..., description="Unique phase identifier, e.g. phase-1")
    title: str = Field(..., description="Phase title, e.g. Phase 1: Pre-Commitment & Pilot")
    timeline: str = Field("Week 1-2", description="Phase duration")
    description: str = Field("", description="Phase goal")
    tasks: List[RoadmapTask] = Field(default_factory=list, description="Ordered tasks for this phase")


class RoadmapData(BaseModel):
    title: str = Field("Implementation Roadmap", description="Roadmap title")
    phases: List[RoadmapPhase] = Field(default_factory=list)
    start_date: Optional[str] = Field(None, description="Leadership project kickoff anchor date, e.g. '2026-11-15'")
    kickoff_date: Optional[str] = Field(None, description="Leadership project kickoff anchor date")


class ReceiptLineItem(BaseModel):
    item_name: str = Field(..., description="Name of the cost vector / expense avoided")
    category: str = Field(..., description="FinOps category (e.g. Payroll, Cloud Infra, Vendor Licensing, Compliance)")
    unit_basis: str = Field(..., description="Calculation basis (e.g. '3 months @ ₹10.5L/mo pod burn', '40TB Egress + Commit Lock')")
    amount_inr: str = Field(..., description="Estimated cost amount in INR (e.g. '₹31.50 Lakh')")
    rationale: str = Field(..., description="Specific operational rationale explaining why this cost was avoided")


class BlunderReceipt(BaseModel):
    receipt_id: str = Field(..., description="Unique financial voucher identifier, e.g. 'RCP-DEC-0042-FINOPS'")
    decision_type: str = Field(..., description="Classified archetype (e.g. CLOUD_MIGRATION, ARCHITECTURE_REWRITE, BUILD_VS_BUY)")
    total_capital_at_risk: str = Field(..., description="Sum total of all line items protected")
    line_items: List[ReceiptLineItem] = Field(default_factory=list, description="Itemized financial line items")
    currency: str = Field("INR", description="Financial currency token")
    audit_standard: str = Field("DecisionLens Munshi FinOps Standard v2.1", description="Governance standard used for audit")


class BlunderShield(BaseModel):
    capital_at_risk_saved: str = Field(..., description="Estimated direct capital at risk prevented (e.g. ₹45L – ₹65L)")
    developer_sprints_saved: str = Field(..., description="Estimated engineering velocity saved (e.g. 4 – 6 Sprints)")
    prevented_fatal_trap: str = Field(..., description="The primary structural decision trap neutralized")
    risk_reduction_rationale: str = Field(..., description="Operational rationale explaining risk reduction")
    receipt: Optional[BlunderReceipt] = Field(None, description="Itemized financial receipt breaking down capital at risk line items")


class DecisionSynthesis(BaseModel):
    decision_id: int
    synthesis_type: str = Field(
        "recommendation",
        description="'recommendation' if decision is conclusive, or 'conditional_next_step' if critical unknowns remain"
    )
    decision_status: str = Field("READY", description="'READY', 'CONDITIONAL', or 'NOT_READY'")
    headline: str = Field(..., description="Executive summary statement")
    recommendation_text: str = Field(..., description="Comprehensive strategic recommendation")
    conditional_triggers: List[str] = Field(
        default_factory=list,
        description="Conditions that must be met or triggers that pivot the path"
    )
    alternatives_considered: List[AlternativeOption] = Field(default_factory=list)
    supporting_evidence: List[SupportingEvidenceItem] = Field(default_factory=list)
    assumptions: List[AssumptionItem] = Field(default_factory=list)
    risks_and_mitigations: List[RiskMitigationItem] = Field(default_factory=list)
    counterarguments: List[CounterargumentItem] = Field(default_factory=list)
    confidence_assessment: ConfidenceAssessment
    roadmap: RoadmapData
    canonical_result: Optional[CanonicalDecisionResult] = None
    domain: str = Field("BUSINESS", description="Classified decision domain")
    is_stale: bool = Field(False, description="True if upstream data was modified after this synthesis")
    created_at: str
    version: int = 1
    override: Optional[Dict[str, Any]] = Field(None, description="Leadership sovereign override metadata")
    blunder_shield: Optional[BlunderShield] = Field(None, description="Quantified capital-at-risk and velocity insurance metrics")


class OverrideRequest(BaseModel):
    overridden_winner: Optional[str] = None
    reason: Optional[str] = None
    revert_to_ai: bool = False


class SynthesisRequest(BaseModel):
    user_priorities: Optional[List[str]] = Field(
        None,
        description="Explicit user strategic priorities (e.g. ['minimize cost', 'maximize speed', 'maintain full autonomy'])"
    )
    force_mock: bool = Field(False, description="Force deterministic mock mode for testing")


class RoadmapUpdateRequest(BaseModel):
    title: Optional[str] = Field(None, description="Optional updated roadmap title")
    phases: List[RoadmapPhase] = Field(..., description="Updated phases and tasks")
    start_date: Optional[str] = Field(None, description="Optional kickoff date")
    kickoff_date: Optional[str] = Field(None, description="Optional kickoff date")


class SnapshotSummary(BaseModel):
    id: int
    decision_id: int
    version: int
    title: str
    synthesis_type: str
    headline: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SnapshotDetail(BaseModel):
    id: int
    decision_id: int
    version: int
    title: str
    synthesis_type: str
    headline: str
    recommendation: Dict[str, Any]
    framework_snapshot: Dict[str, Any]
    input_snapshot: Dict[str, Any]
    gaps_snapshot: Dict[str, Any]
    research_snapshot: Dict[str, Any]
    user_priorities: List[str]
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==========================================
# Post-Decision Follow-up & Outcome Schemas
# ==========================================

class DecisionOutcomeCreate(BaseModel):
    implementation_status: str = Field(
        "implemented_as_recommended",
        description="One of: implemented_as_recommended, pivoted_to_alternative, delayed, abandoned",
    )
    chosen_option: Optional[str] = Field(None, description="The option actually adopted and implemented")
    utility_rating: int = Field(5, ge=1, le=5, description="Client utility score from 1 to 5 stars")
    predicted_vs_actual: Optional[Dict[str, Any]] = Field(
        default_factory=dict, description="Metric comparisons (e.g. cost, latency, timeline)"
    )
    unexpected_challenges: Optional[List[str]] = Field(
        default_factory=list, description="Surprise failure modes or obstacles encountered in production"
    )
    what_worked_well: Optional[str] = Field("", description="What succeeded during rollout")
    lessons_learned: Optional[str] = Field("", description="Strategic lessons for subsequent organizational decisions")
    would_recommend_tool: Optional[bool] = Field(True, description="Would recommend this structured decision process")
    days_since_decision: Optional[int] = Field(30, ge=0, description="Estimated days elapsed since decision was made")


class DecisionOutcomeResponse(BaseModel):
    id: int
    decision_id: int
    owner_id: int
    implementation_status: str
    chosen_option: str
    utility_rating: int
    predicted_vs_actual: Dict[str, Any]
    unexpected_challenges: List[str]
    what_worked_well: str
    lessons_learned: str
    would_recommend_tool: bool
    days_since_decision: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FolderOutcomesInsights(BaseModel):
    total_decisions: int
    total_outcomes_recorded: int
    average_utility_rating: float
    implementation_rate_pct: float
    common_lessons: List[str]
    unforeseen_pitfalls: List[str]


# --- Member & Workspace Collaborator Schemas ---
class MemberResponse(BaseModel):
    id: int
    folder_id: int
    user_id: Optional[int] = None
    email: str
    display_name: Optional[str] = None
    role: str = "editor"  # owner, editor, reviewer, viewer
    authority_role: str = "General / Team"  # DevOps / SRE, Lead Architect, Security & Compliance, Product Manager
    status: str = "active"  # active, invited
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class MemberCreate(BaseModel):
    email: EmailStr
    display_name: Optional[str] = None
    role: Optional[str] = "editor"
    authority_role: Optional[str] = "General / Team"


# --- Meeting Takeaways & Executive Minutes Schemas ---
class ActionItem(BaseModel):
    task: str
    owner: str = "Unassigned"
    priority: str = "medium"
    deadline: str = "TBD"


class SilentRiskItem(BaseModel):
    role: str
    category: str
    note: str
    severity: str = "high"


class MeetingTakeawaysRequest(BaseModel):
    notes: Optional[List[dict]] = None
    transcript: Optional[str] = None
    agenda: Optional[str] = None
    force_mock: Optional[bool] = False


class MeetingTakeawaysResponse(BaseModel):
    decision_id: int
    meeting_title: str
    executive_summary: str
    decisions_made: List[str]
    hidden_risks: List[SilentRiskItem]
    action_items: List[ActionItem]
    unresolved_questions: List[str]
    slack_markdown: str
    email_body: str


class RagQueryRequest(BaseModel):
    query: str
    top_k: int = 3


class RagSearchResultItem(BaseModel):
    id: str
    content: str
    score: float
    document_name: Optional[str] = "Document"
    metadata: Optional[dict] = None


class RagQueryResponse(BaseModel):
    decision_id: int
    query: str
    count: int
    results: List[RagSearchResultItem]


class RagStatusResponse(BaseModel):
    decision_id: int
    has_indexed_documents: bool
    chunk_count: int
    storage_engine: str = "supabase_pgvector"
    document_count: int = 0
    transcript_indexed: bool = False
    transcript_chunks: int = 0
    embedding_model: Optional[str] = None
    semantic: bool = False
    stale_chunks: int = 0


class RagAskRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=1000)
    top_k: int = Field(5, ge=1, le=8)


class RagCitation(BaseModel):
    index: int
    chunk_id: str
    document_name: str = "Attached document"
    attachment_id: Optional[int] = None
    content: str
    score: float = 0.0


class RagAskResponse(BaseModel):
    decision_id: int
    question: str
    answer: str
    covered: bool
    citations: List[RagCitation] = []
    documents_used: int = 0
    documents_indexed: int = 0
    engine: str = "none"
    embedding_model: Optional[str] = None
    semantic: bool = False


class RagReindexResponse(BaseModel):
    decisions_reindexed: int
    chunk_count: int
    embedding_model: Optional[str] = None
    semantic: bool = False
    failed_decision_ids: List[int] = []


class RagPrecedentOutcome(BaseModel):
    implementation_status: Optional[str] = None
    chosen_option: Optional[str] = None
    utility_rating: Optional[int] = None
    lessons_learned: Optional[str] = None
    unexpected_challenges: List[str] = []


class RagPrecedentItem(BaseModel):
    id: int
    title: str
    domain: str = "GENERAL"
    folder_id: Optional[int] = None
    folder_name: Optional[str] = None
    same_folder: bool = False
    record_type: str = "decision"
    created_at: Optional[str] = None
    problem_statement: str = ""
    verdict_headline: Optional[str] = None
    verdict_winner: Optional[str] = None
    verdict_summary: str = ""
    outcome_signal: str = "no_outcome_logged"
    outcome_info: Optional[RagPrecedentOutcome] = None
    similarity_score: float = 0.0
    outcome_boost: float = 0.0
    relevance_score: float = 0.0


class RagPrecedentsResponse(BaseModel):
    decision_id: int
    count: int
    embedding_model: Optional[str] = None
    semantic: bool = False
    precedents: List[RagPrecedentItem] = []


class DomainKnowledgeCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=255)
    content: str = Field(..., min_length=10, max_length=6000)
    domain: str = Field("business", min_length=2, max_length=50)
    sub_domain: str = Field("", max_length=80)
    jurisdiction: str = Field("GLOBAL", min_length=2, max_length=30)
    stage: str = Field("all", max_length=30)  # all, gaps, maut, synthesis
    severity: str = Field("high", max_length=20)  # critical, high, medium, low
    scope: str = Field("user", max_length=30)  # user, workspace
    folder_id: Optional[int] = None
    red_flag_question: Optional[str] = Field(None, max_length=600)
    trigger_keywords: List[str] = Field(default_factory=list)
    source_url: Optional[str] = Field(None, max_length=500)
    priority_weight: float = Field(1.25, ge=0.5, le=2.0)


class DomainKnowledgeUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=3, max_length=255)
    content: Optional[str] = Field(None, min_length=10, max_length=6000)
    domain: Optional[str] = Field(None, min_length=2, max_length=50)
    sub_domain: Optional[str] = Field(None, max_length=80)
    jurisdiction: Optional[str] = Field(None, min_length=2, max_length=30)
    stage: Optional[str] = Field(None, max_length=30)
    severity: Optional[str] = Field(None, max_length=20)
    red_flag_question: Optional[str] = Field(None, max_length=600)
    trigger_keywords: Optional[List[str]] = None
    source_url: Optional[str] = Field(None, max_length=500)
    priority_weight: Optional[float] = Field(None, ge=0.5, le=2.0)
    is_active: Optional[bool] = None


class DomainKnowledgeResponse(BaseModel):
    id: int
    owner_id: Optional[int] = None
    folder_id: Optional[int] = None
    scope: str
    domain: str
    sub_domain: str = ""
    jurisdiction: str = "GLOBAL"
    stage: str = "all"
    severity: str = "high"
    title: str
    content: str
    red_flag_question: Optional[str] = None
    trigger_keywords: List[str] = []
    source_url: Optional[str] = None
    source_outcome_id: Optional[int] = None
    priority_weight: float = 1.25
    is_active: bool = True
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class DomainPlaybookMarkdownImport(BaseModel):
    markdown_text: str = Field(..., min_length=20, max_length=50000)
    domain: str = Field("business", min_length=2, max_length=50)
    jurisdiction: str = Field("GLOBAL", min_length=2, max_length=30)
    stage: str = Field("all", max_length=30)
    severity: str = Field("high", max_length=20)
    folder_id: Optional[int] = None
    source_url: Optional[str] = Field(None, max_length=500)


class PromoteOutcomeToRuleRequest(BaseModel):
    title: Optional[str] = Field(None, min_length=3, max_length=255)
    domain: Optional[str] = Field(None, max_length=50)
    sub_domain: str = Field("", max_length=80)
    jurisdiction: str = Field("GLOBAL", max_length=30)
    stage: str = Field("all", max_length=30)
    severity: str = Field("high", max_length=20)
    scope: str = Field("workspace", max_length=30)
    red_flag_question: Optional[str] = Field(None, max_length=600)
    trigger_keywords: List[str] = Field(default_factory=list)


class DomainKnowledgeRetrieveRequest(BaseModel):
    query: str = Field(..., min_length=3, max_length=2000)
    decision_id: Optional[int] = None
    stage: str = Field("all", max_length=30)
    top_k: int = Field(5, ge=1, le=10)
    include_live_search: bool = False


class DomainKnowledgeRetrieveResponse(BaseModel):
    weighted_domains: List[dict] = []
    jurisdictions: List[str] = []
    volatile_signals: List[str] = []
    count: int = 0
    results: List[RagSearchResultItem] = []


# ==========================================
# Google Meet Bot & Private Chat Schemas
# ==========================================

class GoogleMeetJoinRequest(BaseModel):
    meet_url: str = Field(..., description="Google Meet URL (e.g. https://meet.google.com/abc-defg-hij)")
    bot_name: Optional[str] = Field("DecisionLens Bot", description="Name of the bot entering the meeting")
    language: Optional[str] = Field("en", description="Spoken meeting language (en/hi)")
    recording_enabled: Optional[bool] = Field(True, description="Enable recording / audio capture")
    distraction_filtering: Optional[bool] = Field(True, description="Filter tangents and chit-chat")
    force_new: Optional[bool] = Field(False, description="Close any prior active session and start a fresh meeting session")


class GoogleMeetSpeechStreamRequest(BaseModel):
    text: str = Field(..., description="Transcribed speech segment")
    speaker: Optional[str] = Field("Speaker", description="Identified speaker name or role")
    timestamp: Optional[str] = Field(None, description="Time marker (e.g. 10:14)")
    is_final: Optional[bool] = Field(True, description="Whether this segment is final or interim")


class PrivateChatMessageCreate(BaseModel):
    message: str = Field(..., min_length=2, description="Private reason, concern, fact, or opinion")
    author_name: Optional[str] = Field("Anonymous", description="Optional participant name")
    author_role: Optional[str] = Field("Participant", description="Participant team role (e.g. DevOps, QA, Lead)")
    is_anonymous: Optional[bool] = Field(True, description="If True, hides identity in downstream reports")
    category: Optional[str] = Field("concern", description="concern, fact, opinion, alternative, constraint")
    impact_level: Optional[str] = Field("high", description="critical, high, medium, low")


class PrivateChatMessageResponse(BaseModel):
    id: int
    decision_id: int
    session_id: Optional[int] = None
    author_name: str
    author_role: str
    is_anonymous: bool
    category: str
    message: str
    bot_response: str = ""
    impact_level: str = "high"
    status: str = "active"
    created_at: datetime


class GoogleMeetBotSessionResponse(BaseModel):
    id: int
    decision_id: int
    meet_url: str
    bot_name: str
    status: str
    language: str
    recording_enabled: bool
    distraction_filtering_enabled: bool
    started_at: datetime
    ended_at: Optional[datetime] = None
    raw_transcript: str = ""
    cleaned_transcript: str = ""
    participant_count: int = 1
    private_chat_token: str
    private_chat_url: Optional[str] = None
    private_message_count: int = 0
    runner_note: Optional[str] = None
    audio_chunks_received: int = 0
    pending_chunks: int = 0
    buffered_seconds: int = 0
    created_at: datetime
    updated_at: datetime


class BotFinishAndAnalyzeResponse(BaseModel):
    session: GoogleMeetBotSessionResponse
    transcript: str
    tangents_filtered_count: int = 0
    signal_ratio: float = 1.0
    private_inputs_count: int = 0
    structured_findings: Optional[StructuredFindings] = None
    message: str = "Meeting completed and structured analysis generated successfully."


class PublicBotInviteInfo(BaseModel):
    session_id: int
    decision_id: int
    decision_title: str
    meet_url: str
    bot_name: str
    status: str
    token: str


class DecisionAskRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=2000)
    history: Optional[List[Dict[str, str]]] = None
    force_mock: bool = False


class DecisionAskResponse(BaseModel):
    question: str
    answer: str
    grounded_sources: List[str] = []
    provider: str = "deterministic"

