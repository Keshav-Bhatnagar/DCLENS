import crypto from "node:crypto";
import type {
  User,
  Folder,
  Decision,
  Attachment,
  AudioRecording,
  SnapshotDetail,
  DecisionOutcome,
  WorkspaceMember,
  GoogleMeetBotSession,
  PrivateChatMessage,
} from "@/lib/api";

export interface UserRecord extends User {
  password_hash: string;
}

export interface AudioRecordWithBlob extends AudioRecording {
  buffer_base64?: string;
}

export interface RagChunkRecord {
  id: string;
  decision_id: number;
  attachment_id?: number | null;
  document_name: string;
  content: string;
  tokens: string[];
}

export interface DecisionLensStore {
  nextUserId: number;
  nextFolderId: number;
  nextDecisionId: number;
  nextAttachmentId: number;
  nextAudioId: number;
  nextSnapshotId: number;
  nextOutcomeId: number;
  nextMemberId: number;
  nextBotSessionId: number;
  nextPrivateChatId: number;
  users: Map<number, UserRecord>;
  folders: Map<number, Folder>;
  decisions: Map<number, Decision>;
  attachments: Map<number, Attachment>;
  audioRecordings: Map<number, AudioRecordWithBlob>;
  snapshots: Map<number, SnapshotDetail>;
  outcomes: Map<number, DecisionOutcome>;
  members: Map<number, WorkspaceMember>;
  botSessions: Map<number, GoogleMeetBotSession>;
  privateChats: Map<number, PrivateChatMessage>;
  ragChunks: Map<number, RagChunkRecord[]>;
}

const JWT_SECRET =
  process.env.JWT_SECRET || "decisionlens-local-dev-secret-key-change-me";

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  const derived = crypto.scryptSync(password, salt, 32).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(keyHex, "hex"), Buffer.from(derived, "hex"));
}

export function createAuthToken(userId: number, purpose: "access" | "reset" = "access"): string {
  const payload = {
    sub: String(userId),
    purpose,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + (purpose === "reset" ? 900 : 60 * 60 * 24 * 30),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(
  token: string,
  expectedPurpose: "access" | "reset" = "access"
): { userId: number } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expectedSig = crypto
      .createHmac("sha256", JWT_SECRET)
      .update(encoded)
      .digest("base64url");
    if (sig.length !== expectedSig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as {
      sub: string;
      purpose?: string;
      exp?: number;
    };
    if (payload.purpose && payload.purpose !== expectedPurpose) return null;
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    const userId = parseInt(payload.sub, 10);
    if (Number.isNaN(userId)) return null;
    return { userId };
  } catch {
    return null;
  }
}

export function toPublicUser(u: UserRecord): User {
  return {
    id: u.id,
    email: u.email,
    created_at: u.created_at,
    oauth_provider: u.oauth_provider ?? null,
    avatar_url: u.avatar_url ?? null,
    display_name: u.display_name ?? null,
  };
}

function createInitialStore(): DecisionLensStore {
  const now = new Date().toISOString();
  const store: DecisionLensStore = {
    nextUserId: 3,
    nextFolderId: 3,
    nextDecisionId: 4,
    nextAttachmentId: 3,
    nextAudioId: 1,
    nextSnapshotId: 2,
    nextOutcomeId: 1,
    nextMemberId: 4,
    nextBotSessionId: 1,
    nextPrivateChatId: 1,
    users: new Map(),
    folders: new Map(),
    decisions: new Map(),
    attachments: new Map(),
    audioRecordings: new Map(),
    snapshots: new Map(),
    outcomes: new Map(),
    members: new Map(),
    botSessions: new Map(),
    privateChats: new Map(),
    ragChunks: new Map(),
  };

  // Seed Default SSO Users
  store.users.set(1, {
    id: 1,
    email: "alex.lead@google.com",
    display_name: "Alex Lead (Lead Architect)",
    oauth_provider: "google",
    avatar_url: null,
    created_at: now,
    password_hash: hashPassword("DecisionLens!2026"),
  });

  store.users.set(2, {
    id: 2,
    email: "sarah.director@enterprise.com",
    display_name: "Sarah Director (VP Eng)",
    oauth_provider: "google",
    avatar_url: null,
    created_at: now,
    password_hash: hashPassword("DecisionLens!2026"),
  });

  // Seed Workspaces (Folders) for User 1
  store.folders.set(1, {
    id: 1,
    owner_id: 1,
    name: "Infrastructure & Cloud Architecture",
    description:
      "Core platform architecture, cloud repatriation economics, licensing compliance, and reliability governance.",
    color: "#7a4e10",
    domain: "SOFTWARE",
    created_at: now,
    updated_at: now,
    decision_count: 2,
  });

  store.folders.set(2, {
    id: 2,
    owner_id: 1,
    name: "Product & Go-To-Market",
    description:
      "Enterprise B2B launch readiness, SOC-2 security posture, and pricing strategy.",
    color: "#2F5D50",
    domain: "PRODUCT",
    created_at: now,
    updated_at: now,
    decision_count: 1,
  });

  // Seed Members
  store.members.set(1, {
    id: 1,
    folder_id: 1,
    user_id: 1,
    email: "alex.lead@google.com",
    display_name: "Alex Lead",
    role: "owner",
    authority_role: "Lead Architect",
    status: "active",
    created_at: now,
  });
  store.members.set(2, {
    id: 2,
    folder_id: 1,
    user_id: 2,
    email: "sarah.director@enterprise.com",
    display_name: "Sarah Director",
    role: "editor",
    authority_role: "VP of Engineering",
    status: "active",
    created_at: now,
  });
  store.members.set(3, {
    id: 3,
    folder_id: 2,
    user_id: 1,
    email: "alex.lead@google.com",
    display_name: "Alex Lead",
    role: "owner",
    authority_role: "Lead Architect",
    status: "active",
    created_at: now,
  });

  // Seed Decision 1: Complete Decided Dossier
  const d1Synthesis = {
    decision_id: 1,
    synthesis_type: "recommendation",
    headline:
      "Execute Hybrid Cloud Repatriation: Move Primary PostgreSQL & Steady-State Workers to Colocated Bare-Metal",
    recommendation_text:
      "Repatriate steady-state relational databases and background worker fleets to 4 redundant colocated bare-metal servers in Mumbai while keeping elastic customer-facing APIs on AWS. This captures 74% of the TCO savings without exceeding the 2-person SRE capacity ceiling or locking ₹1.48 Cr into a 3-year AWS Enterprise Discount Plan.",
    conditional_triggers: [
      "Verify tier-4 colocation remote-hands SLA is under 4 hours before signing rack lease.",
      "Complete automated WAL shipping and 30-second failover rehearsal prior to production cutover.",
    ],
    alternatives_considered: [
      {
        name: "Hybrid Repatriation (Bare-Metal Core + AWS Edge)",
        description:
          "Colocate PostgreSQL primary/replica and steady-state workers; keep elastic frontends and CDN on AWS.",
        pros: [
          "Saves ₹74 Lakhs over 36 months compared to AWS 3-Year EDP",
          "Cuts p99 database query latency from 18ms to 2.1ms via dedicated NVMe",
          "Zero new SRE headcount required",
        ],
        cons: [
          "Requires managing cross-environment WireGuard/Direct Connect link",
          "Initial hardware capex outlay of ₹22 Lakhs",
        ],
        tradeoffs:
          "Balances aggressive TCO reduction with zero burnout risk for the 2-person SRE team.",
        is_recommended: true,
        why_not_recommended: null,
      },
      {
        name: "100% Cloud Repatriation (Full Bare-Metal)",
        description:
          "Move every workload including autoscaling customer APIs and edge routing off AWS.",
        pros: ["Lowest raw hosting spend (₹62 Lakhs over 3 years)", "Zero cloud vendor dependency"],
        cons: [
          "Requires 2 additional SRE hires (₹36L/yr) for DDoS and failover coverage",
          "High outage risk during payment traffic spikes",
        ],
        tradeoffs: "Raw hardware savings are erased by additional SRE payroll and operational fragility.",
        is_recommended: false,
        why_not_recommended:
          "Exceeds the hard 2-person SRE headcount constraint and introduces unacceptable failover risk.",
      },
      {
        name: "Sign 3-Year AWS Enterprise Discount Plan (EDP)",
        description: "Commit to 36 months on AWS for a 28% discount on compute and managed RDS.",
        pros: ["Lowest operational friction", "Managed RDS automated failover"],
        cons: [
          "Irrevocable ₹1.48 Crore 3-year commitment",
          "Cross-AZ egress markup remains 35% of monthly spend",
        ],
        tradeoffs: "Convenience comes at a 2x cumulative cost penalty and contractual lock-in.",
        is_recommended: false,
        why_not_recommended:
          "Locks capital for 36 months while failing to address cross-AZ egress and RDS markup.",
      },
    ],
    supporting_evidence: [
      {
        claim: "Current annual AWS spend is ₹64 Lakhs/yr with 35% consumed by cross-AZ egress and RDS markup.",
        source_title: "Q1 AWS Cost Explorer Export",
        evidence_type: "user_fact",
        reliability: "high",
      },
      {
        claim: "4x Dell PowerEdge NVMe nodes + Tier-4 Mumbai colocation amortize to ₹24.6L/yr over 36 months.",
        source_title: "CtrlS / Sify Colocation Quote",
        evidence_type: "research_claim",
        reliability: "high",
      },
    ],
    assumptions: [
      {
        assumption: "Tier-4 data center remote hands can swap failed NVMe drives within 4 hours.",
        is_verified: true,
        impact_if_false: "Would require keeping a third hot-standby database node in rack.",
      },
    ],
    risks_and_mitigations: [
      {
        risk: "Cross-environment latency between AWS API nodes and Mumbai bare-metal PostgreSQL",
        severity: "high",
        mitigation: "Provision redundant 10Gbps AWS Direct Connect from Mumbai ap-south-1 (<1.8ms RTT).",
        contingency_plan: "Keep warm RDS read replica in ap-south-1 during 30-day dual-run shadow window.",
      },
      {
        risk: "Unattended NVMe disk failure at 3 AM",
        severity: "medium",
        mitigation: "Configure RAID-10 + Patroni automated failover to standby node + 24x7 remote-hands SLA.",
        contingency_plan: "Automated failover completes in <25 seconds without manual intervention.",
      },
    ],
    counterarguments: [
      {
        argument: "AWS managed RDS removes hardware procurement cycles completely.",
        rebuttal_or_concession:
          "Conceded for bursty workloads, which is why elastic APIs stay on AWS; steady-state DB compute pays a 4.2x markup that justifies a one-time procurement cycle.",
      },
    ],
    confidence_assessment: {
      level: "high",
      score: 88,
      rationale:
        "Backed by audited AWS billing telemetry, colocation quotes, and a 2.05-point MAUT margin over the runner-up.",
      limitations: ["Assumes stable traffic growth within 2x current peak IOPS over 24 months."],
      status: "READY",
      conditions_precedent: [],
    },
    roadmap: {
      title: "Hybrid Cloud Repatriation Execution Plan",
      start_date: now.slice(0, 10),
      phases: [
        {
          phase_id: "phase-1",
          title: "Phase 1: Hardware Procurement & Direct Connect",
          timeline: "Weeks 1–3",
          description: "Procure 4 redundant bare-metal nodes and establish low-latency link to ap-south-1.",
          tasks: [
            {
              task_id: "t-1",
              title: "Sign Tier-4 Mumbai Colocation & 4-Hr Smart Hands SLA",
              owner_role: "Lead Architect",
              timeline: "Week 1",
              success_criteria: "Signed MSA with 99.99% power/network uptime SLA",
              is_completed: true,
            },
            {
              task_id: "t-2",
              title: "Provision 10Gbps Direct Connect to AWS ap-south-1",
              owner_role: "DevOps / SRE",
              timeline: "Week 2",
              success_criteria: "Measured p99 RTT under 2.0ms under load",
              is_completed: true,
            },
          ],
        },
        {
          phase_id: "phase-2",
          title: "Phase 2: Shadow Replication & Failover Drill",
          timeline: "Weeks 4–6",
          description: "Stream production WAL to bare-metal PostgreSQL and run automated Patroni chaos tests.",
          tasks: [
            {
              task_id: "t-3",
              title: "Configure Logical Replication from AWS RDS to Bare-Metal",
              owner_role: "Data Platform",
              timeline: "Week 4",
              success_criteria: "Zero replication lag over 72-hour soak test",
              is_completed: false,
            },
            {
              task_id: "t-4",
              title: "Execute 3 AM Node-Kill Failover Drill",
              owner_role: "DevOps / SRE",
              timeline: "Week 6",
              success_criteria: "Automated Patroni promotion in under 30 seconds",
              is_completed: false,
            },
          ],
        },
        {
          phase_id: "phase-3",
          title: "Phase 3: Production Cutover & AWS Decommission",
          timeline: "Weeks 7–8",
          description: "Switch write traffic and downsize RDS instances after 14-day rollback window.",
          tasks: [
            {
              task_id: "t-5",
              title: "Cutover Primary Write Traffic & Decommission Oversized RDS",
              owner_role: "VP of Engineering",
              timeline: "Week 8",
              success_criteria: "Monthly AWS bill drops by >= 55% with zero SLA breaches",
              is_completed: false,
            },
          ],
        },
      ],
    },
    created_at: now,
    version: 1,
    domain: "SOFTWARE",
    canonical_result: {
      winner_option_id: "opt-hybrid",
      winner_option_name: "Hybrid Repatriation (Bare-Metal Core + AWS Edge)",
      winner_score: 8.95,
      winner_rank: 1,
      total_options_evaluated: 3,
      domain: "SOFTWARE",
      margin_over_runner_up: 2.05,
      unresolved_gaps_count: 0,
      critical_unresolved_gaps: [],
      decision_status: "READY",
      conditions_precedent: [],
      calculated_at: now,
    },
    blunder_shield: {
      capital_at_risk_saved: "₹74 Lakhs",
      developer_sprints_saved: "6 SRE Sprints",
      prevented_fatal_trap: "3-Year ₹1.48 Cr AWS Lock-In & 100% Bare-Metal SRE Burnout",
      risk_reduction_rationale:
        "Separating steady-state stateful databases from elastic APIs eliminates the 4.2x RDS markup without hiring 2 extra SREs.",
      receipt: {
        receipt_id: "RCPT-CLOUD-EXIT-01",
        decision_type: "Infrastructure Repatriation",
        total_capital_at_risk: "₹74,00,000",
        currency: "INR",
        audit_standard: "MAUT-v2.4",
        line_items: [
          {
            item_name: "Avoided 3-Year AWS RDS & Egress Markup",
            category: "Cloud Spend",
            unit_basis: "36 months",
            amount_inr: "₹74,00,000",
            rationale: "35% cross-AZ egress & managed DB tax eliminated",
          },
          {
            item_name: "Avoided Incremental SRE Headcount (2 FTE)",
            category: "Payroll",
            unit_basis: "12 months",
            amount_inr: "₹36,00,000",
            rationale: "Retaining AWS edge avoids custom autoscaling & DDoS ops",
          },
        ],
      },
    },
  };

  store.decisions.set(1, {
    id: 1,
    owner_id: 1,
    folder_id: 1,
    folder_seq: 1,
    title: "Cloud Exit: Repatriate Core Workloads from AWS to Bare-Metal vs 3-Year EDP",
    description:
      "Evaluate migrating steady-state PostgreSQL and worker queues from AWS ap-south-1 to Mumbai Tier-4 bare-metal colocation versus signing a 3-year AWS Enterprise Discount Plan.",
    problem_statement:
      "Annual AWS spend reached ₹64 Lakhs/yr with 35% driven by cross-AZ egress and RDS markup. Should we repatriate core workloads to bare-metal or renew a 3-year AWS EDP?",
    record_type: "decision",
    status: "decided",
    language: "en",
    raw_input:
      "VP Eng: Our AWS bill hit ₹5.3L/month, 35% is cross-AZ egress and RDS markup. SRE Lead: With only 2 SREs we cannot run custom autoscaling or drive to a DC at 3 AM. CFO: AWS offered 28% EDP discount if we commit ₹1.48 Cr over 3 years.",
    transcript:
      "[00:03:14] VP of Engineering: Look at our cloud bill—we are paying ₹5.3 Lakhs every month to AWS. Almost 35% is cross-AZ egress and managed RDS markup. Colocated Dell PowerEdge servers in Mumbai pay for themselves in 9 months.\n[00:06:50] DevOps / Lead SRE: Who drives to the Mumbai data center when an NVMe drive fails at 3 AM? Our 2-person infra team will burn out if we rebuild autoscaling and DDoS protection on bare-metal.\n[00:10:05] CFO: AWS offered a 28% EDP discount for a 3-year commit, which legally locks ₹1.48 Crores minimum spend.\n[00:14:22] Security Officer: Indian bare-metal gives us air-gapped DPDP Act 2023 data sovereignty.",
    transcript_reviewed: true,
    points: {
      facts: [
        "Monthly AWS bill is ₹5.3 Lakhs (₹64 Lakhs/year), with 35% from cross-AZ egress and RDS markup.",
        "Infrastructure team is capped at 2 dedicated SRE engineers.",
        "AWS proposed a 28% Enterprise Discount Plan requiring a ₹1.48 Crore 3-year commitment.",
      ],
      assumptions: [
        "Colocated Dell PowerEdge hardware pays back in 9 months.",
        "Remote-hands SLA at Mumbai Tier-4 DC can replace failed drives within 4 hours.",
      ],
      feelings: [
        "SRE team is anxious about 3 AM hardware maintenance burnout.",
        "Finance is wary of irrevocable 36-month cloud commitments.",
      ],
      pros: [
        "Hybrid repatriation saves ₹74 Lakhs over 36 months.",
        "Dedicated NVMe reduces p99 DB latency from 18ms to 2.1ms.",
        "Satisfies DPDP Act 2023 physical data sovereignty.",
      ],
      cons: [
        "100% bare-metal exit requires 2 new SRE hires (₹36L/yr).",
        "Initial hardware procurement requires ₹22L upfront capex.",
      ],
      mixed_points: [
        "AWS managed services simplify elastic frontend scaling even though RDS is overpriced for steady loads.",
      ],
      contradictions: [
        "VP Eng claimed full cloud exit saves maximum money, whereas SRE showed full exit adds ₹36L/yr in payroll.",
      ],
      unknowns: [],
      summary:
        "Hybrid repatriation balances ₹74L in 3-year TCO savings against the hard 2-person SRE headcount constraint.",
      reviewed: true,
      reviewed_at: now,
    },
    points_reviewed: true,
    fault_lines: {
      Assumptions: 2,
      Evidence: 2,
      "Blind spots": 2,
      Bias: 2,
      "Trade-offs": 2,
      Alternatives: 2,
    },
    gaps: {
      gaps: [
        {
          id: "gap-1",
          question: "What is the exact Mumbai Tier-4 colocation + 10Gbps Direct Connect monthly cost and remote-hands SLA?",
          reason: "Determines true 3-year TCO and whether 2 SREs can meet 99.95% uptime without on-site travel.",
          importance: "critical",
          priority_score: 95,
          affected_options: ["Hybrid Repatriation", "100% Bare-Metal"],
          recommended_resolution_method: "web_research",
          status: "answered",
          answer: "CtrlS Mumbai Tier-4 quote: ₹1.25L/mo including 10Gbps Direct Connect to ap-south-1 (<1.8ms RTT) and 4-hour remote hands SLA.",
          created_at: now,
          updated_at: now,
        },
      ],
      detected_at: now,
    },
    research: { requests: [], findings: [] },
    analysis: {
      decision_id: 1,
      evaluated_at: now,
      selected_frameworks: ["decision_matrix", "six_hats", "swot", "five_whys"],
      recommended_framework: "decision_matrix",
      domain: "SOFTWARE",
      summary_insights: [
        "Hybrid Repatriation scores 8.95/10 — winning by +2.05 points over 100% Bare-Metal (6.90) and +3.10 over AWS 3-Yr EDP (5.85).",
      ],
      canonical_result: d1Synthesis.canonical_result,
      decision_matrix: {
        applicable: true,
        scale_min: 1,
        scale_max: 10,
        criteria: [
          { id: "c1", name: "3-Year Cumulative TCO Savings", weight: 40, description: "Total 36-month infra + payroll spend" },
          { id: "c2", name: "SRE Operational Sustainability", weight: 35, description: "Feasibility with 2-person SRE team" },
          { id: "c3", name: "Contractual & Scaling Flexibility", weight: 25, description: "Avoid lock-in while preserving burst capacity" },
        ],
        options: [
          { id: "opt-hybrid", name: "Hybrid Repatriation (Bare-Metal Core + AWS Edge)", description: "DB & workers on bare-metal, APIs on AWS", origin: "derived" },
          { id: "opt-bm", name: "100% Bare-Metal Exit", description: "Move all workloads to Mumbai DC", origin: "original" },
          { id: "opt-aws", name: "3-Year AWS EDP", description: "Sign 36-month AWS discount commitment", origin: "original" },
        ],
        ratings: [
          { option_id: "opt-hybrid", criterion_id: "c1", rating: 9.0, notes: "₹74L net 3-yr savings" },
          { option_id: "opt-hybrid", criterion_id: "c2", rating: 8.5, notes: "Zero headcount bump with Patroni + remote hands" },
          { option_id: "opt-hybrid", criterion_id: "c3", rating: 9.5, notes: "No lock-in + AWS burst capacity" },
          { option_id: "opt-bm", criterion_id: "c1", rating: 9.5, notes: "Lowest raw infra cost" },
          { option_id: "opt-bm", criterion_id: "c2", rating: 3.5, notes: "High SRE burnout risk" },
          { option_id: "opt-bm", criterion_id: "c3", rating: 7.5, notes: "Owned hardware capex" },
          { option_id: "opt-aws", criterion_id: "c1", rating: 4.5, notes: "₹1.48 Cr total commit" },
          { option_id: "opt-aws", criterion_id: "c2", rating: 9.0, notes: "Fully managed RDS" },
          { option_id: "opt-aws", criterion_id: "c3", rating: 3.6, notes: "36-month irrevocable lock-in" },
        ],
        results: [
          {
            option_id: "opt-hybrid",
            option_name: "Hybrid Repatriation (Bare-Metal Core + AWS Edge)",
            weighted_score: 8.95,
            normalized_score: 89.5,
            rank: 1,
            criteria_scores: { c1: 9.0, c2: 8.5, c3: 9.5 },
            criteria_weighted_scores: { c1: 3.6, c2: 2.98, c3: 2.38 },
          },
          {
            option_id: "opt-bm",
            option_name: "100% Bare-Metal Exit",
            weighted_score: 6.9,
            normalized_score: 69.0,
            rank: 2,
            criteria_scores: { c1: 9.5, c2: 3.5, c3: 7.5 },
            criteria_weighted_scores: { c1: 3.8, c2: 1.23, c3: 1.88 },
          },
          {
            option_id: "opt-aws",
            option_name: "3-Year AWS EDP",
            weighted_score: 5.85,
            normalized_score: 58.5,
            rank: 3,
            criteria_scores: { c1: 4.5, c2: 9.0, c3: 3.6 },
            criteria_weighted_scores: { c1: 1.8, c2: 3.15, c3: 0.9 },
          },
        ],
        winner_option_id: "opt-hybrid",
        winner_option_name: "Hybrid Repatriation (Bare-Metal Core + AWS Edge)",
        sensitivity_notes: "Winner remains #1 across ±20% weight shifts on all criteria.",
        canonical_result: d1Synthesis.canonical_result,
      },
    },
    recommendation: d1Synthesis,
    roadmap: d1Synthesis.roadmap,
    domain: "SOFTWARE",
    created_at: now,
    updated_at: now,
  });

  // Seed Snapshot 1 for Decision 1
  store.snapshots.set(1, {
    id: 1,
    decision_id: 1,
    version: 1,
    title: "v1 — Executive Synthesis",
    synthesis_type: "recommendation",
    headline: d1Synthesis.headline,
    recommendation: d1Synthesis,
    framework_snapshot: store.decisions.get(1)!.analysis,
    input_snapshot: store.decisions.get(1)!.points,
    gaps_snapshot: store.decisions.get(1)!.gaps,
    research_snapshot: {},
    user_priorities: ["TCO Savings", "Zero SRE Burnout", "DPDP Sovereignty"],
    created_at: now,
  });

  // Seed Decision 2: Active Under Scrutiny with Open Gaps
  store.decisions.set(2, {
    id: 2,
    owner_id: 1,
    folder_id: 1,
    folder_seq: 2,
    title: "Redis License Revolt: Commercial RSALv2 vs Hot Cutover to Valkey 7.2",
    description:
      "Redis transitioned from BSD to dual RSALv2/SSPL licensing. Decide whether to pay ₹28 Lakhs/yr for Redis Enterprise or execute a zero-downtime migration to Linux Foundation's Valkey 7.2 before the 60-day SOC-2 compliance audit.",
    problem_statement:
      "Should we pay ₹28L/yr in commercial Redis Enterprise fees or execute a 60-day hot cutover to Valkey 7.2 across our checkout session clusters?",
    record_type: "decision",
    status: "evaluating",
    language: "en",
    raw_input:
      "Legal: Unlicensed Redis 7.4+ binaries create SOC-2 audit exposure in 60 days. Backend Lead: Valkey 7.2 is a 100% RESP3 drop-in fork backed by AWS and Linux Foundation. VP Product: Pulling 3 senior engineers delays Q2 checkout roadmap.",
    transcript:
      "[00:02:40] Chief Legal Counsel: Redis switched to RSALv2. We must either sign their ₹28L/yr contract or remove Redis 7.4+ dependencies before our SOC-2 audit in 60 days.\n[00:05:15] Principal Architect: Valkey 7.2 is wire-compatible with RESP3. Swapping endpoints takes 1 sprint if we aren't using RedisJSON or RediSearch modules.\n[00:08:30] VP of Product: If this pulls 3 senior engineers off Q2 roadmap or causes a checkout cache stampede, the revenue loss exceeds ₹28L.",
    transcript_reviewed: true,
    points: {
      facts: [
        "SOC-2 software license compliance audit occurs in 60 days.",
        "Commercial Redis Enterprise quote is ₹28 Lakhs/year.",
        "Valkey 7.2 is a Linux Foundation BSD fork supporting RESP3.",
      ],
      assumptions: [
        "Our services do not depend on proprietary Redis modules (RedisJSON, RediSearch).",
        "Migration will take 3 senior engineers away from Q2 product features.",
      ],
      feelings: ["Product leadership worries about Q2 roadmap slippage."],
      pros: [
        "Valkey eliminates ₹28L/yr recurring license fee and future vendor lock-in.",
        "AWS ElastiCache natively supports Valkey with lower node pricing.",
      ],
      cons: [
        "Risk of checkout cache stampede if cluster cutover is mishandled.",
        "Short 60-day compliance window.",
      ],
      mixed_points: ["AWS managed Valkey provides 24/7 patching without relying on volunteer maintainers."],
      contradictions: [
        "SRE expressed concern about open-source volunteer patching, while AWS ElastiCache for Valkey provides commercial SLA patching.",
      ],
      unknowns: [
        "Which exact Redis modules and Lua scripts are active in production?",
        "Does AWS ElastiCache for Valkey support blue-green zero-downtime replication from Redis 7.2?",
      ],
      summary: "Weighing a ₹28L/yr license fee against engineering opportunity cost and 60-day cutover risk to Valkey.",
      reviewed: false,
      reviewed_at: null,
    },
    points_reviewed: false,
    fault_lines: {
      Assumptions: 2,
      Evidence: 0,
      "Blind spots": 1,
      Bias: 1,
      "Trade-offs": 1,
      Alternatives: 2,
    },
    gaps: {
      gaps: [
        {
          id: "gap-redis-1",
          question: "Do any production services rely on proprietary Redis modules (RedisJSON, RediSearch, RedisTimeSeries) incompatible with Valkey 7.2?",
          reason: "If proprietary modules are used, Valkey is not a drop-in swap and engineering effort jumps from 1 sprint to 4+ sprints.",
          importance: "critical",
          priority_score: 98,
          affected_options: ["Hot Cutover to Valkey 7.2", "Commercial Redis Enterprise"],
          recommended_resolution_method: "ask_user",
          status: "pending",
          answer: null,
          research_query: "Valkey 7.2 compatibility with Redis modules RESP3 migration checklist",
          created_at: now,
          updated_at: now,
        },
        {
          id: "gap-redis-2",
          question: "What is AWS ElastiCache for Valkey SLA, CVE backport policy, and pricing discount vs Redis?",
          reason: "Directly resolves SRE's concern about relying on open-source volunteers for 24/7 security patches.",
          importance: "high",
          priority_score: 88,
          affected_options: ["AWS ElastiCache for Valkey", "Commercial Redis Enterprise"],
          recommended_resolution_method: "web_research",
          status: "pending",
          answer: null,
          research_query: "AWS ElastiCache for Valkey pricing discount SLA security patches vs Redis",
          created_at: now,
          updated_at: now,
        },
      ],
      detected_at: now,
    },
    research: { requests: [], findings: [] },
    analysis: {},
    recommendation: {},
    roadmap: {},
    domain: "SOFTWARE",
    created_at: now,
    updated_at: now,
  });

  // Seed Decision 3: Early Stage Draft in Folder 2
  store.decisions.set(3, {
    id: 3,
    owner_id: 1,
    folder_id: 2,
    folder_seq: 1,
    title: "Enterprise B2B Launch: Ship Q2 MVP with Core RBAC vs Wait for Full SOC-2 Type II",
    description:
      "Determine whether to launch our B2B analytics MVP to 12 design-partner enterprises this quarter with basic RBAC and audit logs, or delay general release by 4 months until SOC-2 Type II attestation completes.",
    problem_statement:
      "Should we ship our B2B MVP to enterprise pilots in Q2 with RBAC + immutable audit logs, or wait 16 weeks for full SOC-2 Type II certification?",
    record_type: "decision",
    status: "evaluating",
    language: "en",
    raw_input:
      "Sales says 8 of 12 enterprise prospects need RBAC and immutable audit logs immediately, and 5 will accept a SOC-2 bridge letter + Type I report to start paid pilots.",
    transcript: "",
    transcript_reviewed: false,
    points: {},
    points_reviewed: false,
    fault_lines: {
      Assumptions: 1,
      Evidence: 0,
      "Blind spots": 0,
      Bias: 0,
      "Trade-offs": 0,
      Alternatives: 0,
    },
    gaps: {},
    research: {},
    analysis: {},
    recommendation: {},
    roadmap: {},
    domain: "PRODUCT",
    created_at: now,
    updated_at: now,
  });

  // Seed Attachment for Decision 1 (for RAG panel demo)
  store.attachments.set(1, {
    id: 1,
    owner_id: 1,
    decision_id: 1,
    original_name: "Q1_2026_AWS_Billing_And_Colocation_Quotes.txt",
    media_type: "text/plain",
    file_size: 1480,
    extracted_text:
      "Q1 2026 Infrastructure Cost Audit:\n- Current AWS ap-south-1 monthly spend: ₹5,33,000/month (₹64 Lakhs/year).\n- Breakdown: Managed RDS PostgreSQL (db.r6g.4xlarge Multi-AZ) = ₹2,40,000/mo; Cross-AZ Data Transfer Egress = ₹1,25,000/mo; Elastic ECS API nodes = ₹1,15,000/mo; S3 & CloudWatch = ₹53,000/mo.\n- AWS 3-Year EDP Proposal: 28% discount conditional on ₹1.48 Crore minimum 36-month commitment.\n- CtrlS Mumbai Tier-4 Colocation Quote: 4x Dell PowerEdge R760 NVMe servers (₹22L capex) + Quarter Rack + 10Gbps AWS Direct Connect + 4-hour Smart Hands SLA = ₹1,25,000/month operational cost.\n- Projected 3-year Hybrid TCO (Bare-Metal DB/Workers + AWS Elastic APIs): ₹74 Lakhs total vs ₹1.48 Crores AWS EDP (net savings ₹74 Lakhs).",
    created_at: now,
  });

  store.attachments.set(2, {
    id: 2,
    owner_id: 1,
    decision_id: 2,
    original_name: "Redis_Cluster_Inventory_Audit.txt",
    media_type: "text/plain",
    file_size: 760,
    extracted_text:
      "Production Redis Inventory (April 2026):\n- Cluster A (Checkout Sessions): Redis 7.2.4, 3 shards, standard SET/GET/HSET/EXPIRE commands, zero proprietary modules.\n- Cluster B (Rate Limiter): Redis 7.2.4, Lua sliding-window script using standard EVALSHA, zero RediSearch or RedisJSON usage.\n- AWS ElastiCache for Valkey 7.2 offers 20% lower node pricing than ElastiCache for Redis OSS and supports live online migration with zero downtime.",
    created_at: now,
  });

  return store;
}

declare global {
  var __decisionLensStore: DecisionLensStore | undefined;
}

export function getStore(): DecisionLensStore {
  if (!globalThis.__decisionLensStore) {
    globalThis.__decisionLensStore = createInitialStore();
  }
  return globalThis.__decisionLensStore;
}

export function getFolderDecisionCount(store: DecisionLensStore, folderId: number): number {
  let count = 0;
  for (const d of Array.from(store.decisions.values())) {
    if (d.folder_id === folderId) count += 1;
  }
  return count;
}
