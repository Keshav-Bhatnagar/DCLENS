from datetime import datetime, timezone
from typing import List, Optional
from sqlalchemy import (
    String, Text, DateTime, ForeignKey, JSON, Boolean, Float
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


def utc_now() -> datetime:
    """Return timezone-aware current UTC datetime."""
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(
        String(255), unique=True, index=True, nullable=False
    )
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    oauth_provider: Mapped[Optional[str]] = mapped_column(String(50), nullable=True, default=None)
    avatar_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True, default=None)
    display_name: Mapped[Optional[str]] = mapped_column(String(150), nullable=True, default=None)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )

    folders: Mapped[List["Folder"]] = relationship(
        "Folder", back_populates="owner", cascade="all, delete-orphan", passive_deletes=True
    )
    decisions: Mapped[List["Decision"]] = relationship(
        "Decision", back_populates="owner", cascade="all, delete-orphan", passive_deletes=True
    )

    def __repr__(self) -> str:
        return f"<User id={self.id} email={self.email}>"


class Folder(Base):
    __tablename__ = "folders"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    owner_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    color: Mapped[str] = mapped_column(String(30), default="#4F46E5")
    domain: Mapped[Optional[str]] = mapped_column(String(50), nullable=True, default=None)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    owner: Mapped["User"] = relationship("User", back_populates="folders")
    decisions: Mapped[List["Decision"]] = relationship(
        "Decision", back_populates="folder", cascade="all, delete-orphan", passive_deletes=True
    )
    members: Mapped[List["FolderMember"]] = relationship(
        "FolderMember", back_populates="folder", cascade="all, delete-orphan", passive_deletes=True
    )

    def __repr__(self) -> str:
        return f"<Folder id={self.id} name={self.name} owner_id={self.owner_id}>"

class FolderMember(Base):
    __tablename__ = "folder_members"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    folder_id: Mapped[int] = mapped_column(
        ForeignKey("folders.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    display_name: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    role: Mapped[str] = mapped_column(String(50), default="editor")  # owner, editor, reviewer, viewer
    authority_role: Mapped[str] = mapped_column(String(50), default="General / Team")  # DevOps / SRE, Lead Architect, etc.
    status: Mapped[str] = mapped_column(String(30), default="active")  # active, invited
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )

    folder: Mapped["Folder"] = relationship("Folder", back_populates="members")
    user: Mapped[Optional["User"]] = relationship("User")

    def __repr__(self) -> str:
        return f"<FolderMember id={self.id} folder_id={self.folder_id} email={self.email} role={self.role}>"



class Decision(Base):
    __tablename__ = "decisions"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    owner_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    folder_id: Mapped[int] = mapped_column(
        ForeignKey("folders.id", ondelete="CASCADE"), index=True, nullable=False
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    problem_statement: Mapped[str] = mapped_column(Text, default="", nullable=False)
    record_type: Mapped[str] = mapped_column(String(30), default="decision")  # "decision" or "meeting"
    status: Mapped[str] = mapped_column(String(40), default="draft")  # draft, evaluating, conditional, decided, archived
    domain: Mapped[str] = mapped_column(String(50), default="AUTO", nullable=False)  # REAL_ESTATE, FINANCE, SOFTWARE, etc.
    domain_source: Mapped[str] = mapped_column(String(50), default="manual", nullable=True)  # manual, inherited, ai_detected
    domain_confidence: Mapped[float] = mapped_column(Float, default=1.0, nullable=True)  # 0.0 - 1.0
    language: Mapped[str] = mapped_column(String(10), default="en")  # "en" or "hi"
    raw_input: Mapped[str] = mapped_column(Text, default="", nullable=False)
    transcript: Mapped[str] = mapped_column(Text, default="", nullable=False)
    transcript_reviewed: Mapped[bool] = mapped_column(Boolean, default=False)
    points: Mapped[dict] = mapped_column(JSON, default=dict)
    points_reviewed: Mapped[bool] = mapped_column(Boolean, default=False)
    fault_lines: Mapped[dict] = mapped_column(JSON, default=dict)
    gaps: Mapped[dict] = mapped_column(JSON, default=dict)
    research: Mapped[dict] = mapped_column(JSON, default=dict)
    analysis: Mapped[dict] = mapped_column(JSON, default=dict)
    recommendation: Mapped[dict] = mapped_column(JSON, default=dict)
    roadmap: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    owner: Mapped["User"] = relationship("User", back_populates="decisions")
    folder: Mapped["Folder"] = relationship("Folder", back_populates="decisions")
    attachments: Mapped[List["Attachment"]] = relationship(
        "Attachment", back_populates="decision", cascade="all, delete-orphan", passive_deletes=True
    )
    audio_recordings: Mapped[List["AudioRecording"]] = relationship(
        "AudioRecording", back_populates="decision", cascade="all, delete-orphan", passive_deletes=True
    )
    snapshots: Mapped[List["AnalysisSnapshot"]] = relationship(
        "AnalysisSnapshot", back_populates="decision", cascade="all, delete-orphan", passive_deletes=True
    )
    roadmaps: Mapped[List["RoadmapRecord"]] = relationship(
        "RoadmapRecord", back_populates="decision", cascade="all, delete-orphan", passive_deletes=True
    )
    outcomes: Mapped[List["DecisionOutcome"]] = relationship(
        "DecisionOutcome", back_populates="decision", cascade="all, delete-orphan", passive_deletes=True,
        order_by="desc(DecisionOutcome.created_at)"
    )
    document_chunks: Mapped[List["DecisionDocumentChunk"]] = relationship(
        "DecisionDocumentChunk", back_populates="decision", cascade="all, delete-orphan", passive_deletes=True
    )
    bot_sessions: Mapped[List["GoogleMeetBotSession"]] = relationship(
        "GoogleMeetBotSession", back_populates="decision", cascade="all, delete-orphan", passive_deletes=True
    )
    private_inputs: Mapped[List["MeetingPrivateInput"]] = relationship(
        "MeetingPrivateInput", back_populates="decision", cascade="all, delete-orphan", passive_deletes=True
    )

    def __repr__(self) -> str:
        return f"<Decision id={self.id} title={self.title} folder_id={self.folder_id}>"


class Attachment(Base):
    __tablename__ = "attachments"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    owner_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    decision_id: Mapped[int] = mapped_column(
        ForeignKey("decisions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_path: Mapped[str] = mapped_column(String(500), nullable=False)
    media_type: Mapped[str] = mapped_column(String(100), nullable=False)
    file_size: Mapped[int] = mapped_column(default=0, nullable=False)
    extracted_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )

    decision: Mapped["Decision"] = relationship("Decision", back_populates="attachments")

    def __repr__(self) -> str:
        return f"<Attachment id={self.id} original_name={self.original_name}>"


class DecisionDocumentChunk(Base):
    __tablename__ = "decision_document_chunks"

    id: Mapped[str] = mapped_column(String(255), primary_key=True)
    decision_id: Mapped[int] = mapped_column(
        ForeignKey("decisions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    attachment_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("attachments.id", ondelete="CASCADE"), index=True, nullable=True
    )
    document_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    chunk_index: Mapped[int] = mapped_column(default=0, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    metadata_json: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )

    decision: Mapped["Decision"] = relationship("Decision", back_populates="document_chunks")

    def __repr__(self) -> str:
        return f"<DecisionDocumentChunk id={self.id} doc={self.document_name} idx={self.chunk_index}>"


class AudioRecording(Base):
    __tablename__ = "audio_recordings"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    owner_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    decision_id: Mapped[int] = mapped_column(
        ForeignKey("decisions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    original_path: Mapped[str] = mapped_column(String(500), nullable=False)
    enhanced_path: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    media_type: Mapped[str] = mapped_column(String(100), default="audio/wav")
    duration_seconds: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    file_size: Mapped[int] = mapped_column(default=0, nullable=False)
    language: Mapped[str] = mapped_column(String(10), default="en")
    used_enhanced: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )

    decision: Mapped["Decision"] = relationship("Decision", back_populates="audio_recordings")

    def __repr__(self) -> str:
        return f"<AudioRecording id={self.id} filename={self.original_filename} decision_id={self.decision_id}>"


class AnalysisSnapshot(Base):
    __tablename__ = "analysis_snapshots"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    decision_id: Mapped[int] = mapped_column(
        ForeignKey("decisions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    owner_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    version: Mapped[int] = mapped_column(default=1, nullable=False)
    title: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    synthesis_type: Mapped[str] = mapped_column(String(50), default="recommendation", nullable=False)
    headline: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    recommendation: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    framework_snapshot: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    input_snapshot: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    gaps_snapshot: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    research_snapshot: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    user_priorities: Mapped[List[str]] = mapped_column(JSON, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )

    decision: Mapped["Decision"] = relationship("Decision", back_populates="snapshots")
    roadmaps: Mapped[List["RoadmapRecord"]] = relationship("RoadmapRecord", back_populates="snapshot")

    def __repr__(self) -> str:
        return f"<AnalysisSnapshot id={self.id} decision_id={self.decision_id} v={self.version}>"


class RoadmapRecord(Base):
    __tablename__ = "roadmaps"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    decision_id: Mapped[int] = mapped_column(
        ForeignKey("decisions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    owner_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    snapshot_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("analysis_snapshots.id", ondelete="SET NULL"), nullable=True
    )
    version: Mapped[int] = mapped_column(default=1, nullable=False)
    title: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    phases: Mapped[List[dict]] = mapped_column(JSON, default=list, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    decision: Mapped["Decision"] = relationship("Decision", back_populates="roadmaps")
    snapshot: Mapped[Optional["AnalysisSnapshot"]] = relationship("AnalysisSnapshot", back_populates="roadmaps")

    def __repr__(self) -> str:
        return f"<RoadmapRecord id={self.id} decision_id={self.decision_id} v={self.version}>"


class DecisionOutcome(Base):
    __tablename__ = "decision_outcomes"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    decision_id: Mapped[int] = mapped_column(
        ForeignKey("decisions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    owner_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    implementation_status: Mapped[str] = mapped_column(
        String(50), default="implemented_as_recommended", nullable=False
    )  # implemented_as_recommended, pivoted_to_alternative, delayed, abandoned
    chosen_option: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    utility_rating: Mapped[int] = mapped_column(default=5, nullable=False)  # 1 to 5 stars
    predicted_vs_actual: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    unexpected_challenges: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    what_worked_well: Mapped[str] = mapped_column(Text, default="", nullable=False)
    lessons_learned: Mapped[str] = mapped_column(Text, default="", nullable=False)
    would_recommend_tool: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    days_since_decision: Mapped[int] = mapped_column(default=30, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    decision: Mapped["Decision"] = relationship("Decision", back_populates="outcomes")
    owner: Mapped["User"] = relationship("User")

    def __repr__(self) -> str:
        return f"<DecisionOutcome id={self.id} decision_id={self.decision_id} rating={self.utility_rating}>"


class GoogleMeetBotSession(Base):
    __tablename__ = "google_meet_bot_sessions"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    decision_id: Mapped[int] = mapped_column(
        ForeignKey("decisions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    meet_url: Mapped[str] = mapped_column(String(500), nullable=False)
    bot_name: Mapped[str] = mapped_column(String(100), default="DecisionLens Bot", nullable=False)
    status: Mapped[str] = mapped_column(
        String(50), default="active", nullable=False
    )  # connecting, active, transcribing, completed, failed
    language: Mapped[str] = mapped_column(String(10), default="en", nullable=False)
    recording_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    distraction_filtering_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    ended_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    raw_transcript: Mapped[str] = mapped_column(Text, default="", nullable=False)
    cleaned_transcript: Mapped[str] = mapped_column(Text, default="", nullable=False)
    participant_count: Mapped[int] = mapped_column(default=1, nullable=False)
    private_chat_token: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    metadata_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    decision: Mapped["Decision"] = relationship("Decision", back_populates="bot_sessions")
    private_inputs: Mapped[List["MeetingPrivateInput"]] = relationship(
        "MeetingPrivateInput", back_populates="bot_session"
    )

    def __repr__(self) -> str:
        return f"<GoogleMeetBotSession id={self.id} meet_url={self.meet_url} status={self.status}>"


class MeetingPrivateInput(Base):
    __tablename__ = "meeting_private_inputs"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    decision_id: Mapped[int] = mapped_column(
        ForeignKey("decisions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    session_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("google_meet_bot_sessions.id", ondelete="SET NULL"), nullable=True, index=True
    )
    author_name: Mapped[str] = mapped_column(String(100), default="Anonymous", nullable=False)
    author_role: Mapped[str] = mapped_column(String(100), default="Participant", nullable=False)
    is_anonymous: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    category: Mapped[str] = mapped_column(
        String(50), default="concern", nullable=False
    )  # concern, fact, opinion, alternative, constraint
    message: Mapped[str] = mapped_column(Text, nullable=False)
    bot_response: Mapped[str] = mapped_column(Text, default="", nullable=False)
    impact_level: Mapped[str] = mapped_column(
        String(20), default="high", nullable=False
    )  # critical, high, medium, low
    status: Mapped[str] = mapped_column(
        String(30), default="active", nullable=False
    )  # active, addressed, archived
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    decision: Mapped["Decision"] = relationship("Decision", back_populates="private_inputs")
    bot_session: Mapped[Optional["GoogleMeetBotSession"]] = relationship(
        "GoogleMeetBotSession", back_populates="private_inputs"
    )

    def __repr__(self) -> str:
        return f"<MeetingPrivateInput id={self.id} category={self.category} author_role={self.author_role}>"


class BotJob(Base):
    """Postgres-backed job queue for isolated Google Meet bot workers (₹0 Redis alternative)."""

    __tablename__ = "bot_jobs"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    session_id: Mapped[int] = mapped_column(
        ForeignKey("google_meet_bot_sessions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    meet_url: Mapped[str] = mapped_column(String(500), nullable=False)
    bot_name: Mapped[str] = mapped_column(String(120), default="DecisionLens Bot", nullable=False)
    language: Mapped[str] = mapped_column(String(10), default="en", nullable=False)
    status: Mapped[str] = mapped_column(
        String(30), default="queued", index=True, nullable=False
    )  # queued, running, completed, failed
    worker_id: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    locked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    def __repr__(self) -> str:
        return f"<BotJob id={self.id} session_id={self.session_id} status={self.status}>"


class DomainKnowledgeEntry(Base):
    """
    Structured, database-backed Domain Knowledge & Workspace Playbook rules.
    Supplements evergreen markdown standards with:
    - Metadata-filtered rules (domain, sub_domain, jurisdiction, decision stage, severity)
    - Organization / Workspace custom playbooks (higher authority than generic defaults)
    - Outcome-promoted team lessons (self-improving domain memory loop)
    """

    __tablename__ = "domain_knowledge_entries"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    owner_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=True
    )
    folder_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("folders.id", ondelete="CASCADE"), index=True, nullable=True
    )
    scope: Mapped[str] = mapped_column(
        String(30), default="user", index=True, nullable=False
    )  # global, user, workspace
    domain: Mapped[str] = mapped_column(
        String(50), default="business", index=True, nullable=False
    )
    sub_domain: Mapped[str] = mapped_column(String(80), default="", nullable=False)
    jurisdiction: Mapped[str] = mapped_column(
        String(30), default="GLOBAL", index=True, nullable=False
    )  # GLOBAL, IN, US, EU, UK
    stage: Mapped[str] = mapped_column(
        String(30), default="all", nullable=False
    )  # all, gaps, maut, synthesis
    severity: Mapped[str] = mapped_column(
        String(20), default="high", nullable=False
    )  # critical, high, medium, low
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    red_flag_question: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    trigger_keywords: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    source_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    source_outcome_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("decision_outcomes.id", ondelete="SET NULL"), index=True, nullable=True
    )
    priority_weight: Mapped[float] = mapped_column(default=1.25, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, index=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    owner: Mapped[Optional["User"]] = relationship("User")
    folder: Mapped[Optional["Folder"]] = relationship("Folder")
    source_outcome: Mapped[Optional["DecisionOutcome"]] = relationship("DecisionOutcome")

    def __repr__(self) -> str:
        return f"<DomainKnowledgeEntry id={self.id} scope={self.scope} domain={self.domain} title={self.title!r}>"

