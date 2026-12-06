from enum import Enum
import re
from typing import Dict, List, Optional, Tuple


class DomainType(str, Enum):
    BUSINESS = "business"
    LEGAL = "legal"
    SOFTWARE = "software"
    REAL_ESTATE = "real_estate"
    FINANCE = "finance"
    PRODUCT = "product"
    OPERATIONS = "operations"
    CAREER = "career"
    GENERAL = "general"


DOMAIN_KEYWORDS: Dict[DomainType, List[str]] = {
    DomainType.BUSINESS: [
        "business", "revenue", "pricing", "margin", "cac", "ltv", "arr", "mrr",
        "runway", "burn multiple", "churn", "unit economics", "saas", "procurement",
        "b2b", "sales cycle", "enterprise", "vendor", "contract value", "acv",
        "growth", "monetization", "gross margin", "ebitda", "fundraising", "pitch",
        "go-to-market", "gtm", "channel", "partnership", "market entry",
    ],
    DomainType.LEGAL: [
        "contract", "liability", "clause", "non-compete", "agreement", "nda",
        "terms of service", "tos", "indemnity", "indemnification", "statute",
        "regulation", "intellectual property", "ip", "patent", "copyright",
        "breach", "settlement", "litigation", "cure period", "termination for cause",
        "arbitration", "jurisdiction", "governing law", "license", "licensing",
        "sspl", "agpl", "open source license", "gdpr", "dpdp", "hipaa", "soc2",
        "compliance", "privacy", "data residency", "escrow",
    ],
    DomainType.SOFTWARE: [
        "database", "architecture", "aws", "gcp", "azure", "cloud", "docker",
        "kubernetes", "microservices", "monolith", "latency", "scale", "scalability",
        "nosql", "sql", "postgres", "postgresql", "mongodb", "dynamodb", "redis", "valkey", "kafka",
        "api", "backend", "frontend", "serverless", "lambda", "framework",
        "refactor", "tech stack", "uptime", "sla", "devops", "ci/cd", "pgbouncer",
        "pooling", "cluster", "sharding", "iops", "throughput", "sre", "failover",
        "migration", "observability", "cdn", "cache", "caching",
    ],
    DomainType.REAL_ESTATE: [
        "land", "property", "real estate", "acre", "acres", "plot", "sqft", "square feet",
        "zoning", "fsi", "far", "encumbrance", "buyout", "tenant", "lease", "landlord", "residential",
        "commercial plot", "joint venture", "jda", "outright purchase", "title deed", "patta",
        "land parcel", "construction", "real-estate", "rera", "circle rate", "setback", "tdr",
    ],
    DomainType.FINANCE: [
        "portfolio", "equity", "venture capital", "debt", "bond", "dividend",
        "hedge fund", "cap table", "valuation", "seed round", "series a", "series b",
        "roi", "irr", "wacc", "dscr", "icr", "credit facility", "loan", "asset allocation",
        "liquidity", "haircut", "treasury", "working capital", "cash conversion cycle",
        "capex", "opex", "tco", "budget", "cost", "payback", "npv", "forex",
    ],
    DomainType.PRODUCT: [
        "product", "feature", "user retention", "onboarding", "churn", "ui/ux",
        "user journey", "mvp", "persona", "activation rate", "freemium", "conversion rate",
        "rice score", "aha moment", "time-to-value", "ttv", "experimentation", "a/b test",
        "cannibalization", "cohort", "dunning", "roadmap", "launch", "beta", "adoption",
    ],
    DomainType.OPERATIONS: [
        "supply chain", "warehouse", "logistics", "procurement", "inventory",
        "supplier", "manufacturing", "fulfillment", "vendor negotiation", "sla", "freight",
        "eoq", "safety stock", "otif", "bullwhip", "reorder point", "tco", "six sigma", "incoterms",
        "lead time", "distribution", "capacity planning",
    ],
    DomainType.CAREER: [
        "career", "job offer", "salary", "promotion", "resume", "resignation",
        "notice period", "hiring", "compensation", "employer", "work-life balance",
        "headcount", "role transition", "interview", "severance", "rsu", "options", "burnout",
        "vesting", "cliff", "equity grant",
    ],
}

# Rich conceptual anchor text per domain for semantic multi-label routing
DOMAIN_ANCHORS: Dict[DomainType, str] = {
    DomainType.BUSINESS: "B2B SaaS revenue pricing strategy unit economics CAC LTV gross margin enterprise sales go-to-market partnership",
    DomainType.LEGAL: "legal contract indemnity liability cap licensing open source compliance GDPR DPDP HIPAA IP ownership termination clause",
    DomainType.SOFTWARE: "distributed systems cloud architecture database PostgreSQL Redis Kafka Kubernetes microservices latency SRE reliability failover",
    DomainType.REAL_ESTATE: "commercial residential land parcel zoning FSI RERA title deed encumbrance lease buyout construction property valuation",
    DomainType.FINANCE: "capital allocation ROI IRR WACC DSCR debt equity valuation capex opex TCO budget payback cash flow risk",
    DomainType.PRODUCT: "product roadmap user retention activation onboarding cohort churn experimentation A/B testing MVP feature prioritization",
    DomainType.OPERATIONS: "supply chain logistics warehouse procurement vendor SLA inventory safety stock fulfillment manufacturing lead time",
    DomainType.CAREER: "executive job offer compensation salary RSU equity vesting career transition promotion hiring severance burnout",
}

JURISDICTION_SIGNALS: Dict[str, List[str]] = {
    "IN": [
        "india", "indian", "inr", "₹", "rupees", "lakhs", "lakh", "crore", "crores",
        "rbi", "dpdp", "rera", "sebi", "gst", "patta", "circle rate", "mumbai",
        "bengaluru", "bangalore", "delhi", "hyderabad", "chennai", "noida", "gurgaon",
    ],
    "EU": [
        "eu", "europe", "european", "gdpr", "eu ai act", "eur", "€", "schrems",
        "dpa", "germany", "france", "netherlands", "ireland", "eea",
    ],
    "US": [
        "us", "u.s.", "usa", "united states", "california", "delaware", "new york",
        "ccpa", "cpra", "hipaa", "sec", "ftc", "fedramp", "usd", "401k", "irs", "iso", "sox",
    ],
    "UK": [
        "uk", "united kingdom", "britain", "london", "gbp", "£", "fca", "hmrc", "uk gdpr", "ico",
    ],
}

VOLATILITY_SIGNALS: List[str] = [
    "pricing", "price", "cost per", "license", "licensing", "sspl", "tariff",
    "regulation", "compliance", "statute", "law", "tax", "interest rate",
    "benchmark", "2025", "2026", "2027", "latest", "current", "new policy",
    "aws pricing", "gcp pricing", "azure pricing", "rate card", "sla",
]

DOMAIN_ALIASES: Dict[str, DomainType] = {
    "tech": DomainType.SOFTWARE,
    "technology": DomainType.SOFTWARE,
    "engineering": DomainType.SOFTWARE,
    "it": DomainType.SOFTWARE,
    "infrastructure": DomainType.SOFTWARE,
    "real estate": DomainType.REAL_ESTATE,
    "real-estate": DomainType.REAL_ESTATE,
    "property": DomainType.REAL_ESTATE,
    "education": DomainType.CAREER,
    "hr": DomainType.CAREER,
    "compliance": DomainType.LEGAL,
    "law": DomainType.LEGAL,
    "ops": DomainType.OPERATIONS,
    "supply_chain": DomainType.OPERATIONS,
}


def resolve_domain_enum(raw: Optional[str]) -> Optional[DomainType]:
    if not raw:
        return None
    norm = str(raw).strip().lower()
    if not norm:
        return None
    if norm in DOMAIN_ALIASES:
        return DOMAIN_ALIASES[norm]
    try:
        return DomainType(norm)
    except ValueError:
        return None


def detect_jurisdictions(text: str) -> List[str]:
    """Detect geographic/regulatory jurisdictions mentioned in decision context."""
    if not text or not text.strip():
        return ["GLOBAL"]
    lower = text.lower()
    found: List[str] = []
    for code, signals in JURISDICTION_SIGNALS.items():
        for sig in signals:
            if sig in {"₹", "€", "£"}:
                if sig in text:
                    found.append(code)
                    break
            elif re.search(r"\b" + re.escape(sig) + r"\b", lower):
                found.append(code)
                break
    return found or ["GLOBAL"]


def detect_volatility_signals(text: str) -> Tuple[bool, List[str]]:
    """
    Detect whether a decision touches fast-changing external facts (cloud pricing,
    vendor license changes, regulations, rates) that benefit from live web grounding.
    """
    if not text or not text.strip():
        return False, []
    lower = text.lower()
    matched: List[str] = []
    for sig in VOLATILITY_SIGNALS:
        if re.search(r"\b" + re.escape(sig) + r"\b", lower):
            matched.append(sig)
    return (len(matched) > 0), matched[:6]


class DomainRouter:
    """
    Intelligent multi-domain router that classifies decision context into one or
    multiple weighted domains using both exact domain signals and semantic similarity.
    """

    def __init__(self) -> None:
        self._anchor_vectors: Optional[Dict[DomainType, List[float]]] = None
        self._anchor_model_id: Optional[str] = None

    def _keyword_scores(self, text: str) -> Dict[DomainType, float]:
        cleaned = (text or "").lower()
        scores: Dict[DomainType, float] = {d: 0.0 for d in DomainType if d != DomainType.GENERAL}
        for domain, keywords in DOMAIN_KEYWORDS.items():
            distinct_hits = 0
            total_hits = 0
            for kw in keywords:
                matches = len(re.findall(r"\b" + re.escape(kw) + r"\b", cleaned))
                if matches > 0:
                    distinct_hits += 1
                    total_hits += min(matches, 3)
            # Reward distinct domain concepts slightly more than single repeated word
            scores[domain] = float(distinct_hits) * 1.2 + float(total_hits) * 0.4
        return scores

    def _semantic_scores(self, text: str) -> Dict[DomainType, float]:
        try:
            from app.services.rag.embeddings import cosine, get_embedding_engine

            engine = get_embedding_engine()
            domains = list(DOMAIN_ANCHORS.keys())
            preferred = engine.preferred_model_id()

            if self._anchor_vectors is None or self._anchor_model_id != preferred:
                vecs, model_id = engine.encode_batch_with_model(
                    [DOMAIN_ANCHORS[d] for d in domains],
                    task_type="RETRIEVAL_DOCUMENT",
                )
                self._anchor_vectors = {d: v for d, v in zip(domains, vecs)}
                self._anchor_model_id = model_id

            q_vecs = engine.encode_for_model([text[:1200]], self._anchor_model_id, task_type="RETRIEVAL_QUERY")
            if not q_vecs:
                q_vec = engine.local_encode(text[:1200])
                return {
                    d: max(0.0, cosine(q_vec, engine.local_encode(DOMAIN_ANCHORS[d])))
                    for d in domains
                }
            q_vec = q_vecs[0]
            return {d: max(0.0, cosine(q_vec, self._anchor_vectors[d])) for d in domains}
        except Exception:
            return {d: 0.0 for d in DOMAIN_ANCHORS}

    def classify(self, text: str) -> Tuple[DomainType, float]:
        """
        Backward-compatible single-domain classifier returning (DomainType, confidence_score).
        """
        if not text or not text.strip():
            return DomainType.GENERAL, 0.0

        cleaned = text.lower()
        scores = {domain: 0 for domain in DomainType if domain != DomainType.GENERAL}

        for domain, keywords in DOMAIN_KEYWORDS.items():
            for kw in keywords:
                matches = len(re.findall(r"\b" + re.escape(kw) + r"\b", cleaned))
                scores[domain] += matches

        best_domain = DomainType.GENERAL
        max_score = 0
        for domain, score in scores.items():
            if score > max_score:
                max_score = score
                best_domain = domain

        confidence = min(1.0, max_score / 3.0) if max_score > 0 else 0.0
        return best_domain, round(confidence, 2)

    def classify_multi(
        self,
        text: str,
        max_domains: int = 3,
        min_weight: float = 0.16,
        primary_domain_hint: Optional[str] = None,
    ) -> List[Tuple[DomainType, float]]:
        """
        Multi-label weighted domain classifier.
        Returns up to max_domains (DomainType, normalized_weight) tuples sorted by weight descending.
        Enables cross-domain retrieval (e.g. Software + Legal + Finance for a cloud licensing decision).
        """
        hint_enum = resolve_domain_enum(primary_domain_hint)
        if hint_enum == DomainType.GENERAL:
            hint_enum = None

        if not text or not text.strip():
            return [(hint_enum, 1.0)] if hint_enum else []

        kw_raw = self._keyword_scores(text)
        sem_raw = self._semantic_scores(text)

        max_kw = max(kw_raw.values()) if kw_raw else 0.0
        combined: Dict[DomainType, float] = {}
        for dom in DOMAIN_ANCHORS:
            kw_norm = (kw_raw.get(dom, 0.0) / max(max_kw, 2.5)) if max_kw > 0 else 0.0
            sem = sem_raw.get(dom, 0.0)
            # Blend lexical certainty with semantic concept match
            score = 0.72 * kw_norm + 0.28 * sem
            # Boost domains with >= 2 distinct keyword hits so true secondary domains aren't drowned out
            if kw_raw.get(dom, 0.0) >= 2.4:
                score += 0.12
            if hint_enum is not None and dom == hint_enum:
                score += 0.35
            if score > 0.05:
                combined[dom] = score

        if not combined:
            return [(hint_enum, 1.0)] if hint_enum else []

        ranked = sorted(combined.items(), key=lambda kv: kv[1], reverse=True)
        top_score = ranked[0][1]

        # Keep domains that are meaningfully active relative to top domain
        selected = [
            (dom, sc)
            for dom, sc in ranked[:max_domains]
            if sc >= max(0.14, top_score * 0.32) or (hint_enum is not None and dom == hint_enum)
        ]
        if not selected:
            selected = [ranked[0]]

        total = sum(sc for _, sc in selected) or 1.0
        normalized = [(dom, round(sc / total, 3)) for dom, sc in selected]
        # Filter tiny tail weights while keeping at least the primary domain
        filtered = [(d, w) for i, (d, w) in enumerate(normalized) if i == 0 or w >= min_weight]
        # Re-normalize filtered weights to sum cleanly to 1.0
        f_total = sum(w for _, w in filtered) or 1.0
        return [(d, round(w / f_total, 3)) for d, w in filtered]


_default_router: Optional[DomainRouter] = None


def classify_decision_domain(text: str) -> Tuple[DomainType, float]:
    global _default_router
    if _default_router is None:
        _default_router = DomainRouter()
    return _default_router.classify(text)


def classify_multi_domain(
    text: str,
    max_domains: int = 3,
    min_weight: float = 0.16,
    primary_domain_hint: Optional[str] = None,
) -> List[Tuple[DomainType, float]]:
    global _default_router
    if _default_router is None:
        _default_router = DomainRouter()
    return _default_router.classify_multi(
        text,
        max_domains=max_domains,
        min_weight=min_weight,
        primary_domain_hint=primary_domain_hint,
    )
