from pathlib import Path
from typing import List, Union, Optional
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    project_name: str = "DecisionLens API"
    debug: bool = True
    environment: str = "development"

    # Security
    jwt_secret: str = "decisionlens-development-secret-key-change-in-production-min-32-chars"
    secret_key: Optional[str] = None
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 720

    # Frontend URL for OAuth redirects, CORS and client links
    frontend_url: str = "https://ais-dev-cdsjf4nyu3rxyb5jai7lo3-899172124060.asia-northeast1.run.app"

    # Database
    database_url: str = "sqlite:///./decisionlens.db"

    # Storage
    storage_dir: str = "./storage"
    max_upload_mb: int = 25

    # CORS
    cors_origins: Union[List[str], str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
        "http://localhost:3002",
        "http://127.0.0.1:3002",
        "https://ais-dev-cdsjf4nyu3rxyb5jai7lo3-899172124060.asia-northeast1.run.app",
        "https://ais-pre-cdsjf4nyu3rxyb5jai7lo3-899172124060.asia-northeast1.run.app",
    ]

    # AI Provider & Model Configuration (Azure / Gemini / OpenAI)
    ai_provider: str = "auto"  # auto, azure, gemini, openai, or mock
    gemini_api_key: str = ""
    google_api_key: str = ""
    gemini_model: str = "gemini-3-flash-preview"
    gemini_structuring_model: str = "gemini-3-flash-preview"
    gemini_gaps_model: str = "gemini-3.5-flash-lite"
    gemini_framework_model: str = "gemini-3-flash-preview"

    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    whisper_model: str = "whisper-1"

    # Azure OpenAI Configuration
    azure_openai_api_key: str = ""
    azure_openai_endpoint: str = ""
    azure_openai_api_version: str = "2024-08-01-preview"
    azure_openai_deployment: str = "gpt-4o-mini"

    # RAG: Semantic Embeddings (document search, gap grounding, cross-workspace memory)
    # embedding_provider: auto (Azure, Gemini, OpenAI, then local), azure, gemini, openai, or local
    embedding_provider: str = "auto"
    # Azure deployment name of your embedding model, e.g. "text-embedding-3-small"
    azure_openai_embedding_deployment: str = ""
    # Optional: only set these if embeddings live on a different Azure resource
    azure_openai_embedding_endpoint: str = ""
    azure_openai_embedding_api_key: str = ""
    azure_openai_embedding_api_version: str = ""
    # Native Gemini embedding model (uses GEMINI_API_KEY / GOOGLE_API_KEY via REST)
    gemini_embedding_model: str = "gemini-embedding-2"
    openai_embedding_model: str = "text-embedding-3-small"
    # Vector size stored in pgvector. gemini-embedding-2 and text-embedding-3 support 1536 dims.
    embedding_dimensions: int = 1536
    # Ground Stage 3 gap detection in curated domain knowledge guides
    rag_domain_gaps_enabled: bool = True
    # Ground Stage 3 gap detection in indexed decision evidence (docs + transcript) & contradictions
    rag_evidence_gaps_enabled: bool = True
    # Retrieve outcome-weighted precedents across all workspaces accessible to the user
    rag_cross_workspace_memory_enabled: bool = True
    # Optional: supplement static & custom domain playbooks with TTL-cached live web search for volatile facts
    rag_live_domain_search_enabled: bool = False
    rag_live_domain_cache_ttl_seconds: int = 21600

    # Azure AI Speech (STT) Configuration
    azure_speech_key: str = ""
    azure_speech_region: str = ""

    # IIT Madras / AI4Bharat IndicASR & IndicWhisper Configuration
    indic_asr_enabled: bool = True
    indic_asr_endpoint: str = ""  # e.g., self-hosted / Bhashini / AI4Bharat inference endpoint
    indic_asr_api_key: str = ""
    indic_asr_model: str = "ai4bharat/indicwhisper-hindi"

    # External Web Search Provider (duckduckgo, tavily, serper, or mock)
    search_provider: str = "duckduckgo"
    search_api_key: str = ""
    tavily_api_key: str = ""
    serper_api_key: str = ""

    # Webhook Secret for GitOps & Automated Knowledge Base Synchronization
    webhook_secret: str = "decisionlens_gitops_default_secret_2026"

    # Optional Speech-to-Text Keys
    google_speech_api_key: str = ""

    # OAuth Identity Providers (Google, GitHub, Microsoft)
    google_client_id: str = ""
    google_client_secret: str = ""
    github_client_id: str = ""
    github_client_secret: str = ""
    microsoft_client_id: str = ""
    microsoft_client_secret: str = ""

    # Supabase Auth Configuration
    supabase_url: str = ""
    supabase_anon_key: str = ""

    @property
    def has_ai_key(self) -> bool:
        """Check if any hosted LLM key (Azure, Gemini, or OpenAI) is configured."""
        return bool(
            (self.azure_openai_api_key and self.azure_openai_endpoint)
            or (self.gemini_api_key and self.gemini_api_key.strip())
            or (self.google_api_key and self.google_api_key.strip())
            or (self.openai_api_key and self.openai_api_key.strip())
        )

    @property
    def active_ai_provider(self) -> str:
        """Resolve active AI provider: explicit selection or auto-detect by configured keys (Azure > Gemini > OpenAI)."""
        prov = (self.ai_provider or "auto").strip().lower()
        if prov in {"azure", "azure_openai", "gemini", "openai", "mock"}:
            return "azure" if prov in {"azure", "azure_openai"} else prov
        # Auto-detection preference order: Azure -> Gemini -> OpenAI -> Mock
        if self.azure_openai_api_key and self.azure_openai_endpoint:
            return "azure"
        if (self.gemini_api_key and self.gemini_api_key.strip()) or (self.google_api_key and self.google_api_key.strip()):
            return "gemini"
        if self.openai_api_key and self.openai_api_key.strip():
            return "openai"
        return "mock"

    @property
    def active_search_provider(self) -> str:
        """Resolve active search provider: explicit selection or auto-detect by configured keys."""
        sp = (self.search_provider or "auto").strip().lower()
        if sp in {"duckduckgo", "tavily", "serper", "mock"}:
            return sp
        if self.tavily_api_key and self.tavily_api_key.strip():
            return "tavily"
        if self.serper_api_key and self.serper_api_key.strip():
            return "serper"
        if self.search_api_key and self.search_api_key.strip():
            return "tavily" if self.search_api_key.strip().startswith("tvly") else "serper"
        return "duckduckgo"

    model_config = SettingsConfigDict(
        env_file=(
            str(Path(__file__).resolve().parents[2] / ".env"),
            ".env",
        ),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    @field_validator("cors_origins", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        origins = []
        if isinstance(v, str):
            if v.startswith("[") and v.endswith("]"):
                import json
                try:
                    origins = json.loads(v)
                except Exception:
                    pass
            if not origins:
                origins = [i.strip() for i in v.split(",") if i.strip()]
        elif isinstance(v, list):
            origins = list(v)

        # Always guarantee AI Studio and localhost origins are permitted
        default_required = [
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "https://ais-dev-cdsjf4nyu3rxyb5jai7lo3-899172124060.asia-northeast1.run.app",
            "https://ais-pre-cdsjf4nyu3rxyb5jai7lo3-899172124060.asia-northeast1.run.app",
        ]
        for d in default_required:
            if d not in origins:
                origins.append(d)
        return origins

    def model_post_init(self, __context) -> None:
        super().model_post_init(__context)
        # Keep secret key fixed if SECRET_KEY was set in environment
        if self.secret_key and self.secret_key.strip():
            self.jwt_secret = self.secret_key.strip()

    @property
    def storage_path(self) -> Path:
        p = Path(self.storage_dir)
        p.mkdir(parents=True, exist_ok=True)
        return p


settings = Settings()
