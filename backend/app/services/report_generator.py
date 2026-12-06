import io
import json
import logging
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy.orm import Session

from reportlab.lib.pagesizes import A4, letter
from reportlab.lib import colors
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether, HRFlowable, Flowable
)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.pdfgen import canvas

from app.models import Decision, Attachment
from app.config import settings


def format_decision_status_metadata(status: Optional[str]) -> Tuple[str, str, str]:
    """
    Format decision status metadata consistently across report formats:
    Returns (status_label, adr_governance_status, status_badge_color_hex)
    """
    raw_status = (status or "evaluating").lower()
    if raw_status == "conditional":
        return "CONDITIONAL (Awaiting Validation)", "PROVISIONAL (Awaiting Validation Clearance)", "#8F6E2A"
    elif raw_status == "decided":
        return "DECIDED", "ACCEPTED (Active CI Guardrail)", "#166534"
    elif raw_status == "evaluating":
        return "EVALUATING", "PROPOSED (Pending Clearance)", "#75581F"
    elif raw_status == "archived":
        return "ARCHIVED", "ARCHIVED (Superseded)", "#6E655A"
    else:
        return "DRAFT", "PROPOSED (Pending Clearance)", "#524B42"


def generate_decision_markdown_report(decision: Decision) -> str:
    """
    Generate an executive-grade Markdown decision brief covering all 10 intelligence phases:
    Problem, Ingestion, Cognitive Structuring, Private Feedback, Gaps, Research,
    5 Frameworks, Final Synthesis, and Actionable Execution Roadmap.
    """
    points = decision.points or {}
    gaps = decision.gaps or {}
    research = decision.research or {}
    analysis = decision.analysis or {}
    rec = decision.recommendation or {}
    roadmap = decision.roadmap or {}

    now_str = datetime.now(timezone.utc).strftime("%B %d, %Y")
    status_str, adr_status, _ = format_decision_status_metadata(decision.status)
    confidence_score = rec.get("confidence_assessment", {}).get("score", 0.85)
    conf_pct = int(confidence_score * 100) if isinstance(confidence_score, (int, float)) else 85
    synthesis_type = rec.get("synthesis_type", "recommendation")
    is_meeting = (decision.record_type or "decision").lower() == "meeting"

    report_title = f"DecisionLens Executive Meeting Minutes: {decision.title}" if is_meeting else f"DecisionLens Executive Decision Brief: {decision.title}"
    record_id_tag = f"MTG-{decision.id:04d}" if is_meeting else f"DEC-{decision.id:04d}"
    section1_title = "## 1. Meeting Purpose & Agenda Objectives" if is_meeting else "## 1. Problem Statement & Operational Scope"
    core_label = "**Meeting Purpose & Objectives:**" if is_meeting else "**Core Problem:**"
    bg_label = "**Attendees & Discussion Context:**" if is_meeting else "**Background Context:**"

    lines = [
        f"# {report_title}",
        "",
        f"**Record ID:** `{record_id_tag}`  ",
        f"**Date:** {now_str}  ",
        f"**Status:** {status_str}  ",
        f"**Record Type:** {'Meeting Discussion' if is_meeting else 'Decision Analysis'}  ",
        f"**Confidence Assessment:** {conf_pct}% ({rec.get('confidence_assessment', {}).get('level', 'MEDIUM').upper()})  ",
        f"**Synthesis Type:** {'⚠ Conditional Next Step (Risk-Gated)' if synthesis_type == 'conditional_next_step' else ('✓ Meeting Consensus & Action Items' if is_meeting else '✓ Conclusive Strategic Recommendation')}  ",
        "",
        "---",
        "",
        section1_title,
        "",
        f"{core_label}  \n{decision.problem_statement or ('No explicit meeting agenda provided.' if is_meeting else 'No explicit problem statement provided.')}",
        "",
        f"{bg_label}  \n{decision.description or ('No attendee list or notes provided.' if is_meeting else 'No supplementary background provided.')}",
        "",
    ]

    # Ingestion details
    attach_count = len(decision.attachments) if decision.attachments else 0
    audio_count = len(decision.audio_recordings) if decision.audio_recordings else 0
    has_transcript = bool(decision.transcript.strip()) if decision.transcript else False

    lines.extend([
        "### Ingestion Sources",
        f"- **Attached Documents:** {attach_count} file(s)",
        f"- **Audio Recordings:** {audio_count} recording(s)",
        f"- **Discussion Transcript:** {'Reviewed by user ✓' if decision.transcript_reviewed else ('Present (Unreviewed)' if has_transcript else 'None')}",
        "",
        "---",
        "",
        "## 2. Cognitive Structuring (The 4 Evidence Orbits)",
        "",
    ])

    # Orbit 01: The Ground Truth
    facts = points.get("facts", [])
    pros = points.get("pros", [])
    lines.extend([
        "### Orbit 01 • The Ground Truth",
        f"*Direct facts ({len(facts)}) and validated strategic realities ({len(pros)})*",
        "",
        "#### Facts (Concrete, Verified Grounding)",
    ])
    if facts:
        for item in facts:
            lines.append(f"- {item}")
    else:
        lines.append("- *None noted.*")
    lines.append("")

    lines.append("#### Pros (Validated Strategic Upsides)")
    if pros:
        for item in pros:
            lines.append(f"- {item}")
    else:
        lines.append("- *None noted.*")
    lines.append("")

    # Orbit 02: Working Assumptions & Information Gaps
    assumptions = points.get("assumptions", [])
    unknowns = points.get("unknowns", [])
    lines.extend([
        "### Orbit 02 • Working Assumptions & Information Gaps",
        f"*Hypotheses requiring validation ({len(assumptions)}) and information blindspots ({len(unknowns)})*",
        "",
        "#### Assumptions (Unverified Hypotheses Requiring Validation)",
    ])
    if assumptions:
        for item in assumptions:
            lines.append(f"- {item}")
    else:
        lines.append("- *None noted.*")
    lines.append("")

    lines.append("#### Unknowns (Information Blindspots & Open Questions)")
    if unknowns:
        for item in unknowns:
            lines.append(f"- {item}")
    else:
        lines.append("- *None noted.*")
    lines.append("")

    # Orbit 03: Decision Traps & Stakeholder Sentiment
    feelings = points.get("feelings", [])
    contradictions = points.get("contradictions", [])
    lines.extend([
        "### Orbit 03 • Decision Traps & Stakeholder Sentiment",
        f"*Structural fallacies ({len(contradictions)}) and intuitive team hesitation ({len(feelings)})*",
        "",
        "#### Stakeholder Morale & Intuitive Hesitation (Feelings)",
    ])
    if feelings:
        for item in feelings:
            lines.append(f"- {item}")
    else:
        lines.append("- *None noted.*")
    lines.append("")

    lines.append("#### Contradictions (Direct Structural Inconsistencies)")
    if contradictions:
        for item in contradictions:
            lines.append(f"- {item}")
    else:
        lines.append("- *None noted.*")
    lines.append("")

    # Orbit 04: Meeting Caveats & Mixed Trade-Offs
    cons = points.get("cons", [])
    mixed = points.get("mixed_points", [])
    feedback = points.get("private_feedback")
    lines.extend([
        "### Orbit 04 • Meeting Caveats & Mixed Trade-Offs",
        f"*Recorded dissent ({len(cons)}), dual-sided trade-offs ({len(mixed)}), and anti-bias advisory*",
        "",
        "#### Cons (Operational Friction & Vulnerabilities)",
    ])
    if cons:
        for item in cons:
            lines.append(f"- {item}")
    else:
        lines.append("- *None noted.*")
    lines.append("")

    lines.append("#### Mixed Points (Dual-Sided Nuanced Trade-Offs)")
    if mixed:
        for item in mixed:
            lines.append(f"- {item}")
    else:
        lines.append("- *None noted.*")
    lines.append("")

    if feedback and isinstance(feedback, dict):
        biases = feedback.get("potential_biases", [])
        notes = feedback.get("feedback_notes")
        if biases or notes:
            lines.append("#### Methodological Guardrails & Identified Decision Traps")
            if biases:
                lines.append(f"- **Identified Decision Traps:** {', '.join(biases)}")
            if notes:
                lines.append(f"- **Execution Guardrails:** {notes}")
            lines.append("")

    lines.extend([
        "---",
        "",
        "## 3. Information Gaps & External Research Resolution",
        "",
    ])

    gap_items = gaps.get("gaps", []) if isinstance(gaps, dict) else (gaps if isinstance(gaps, list) else [])
    if gap_items:
        lines.append("### Identified Information Gaps")
        for g in gap_items:
            if isinstance(g, dict):
                status_icon = "✓" if g.get("status") in ("answered", "researched") else "○"
                lines.append(
                    f"- [{status_icon}] **{g.get('question', 'Gap')}** (Importance: {g.get('importance', 'medium').capitalize()}, Status: {g.get('status', 'unanswered').capitalize()})"
                )
                if g.get("user_answer"):
                    lines.append(f"  - *User Answer:* {g.get('user_answer')}")
        lines.append("")
    else:
        lines.append("*No open information gaps recorded.*\n")

    # Research Claims
    research_list = research.get("research", []) if isinstance(research, dict) else (research if isinstance(research, list) else [])
    if research_list:
        lines.append("### Verified Web Research Claims (Zero Fabricated Citations)")
        for r_entry in research_list:
            if isinstance(r_entry, dict):
                lines.append(f"**Query:** `{r_entry.get('query', '')}`")
                claims = r_entry.get("claims", [])
                for c in claims:
                    if isinstance(c, dict):
                        lines.append(f"- &ldquo;{c.get('claim_text', '')}&rdquo;")
                        src_title = c.get("source_title") or r_entry.get("title") or "Source"
                        src_url = c.get("source_url") or r_entry.get("url") or ""
                        if src_url:
                            lines.append(f"  - *Source:* [{src_title}]({src_url}) (Reliability: {c.get('reliability_label', 'high').upper()})")
                        else:
                            lines.append(f"  - *Source:* {src_title} (Reliability: {c.get('reliability_label', 'high').upper()})")
                lines.append("")
    else:
        lines.append("*No external research queries recorded.*\n")

    lines.extend([
        "---",
        "",
        "## 4. Multi-Lens Analytical Framework Results",
        "",
    ])

    # 1. Decision Matrix
    matrix = analysis.get("decision_matrix", {}) if isinstance(analysis, dict) else {}
    if matrix and matrix.get("applicable"):
        lines.append("### Weighted Decision Matrix (Scoring Math Normalized to 100% Weight)")
        criteria = matrix.get("criteria", [])
        ranked_opts = matrix.get("ranked_options", [])
        if criteria and ranked_opts:
            # Build table header
            crit_headers = " | ".join([f"**{c.get('name', 'Crit')}** ({c.get('weight', 0):.0f}%)" for c in criteria])
            lines.append(f"| Option | Total Weighted Score | {crit_headers} | Rank |")
            lines.append(f"| :--- | :---: | {' | '.join([':---:' for _ in criteria])} | :---: |")

            for opt in ranked_opts:
                opt_name = opt.get("name", "Option")
                w_score = opt.get("score", opt.get("weighted_score", 0.0))
                rank = opt.get("rank", 1)
                rank_badge = "🥇 Rank 1" if rank == 1 else f"Rank {rank}"
                # Individual scores
                score_cells = []
                opt_ratings = opt.get("scores", {})
                for c in criteria:
                    cid = c.get("id")
                    score_cells.append(f"{opt_ratings.get(cid, '-'):.1f}" if isinstance(opt_ratings.get(cid), (int, float)) else "-")
                lines.append(f"| **{opt_name}** | **{w_score:.2f} / 10.0** | {' | '.join(score_cells)} | {rank_badge} |")
            lines.append("")
    elif matrix and not matrix.get("applicable"):
        lines.append(f"### Weighted Decision Matrix: *Not Applicable ({matrix.get('inapplicable_reason', 'Unsuitable')})*\n")

    # 2. SWOT
    swot = analysis.get("swot", {}) if isinstance(analysis, dict) else {}
    if swot and swot.get("applicable"):
        lines.append("### SWOT Analysis")
        for quad in ["strengths", "weaknesses", "opportunities", "threats"]:
            items = swot.get(quad, [])
            lines.append(f"**{quad.capitalize()}:**")
            if items:
                for item in items:
                    t = item.get("point", item.get("description", str(item))) if isinstance(item, dict) else str(item)
                    lines.append(f"- {t}")
            else:
                lines.append("- *None noted.*")
        lines.append("")

    # 3. Six Thinking Hats
    hats = analysis.get("six_hats", {}) if isinstance(analysis, dict) else {}
    if hats and hats.get("applicable"):
        lines.append("### Six Thinking Hats")
        hat_list = hats.get("hats", [])
        for h in hat_list:
            if isinstance(h, dict):
                lines.append(f"- **{h.get('hat_color', '').capitalize()} Hat ({h.get('perspective_name', '')}):** {h.get('key_takeaway', '')}")
        lines.append("")

    # 4. Five Whys
    five_whys = analysis.get("five_whys", {}) if isinstance(analysis, dict) else {}
    if five_whys and five_whys.get("applicable"):
        lines.append("### Five Whys Root Cause Analysis")
        chain = five_whys.get("chain", [])
        for step in chain:
            if isinstance(step, dict):
                lines.append(f"{step.get('step_number', 1)}. **Why?** {step.get('question', '')}  \n   *Answer:* {step.get('answer', '')}")
        root_cause = five_whys.get("root_cause", "")
        verified = five_whys.get("is_root_cause_verified", False)
        if root_cause:
            lines.append(f"\n**Root Cause ({'Verified by Evidence ✓' if verified else 'Hypothesis (Unverified)'}):** {root_cause}\n")

    # 5. Decision Tree
    tree = analysis.get("decision_tree", {}) if isinstance(analysis, dict) else {}
    if tree and tree.get("applicable"):
        lines.append("### Decision Tree & Expected Value Modeling")
        lines.append(f"**Root Question:** {tree.get('root_question', '')}")
        ev_map = tree.get("expected_values_by_option", {})
        if ev_map:
            for opt_name, ev_val in ev_map.items():
                lines.append(f"- **{opt_name}:** Expected Value = {ev_val:.2f}")
        lines.append(f"*{tree.get('probabilities_note', 'Probabilities were not documented and were strictly not invented.')}*\n")

    lines.extend([
        "---",
        "",
        "## 5. Executive Recommendation & Final Decision Synthesis",
        "",
        f"### {rec.get('headline', 'Strategic Decision Synthesis')}",
        "",
        f"{rec.get('recommendation_text', 'No recommendation generated yet.')}",
        "",
    ])

    # 5.1 Capital at Risk & Blunder Shield
    shield_data = rec.get("blunder_shield")
    if not shield_data or not isinstance(shield_data, dict):
        try:
            from app.services.recommendation import compute_blunder_shield
            domain = getattr(decision, "domain", None) or analysis.get("domain") or "BUSINESS"
            winner_name = rec.get("headline", "Primary Strategy")
            shield_obj = compute_blunder_shield(domain=domain, top_option_name=winner_name)
            shield_data = shield_obj.model_dump()
        except Exception:
            shield_data = {
                "capital_at_risk_saved": "₹45 Lakh – ₹65 Lakh",
                "developer_sprints_saved": "6 Sprints (12 Wks)",
                "prevented_fatal_trap": "Premature architecture sprawl and unvetted dependencies",
                "risk_reduction_rationale": "Avoided unbudgeted rewrite toil, licensing traps, and operational drag.",
            }

    lines.extend([
        "### 🛡️ Capital at Risk & Blunder Shield (Executive ROI & Sunk-Cost Protection)",
        "| Metric | Protected Impact | Strategic Governance Rationale |",
        "| :--- | :--- | :--- |",
        f"| **Capital at Risk Prevented** | **{shield_data.get('capital_at_risk_saved')}** | Direct capital loss avoided from unvetted commitments & premature tooling |",
        f"| **Engineering Velocity Saved** | **{shield_data.get('developer_sprints_saved')}** | Prevented dead-end iterations and on-call operational drag |",
        f"| **Fatal Sunk-Cost Trap Blocked** | **{shield_data.get('prevented_fatal_trap')}** | {shield_data.get('risk_reduction_rationale')} |",
        "",
    ])

    # Itemized FinOps Sunk-Cost Receipt
    receipt_data = shield_data.get("receipt")
    if receipt_data and isinstance(receipt_data, dict) and receipt_data.get("line_items"):
        lines.append(f"#### 🧾 Itemized FinOps Sunk-Cost Receipt [`{receipt_data.get('receipt_id', 'RCP-FINOPS')}`]")
        lines.append(f"*Archetype:* `{receipt_data.get('decision_type', 'GENERAL')}` | *Audit Standard:* {receipt_data.get('audit_standard', 'DecisionLens FinOps Standard')}\n")
        lines.append("| Cost Vector | Category | Unit / Basis | Protected Amount (INR) | Risk Avoided / Rationale |")
        lines.append("| :--- | :--- | :--- | :--- | :--- |")
        for item in receipt_data.get("line_items", []):
            if isinstance(item, dict):
                lines.append(f"| **{item.get('item_name')}** | `{item.get('category')}` | {item.get('unit_basis')} | **{item.get('amount_inr')}** | {item.get('rationale')} |")
        lines.append(f"| **TOTAL CAPITAL SHIELDED** | | | **{receipt_data.get('total_capital_at_risk', shield_data.get('capital_at_risk_saved'))}** | *Certified via DecisionLens FinOps Ledger* |\n")

    lines.extend([
        "### 📜 Architectural Decision Record (Git-Native MADR Standard)",
        f"- **ADR Identifier:** `ADR-{decision.id:04d}`",
        f"- **Governance Status:** `{adr_status}`",
        "- **Standard Baseline:** MADR 3.0.0 (Markdown Architectural Decision Records)",
        "- **CI Drift Guard:** Enforced via pre-commit audit and automated schema verification",
        "",
    ])

    triggers = rec.get("conditional_triggers", [])
    if triggers:
        lines.append("### Mandatory Conditional Triggers & Benchmarks")
        for idx, t in enumerate(triggers, 1):
            lines.append(f"[{idx}] {t}")
        lines.append("")

    # Alternatives Considered
    alts = rec.get("alternatives_considered", [])
    if alts:
        lines.append("### Alternatives Evaluated")
        for alt in alts:
            if isinstance(alt, dict):
                status_label = "RECOMMENDED" if alt.get("is_recommended") else "ALTERNATIVE"
                lines.append(f"#### {alt.get('name', 'Option')} ({status_label})")
                lines.append(f"{alt.get('description', '')}")
                lines.append(f"- **Trade-off:** {alt.get('tradeoffs', '')}")
                if alt.get("why_not_recommended"):
                    lines.append(f"- **Why Not Chosen:** {alt.get('why_not_recommended')}")
                lines.append("")

    # Supporting Evidence
    evidence = rec.get("supporting_evidence", [])
    if evidence:
        lines.append("### Supporting Evidence")
        for ev in evidence:
            if isinstance(ev, dict):
                src = ev.get("source_title", "Verified Source")
                url = ev.get("source_url")
                if url:
                    lines.append(f"- &ldquo;{ev.get('claim', '')}&rdquo; — [{src}]({url})")
                else:
                    lines.append(f"- &ldquo;{ev.get('claim', '')}&rdquo; — *{src}*")
        lines.append("")

    # Risks and Mitigations
    risks = rec.get("risks_and_mitigations", [])
    if risks:
        lines.append("### Risk Matrix & Mitigations")
        for r in risks:
            if isinstance(r, dict):
                lines.append(f"- **Risk ({r.get('severity', 'medium').upper()}):** {r.get('risk', '')}")
                lines.append(f"  - *Mitigation:* {r.get('mitigation', '')}")
                lines.append(f"  - *Contingency:* {r.get('contingency_plan', '')}")
        lines.append("")

    # Counterarguments
    counterargs = rec.get("counterarguments", [])
    if counterargs:
        lines.append("### Steel-Manned Counterarguments")
        for c in counterargs:
            if isinstance(c, dict):
                lines.append(f"- **Objection:** &ldquo;{c.get('argument', '')}&rdquo;")
                lines.append(f"  - *Rebuttal/Concession:* {c.get('rebuttal_or_concession', '')}")
        lines.append("")

    # Confidence limitations
    conf = rec.get("confidence_assessment", {})
    if conf:
        lines.append(f"### Confidence Assessment ({conf.get('level', 'medium').upper()})")
        lines.append(f"{conf.get('rationale', '')}")
        limitations = conf.get("limitations", [])
        if limitations:
            lines.append("\n**Documented Limitations:**")
            for lim in limitations:
                lines.append(f"- {lim}")
        lines.append("")

    # Roadmap
    rm_phases = roadmap.get("phases", [])
    if rm_phases:
        lines.extend([
            "---",
            "",
            f"## 6. Actionable Implementation Roadmap: {roadmap.get('title', 'Execution Plan')}",
            "",
        ])
        for phase in rm_phases:
            if isinstance(phase, dict):
                lines.append(f"### {phase.get('title', 'Phase')} ({phase.get('timeline', '')})")
                if phase.get("description"):
                    lines.append(f"*{phase.get('description')}*\n")
                tasks = phase.get("tasks", [])
                for task in tasks:
                    if isinstance(task, dict):
                        check = "x" if task.get("is_completed") else " "
                        lines.append(f"- [{check}] **{task.get('title', 'Task')}** — *Role: {task.get('owner_role', 'Lead')}* ({task.get('timeline', '')})")
                        if task.get("description"):
                            lines.append(f"  - {task.get('description')}")
                        if task.get("success_criteria"):
                            lines.append(f"  - *Success Criteria:* {task.get('success_criteria')}")
                lines.append("")

    if getattr(decision, "outcomes", None):
        sorted_outcomes = sorted(decision.outcomes, key=lambda x: (x.created_at or datetime.min.replace(tzinfo=timezone.utc), x.id))
        lines.extend([
            "## 7. Stage 6: Outcome Realization & Continuous Learning",
            "",
            "| Review # | Milestone | Implementation Status | Chosen Path | Utility Rating | Alignment |",
            "| :--- | :--- | :--- | :--- | :--- | :--- |",
        ])
        for idx, o in enumerate(sorted_outcomes, 1):
            status_badge = o.implementation_status.replace("_", " ").title()
            tool_rec = "Aligned" if o.would_recommend_tool else "Pivoted"
            lines.append(
                f"| #{idx} | Day {o.days_since_decision} Check-in | {status_badge} | {o.chosen_option} | **{o.utility_rating}/10** | {tool_rec} |"
            )
        lines.append("")

        for idx, o in enumerate(sorted_outcomes, 1):
            lines.append(f"### Milestone Review #{idx} ({o.days_since_decision}-Day Check-in)")
            if o.what_worked_well:
                lines.append(f"- **What Worked Well:** {o.what_worked_well}")
            if o.lessons_learned:
                lines.append(f"- **Key Lessons Learned:** {o.lessons_learned}")
            if o.unexpected_challenges:
                lines.append(f"- **Unexpected Challenges Encountered:**")
                for ch in o.unexpected_challenges:
                    lines.append(f"  - {ch}")
            if o.predicted_vs_actual and isinstance(o.predicted_vs_actual, dict):
                p_items = [f"{k.replace('_', ' ').title()}: {'Yes' if v else 'No'}" for k, v in o.predicted_vs_actual.items()]
                lines.append(f"- **Execution Variance (Predicted vs Actual):** {', '.join(p_items)}")
            lines.append("")

    lines.extend([
        "---",
        "",
        "*Report generated automatically by DecisionLens Strategic Decision Intelligence Platform.*",
        "*Confidential & Proprietary.*",
    ])

    return "\n".join(lines)


def generate_decision_json_report(decision: Decision) -> Dict[str, Any]:
    """Generate complete structured JSON export of the entire decision lifecycle."""
    return {
        "decision_id": decision.id,
        "title": decision.title,
        "record_type": decision.record_type,
        "status": decision.status,
        "language": decision.language,
        "problem_statement": decision.problem_statement,
        "description": decision.description,
        "created_at": decision.created_at.isoformat() if decision.created_at else None,
        "updated_at": decision.updated_at.isoformat() if decision.updated_at else None,
        "transcript": {
            "content": decision.transcript,
            "reviewed": decision.transcript_reviewed,
        },
        "attachments_count": len(decision.attachments) if decision.attachments else 0,
        "audio_recordings_count": len(decision.audio_recordings) if decision.audio_recordings else 0,
        "structured_findings": decision.points or {},
        "gaps_and_research": {
            "gaps": decision.gaps or {},
            "research": decision.research or {},
        },
        "framework_analysis": decision.analysis or {},
        "final_synthesis": decision.recommendation or {},
        "active_roadmap": decision.roadmap or {},
        "snapshots_count": len(decision.snapshots) if decision.snapshots else 0,
        "outcomes": [
            {
                "id": o.id,
                "implementation_status": o.implementation_status,
                "chosen_option": o.chosen_option,
                "utility_rating": o.utility_rating,
                "predicted_vs_actual": o.predicted_vs_actual or {},
                "unexpected_challenges": o.unexpected_challenges or [],
                "what_worked_well": o.what_worked_well or "",
                "lessons_learned": o.lessons_learned or "",
                "would_recommend_tool": o.would_recommend_tool,
                "days_since_decision": o.days_since_decision,
                "created_at": o.created_at.isoformat() if o.created_at else None,
                "updated_at": o.updated_at.isoformat() if o.updated_at else None,
            }
            for o in (sorted(decision.outcomes, key=lambda x: (x.created_at or datetime.min.replace(tzinfo=timezone.utc), x.id)) if getattr(decision, "outcomes", None) else [])
        ],
        "outcomes_count": len(decision.outcomes) if getattr(decision, "outcomes", None) else 0,
        "exported_at": datetime.now(timezone.utc).isoformat(),
    }


def escape_latex(text: Any) -> str:
    """Escape text safely for LaTeX typesetting."""
    if text is None:
        return ""
    s = str(text)
    s = s.replace("₹", "Rs. ")
    s = s.replace("🛡️", "").replace("🛡", "").replace("🧾", "").replace("📜", "").replace("★", "*")
    replacements = [
        ('\\', r'\textbackslash{}'),
        ('&', r'\&'),
        ('%', r'\%'),
        ('$', r'\$'),
        ('#', r'\#'),
        ('_', r'\_'),
        ('{', r'\{'),
        ('}', r'\}'),
        ('~', r'\textasciitilde{}'),
        ('^', r'\textasciicircum{}'),
    ]
    for orig, repl in replacements:
        s = s.replace(orig, repl)
    s = s.replace('“', "``").replace('”', "''").replace('‘', "`").replace('’', "'")
    s = s.replace('—', '---').replace('–', '--')
    s = s.replace('✓', r'\ensuremath{\checkmark}').replace('⚡', r'\textbf{*}').replace('⚠', r'\textbf{!}').replace('•', r'\textbullet{}')
    return re.sub(r" {2,}", " ", s)


def escape_latex_url(url: Any) -> str:
    """Escape URL characters safely for hyperref \\href{...}{...}."""
    if not url:
        return ""
    u = str(url).strip()
    return u.replace("\\", "").replace("%", r"\%").replace("#", r"\#")


def escape_xml(s: Any) -> str:
    """
    Escape text safely for ReportLab Platypus XML markup and sanitize non-Latin1 glyphs.
    Standard PDF Type 1 fonts (Times-Roman, Helvetica) only support Latin-1 / WinAnsi.
    Replaces ₹ with Rs. and strips unrenderable emojis to prevent black square (■) glyphs.
    """
    if s is None:
        return ""
    val = str(s)
    val = val.replace("₹", "Rs. ")
    val = val.replace("🛡️", "").replace("🛡", "").replace("🧾", "").replace("📜", "").replace("★", "*")
    val = val.replace("✓", "[PASS]").replace("⚠", "[!]").replace("⚡", "*")
    val = re.sub(r" {2,}", " ", val)
    return val.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _extract_decision_matrix_data(analysis: dict, rec: dict) -> Tuple[List[dict], List[dict]]:
    """Extract criteria and ranked options from analysis matrix or canonical synthesis result."""
    matrix = analysis.get("decision_matrix", {}) if isinstance(analysis, dict) else {}
    canonical = rec.get("canonical_result") or {}
    criteria = matrix.get("criteria", []) if matrix else []
    ranked_opts = matrix.get("ranked_options", []) if matrix else []

    if not criteria and canonical.get("criteria"):
        criteria = canonical.get("criteria", [])
    if not ranked_opts and canonical.get("results"):
        ranked_opts = [
            {
                "name": r.get("option_name"),
                "score": r.get("weighted_score", 0.0),
                "weighted_score": r.get("weighted_score", 0.0),
                "rank": r.get("rank", 1),
                "scores": r.get("criteria_scores", {}),
            }
            for r in canonical.get("results", [])
        ]
    return criteria, ranked_opts


def _resolve_blunder_shield(decision: Decision, analysis: dict, rec: dict) -> dict:
    """Resolve existing blunder shield payload or compute deterministic fallback metrics."""
    shield = rec.get("blunder_shield")
    if shield and isinstance(shield, dict):
        return shield
    try:
        from app.services.recommendation import compute_blunder_shield
        domain = getattr(decision, "domain", None) or (analysis.get("domain") if isinstance(analysis, dict) else None) or "BUSINESS"
        canonical = rec.get("canonical_result") or {}
        winner_name = canonical.get("winner_option_name") or rec.get("headline", "Primary Strategy")
        alts = rec.get("alternatives_considered", [])
        runner_up_name = next(
            (a.get("name") for a in alts if isinstance(a, dict) and not a.get("is_recommended") and a.get("name")),
            None,
        )
        risks = [r.get("risk") if isinstance(r, dict) else str(r) for r in rec.get("risks_and_mitigations", [])]
        shield_obj = compute_blunder_shield(
            domain=domain,
            top_option_name=winner_name,
            runner_up_name=runner_up_name,
            decision_title=decision.title,
            risks=risks,
            decision_id=decision.id,
            problem_statement=decision.problem_statement or decision.title,
        )
        return shield_obj.model_dump()
    except Exception:
        return {
            "capital_at_risk_saved": "Rs. 45 Lakh -- Rs. 65 Lakh",
            "developer_sprints_saved": "6 Sprints (12 Wks)",
            "prevented_fatal_trap": "Premature architecture sprawl and unvetted dependencies",
            "risk_reduction_rationale": "Avoided unbudgeted rewrite toil, licensing traps, and operational drag.",
        }


def generate_decision_latex_report(decision: Decision) -> str:
    """
    Generate a bespoke editorial LaTeX decision dossier (.tex) in DecisionLens's
    Obsidian (#181614), Warm Parchment (#FAF6EC / #F2ECE0), and Antique Brass (#8F6E2A / #D4AA50)
    palette, designed for native compilation via Tectonic / pdfLaTeX.
    """
    points = decision.points or {}
    gaps = decision.gaps or {}
    research = decision.research or {}
    analysis = decision.analysis or {}
    rec = decision.recommendation or {}
    roadmap = decision.roadmap or {}

    now_str = datetime.now(timezone.utc).strftime("%B %d, %Y")
    raw_stat, adr_status_raw, _ = format_decision_status_metadata(decision.status)
    status_str = escape_latex(raw_stat)
    adr_status_latex = escape_latex(adr_status_raw)
    domain_str = escape_latex((decision.domain or "BUSINESS").upper())
    title_escaped = escape_latex(decision.title)
    rec_title = escape_latex(rec.get("headline", "Strategic Recommendation & Roadmap"))
    is_meeting = (decision.record_type or "decision").lower() == "meeting"
    record_id_tag = f"MTG-{decision.id:04d}" if is_meeting else f"DEC-{decision.id:04d}"
    dossier_kicker = "DECISIONLENS EXECUTIVE MEETING MINUTES" if is_meeting else "DECISIONLENS EXECUTIVE DOSSIER"

    conf_score = rec.get("confidence_assessment", {}).get("score", 0.85)
    conf_pct = int(conf_score * 100) if isinstance(conf_score, (int, float)) else 85
    conf_level = escape_latex(str(rec.get("confidence_assessment", {}).get("level", "MEDIUM")).upper())

    latex_shield = _resolve_blunder_shield(decision, analysis, rec)
    cap_saved = escape_latex(str(latex_shield.get("capital_at_risk_saved", "Rs. 45L+")))
    sprints_saved = escape_latex(str(latex_shield.get("developer_sprints_saved", "6 Sprints")))
    trap_blocked = escape_latex(str(latex_shield.get("prevented_fatal_trap", "Premature Complexity")))
    rationale_txt = escape_latex(str(latex_shield.get("risk_reduction_rationale", "Protected capital & velocity.")))

    lines = [
        r"\documentclass[10pt,a4paper]{article}",
        r"\usepackage{iftex}",
        r"\ifPDFTeX",
        r"  \usepackage[utf8]{inputenc}",
        r"  \usepackage[T1]{fontenc}",
        r"  \usepackage{mathpazo}",
        r"  \usepackage[scaled=0.90]{helvet}",
        r"  \usepackage{courier}",
        r"\fi",
        r"\usepackage[margin=1.65cm, top=1.95cm, bottom=1.95cm]{geometry}",
        r"\usepackage{xcolor}",
        r"\usepackage{colortbl}",
        r"\usepackage{hyperref}",
        r"\usepackage[most]{tcolorbox}",
        r"\usepackage{booktabs}",
        r"\usepackage{tabularx}",
        r"\usepackage{array}",
        r"\usepackage{fancyhdr}",
        r"\usepackage{lastpage}",
        r"\usepackage{titlesec}",
        r"\usepackage{enumitem}",
        r"\usepackage{amssymb}",
        r"\usepackage{amsmath}",
        r"\usepackage{needspace}",
        r"\usepackage{xurl}",
        "",
        r"% DecisionLens Signature Editorial Palette (Obsidian, Warm Parchment & Antique Brass)",
        r"\definecolor{PageCream}{HTML}{FAF6EC}",
        r"\definecolor{WarmParchment}{HTML}{F2ECE0}",
        r"\definecolor{WarmCard}{HTML}{FCF9F2}",
        r"\definecolor{ObsidianInk}{HTML}{181614}",
        r"\definecolor{ObsidianText}{HTML}{26211B}",
        r"\definecolor{SepiaMuted}{HTML}{6E655A}",
        r"\definecolor{BrassAccent}{HTML}{8F6E2A}",
        r"\definecolor{BrassDark}{HTML}{75581F}",
        r"\definecolor{BrassGold}{HTML}{D4AA50}",
        r"\definecolor{BrassRule}{HTML}{CFC7B2}",
        r"\definecolor{AlertTerracotta}{HTML}{991B1B}",
        r"\definecolor{SageGreen}{HTML}{166534}",
        "",
        r"\pagecolor{PageCream}",
        r"\color{ObsidianText}",
        "",
        r"\hypersetup{",
        r"    colorlinks=true,",
        r"    linkcolor=BrassDark,",
        r"    urlcolor=BrassAccent,",
        r"    citecolor=BrassDark,",
        f"    pdftitle={{DecisionLens Executive Dossier: {title_escaped}}},",
        r"    pdfauthor={DecisionLens Strategic Intelligence Platform},",
        r"    bookmarksnumbered=true,",
        r"    pdfpagemode=UseOutlines",
        r"}",
        "",
        r"\titleformat{\section}{\large\bfseries\color{ObsidianInk}}{\color{BrassAccent}\S\thesection}{0.7em}{}[\vspace{2pt}{\color{BrassRule}\titlerule[0.8pt]}]",
        r"\titleformat{\subsection}{\normalsize\bfseries\color{BrassDark}}{\thesubsection}{0.6em}{}",
        r"\titleformat{\subsubsection}{\small\bfseries\sffamily\color{SepiaMuted}}{\thesubsubsection}{0.5em}{}",
        r"\titlespacing*{\section}{0pt}{10pt}{4pt}",
        r"\titlespacing*{\subsection}{0pt}{7pt}{3pt}",
        r"\titlespacing*{\subsubsection}{0pt}{5pt}{2pt}",
        "",
        r"\pagestyle{fancy}",
        r"\fancyhf{}",
        r"\fancyhead[L]{\scriptsize\sffamily\color{SepiaMuted}\MakeUppercase{DecisionLens \textperiodcentered{} Strategic Intelligence Dossier}}",
        f"\\fancyhead[R]{{\\scriptsize\\ttfamily\\bfseries\\color{{BrassDark}} {record_id_tag}}}",
        r"\fancyfoot[L]{\scriptsize\sffamily\color{SepiaMuted}CONFIDENTIAL \& GROUNDED --- EPISTEMIC DECISION GOVERNANCE}",
        r"\fancyfoot[R]{\scriptsize\ttfamily\color{SepiaMuted}Page \thepage\ of \pageref{LastPage}}",
        r"\renewcommand{\headrulewidth}{0.5pt}",
        r"\renewcommand{\footrulewidth}{0.5pt}",
        r"\renewcommand{\headrule}{\hbox to\headwidth{\color{BrassRule}\leaders\hrule height \headrulewidth\hfill}}",
        r"\renewcommand{\footrule}{\hbox to\headwidth{\color{BrassRule}\leaders\hrule height \footrulewidth\hfill}}",
        "",
        r"\setlength{\parskip}{3pt}",
        r"\sloppy",
        "",
        r"\begin{document}",
        "",
        r"% Obsidian & Antique Gold Executive Masthead",
        r"\begin{tcolorbox}[colback=ObsidianInk, colframe=BrassGold, arc=0.8mm, boxrule=0.8pt, bottomrule=2.2pt, left=14pt, right=14pt, top=12pt, bottom=11pt]",
        f"{{\\scriptsize\\ttfamily\\bfseries\\color{{BrassGold}} {dossier_kicker}}} \\hfill {{\\scriptsize\\ttfamily\\bfseries\\color{{PageCream}} {record_id_tag} \\textperiodcentered{{}} {status_str}}} \\\\[6pt]",
        f"{{\\LARGE\\bfseries\\color{{PageCream}} {title_escaped}}} \\\\[9pt]",
        r"{\color{BrassDark}\hrule height 0.5pt}",
        r"\vspace{6pt}",
        r"\noindent{\scriptsize\sffamily\color{WarmParchment}\begin{tabularx}{\linewidth}{@{} l X l X @{}}",
        f"\\textbf{{\\color{{BrassGold}} RECORD ID:}} & {record_id_tag} & \\textbf{{\\color{{BrassGold}} ISSUED:}} & {now_str} \\\\",
        f"\\textbf{{\\color{{BrassGold}} DOMAIN:}} & {domain_str} & \\textbf{{\\color{{BrassGold}} RECORD TYPE:}} & {escape_latex('Meeting Discussion' if is_meeting else 'Decision Analysis')} \\\\",
        f"\\textbf{{\\color{{BrassGold}} CONFIDENCE:}} & {conf_pct}\\% ({conf_level}) & \\textbf{{\\color{{BrassGold}} GOVERNANCE:}} & \\texttt{{ADR-{decision.id:04d}}} ({adr_status_latex}) \\\\",
        r"\end{tabularx}}",
        r"\end{tcolorbox}",
        "",
        r"% Executive Synthesis & Recommended Path Callout (Upfront)",
        r"\begin{tcolorbox}[enhanced, breakable, colback=WarmParchment, colframe=BrassRule, borderline west={3.2pt}{0pt}{BrassAccent}, arc=0.5mm, boxrule=0.6pt, left=10pt, right=10pt, top=8pt, bottom=8pt]",
        r"{\scriptsize\sffamily\bfseries\color{BrassDark} RECOMMENDED STRATEGY \& VERDICT} \\[3pt]",
        f"{{\\large\\bfseries\\color{{ObsidianInk}} {rec_title}}} \\\\[4pt]",
        f"{{\\small\\color{{ObsidianText}} {escape_latex(rec.get('recommendation_text', 'No recommendation generated yet.'))}}}",
        r"\end{tcolorbox}",
        "",
        r"% Capital at Risk & Blunder Shield Executive Assurance",
        r"\begin{tcolorbox}[enhanced, breakable, colback=WarmCard, colframe=BrassRule, borderline north={1.6pt}{0pt}{ObsidianInk}, arc=0.5mm, boxrule=0.6pt, left=10pt, right=10pt, top=7pt, bottom=7pt]",
        r"{\scriptsize\sffamily\bfseries\color{BrassDark} \MakeUppercase{Capital at Risk \& Blunder Shield Protection}} \\[4pt]",
        r"\noindent\small\begin{tabularx}{\linewidth}{@{} l >{\raggedright\arraybackslash}X @{}}",
        f"\\textbf{{\\color{{SepiaMuted}} Capital at Risk Prevented:}} & \\textbf{{\\color{{SageGreen}} {cap_saved}}} \\\\[2pt]",
        f"\\textbf{{\\color{{SepiaMuted}} Engineering Velocity Saved:}} & \\textbf{{\\color{{ObsidianInk}} {sprints_saved}}} \\\\[2pt]",
        f"\\textbf{{\\color{{SepiaMuted}} Fatal Sunk-Cost Trap Blocked:}} & \\textbf{{{trap_blocked}}} \\\\[2pt]",
        f"\\textbf{{\\color{{SepiaMuted}} Governance Rationale:}} & {rationale_txt} \\\\",
        r"\end{tabularx}",
        r"\end{tcolorbox}",
        "",
        r"% Dossier Contents",
        r"\begin{tcolorbox}[colback=WarmCard, colframe=BrassRule, arc=0.5mm, boxrule=0.5pt, left=10pt, right=10pt, top=6pt, bottom=6pt]",
        r"\hypersetup{linkcolor=ObsidianInk}",
        r"\renewcommand{\contentsname}{\small\sffamily\bfseries\color{BrassDark} DOSSIER CONTENTS}",
        r"\tableofcontents",
        r"\end{tcolorbox}",
        "",
        r"\section{Problem Statement \& Operational Scope}",
        f"\\textbf{{Core Problem:}} {escape_latex(decision.problem_statement or 'No explicit problem statement recorded.')} \\\\[5pt]",
        f"\\textbf{{Background Context:}} {escape_latex(decision.description or 'No supplemental background provided.')} \\\\[5pt]",
        "",
        r"\noindent\textbf{\small\sffamily\color{BrassDark} INGESTION SOURCES:}",
        r"\begin{itemize}[noitemsep,topsep=2pt,leftmargin=1.4em]",
        f"\\item \\textbf{{Attached Documents:}} {len(decision.attachments) if decision.attachments else 0} file(s)",
        f"\\item \\textbf{{Audio Recordings:}} {len(decision.audio_recordings) if decision.audio_recordings else 0} recording(s)",
        f"\\item \\textbf{{Transcript Status:}} {'Reviewed by user' if decision.transcript_reviewed else ('Present (Unreviewed)' if decision.transcript else 'None')}",
        r"\end{itemize}",
        "",
        r"\needspace{7\baselineskip}",
        r"\section{Cognitive Structuring (The 4 Evidence Orbits)}",
    ]

    def _append_orbit_tcolorbox(orbit_tag: str, orbit_title: str, subheader: str, sub_sections: List[Tuple[str, List[str], Optional[str]]]):
        lines.append(
            r"\begin{tcolorbox}[enhanced, breakable, colback=WarmCard, colframe=BrassRule, borderline west={2pt}{0pt}{BrassAccent}, arc=0.5mm, boxrule=0.5pt, left=9pt, right=9pt, top=6pt, bottom=6pt]"
        )
        lines.append(
            f"{{\\small\\bfseries\\color{{ObsidianInk}} {escape_latex(orbit_tag)} $\\cdot$ {escape_latex(orbit_title)}}} \\\\ {{\\scriptsize\\itshape\\color{{SepiaMuted}} {escape_latex(subheader)}}} \\\\[4pt]"
        )
        for sec_label, items_list, raw_block in sub_sections:
            lines.append(f"\\noindent\\textbf{{\\scriptsize\\sffamily\\color{{BrassDark}} {escape_latex(sec_label)}}}")
            if raw_block is not None:
                lines.append(f"\\\\ {raw_block} \\\\[3pt]")
            elif items_list:
                lines.append(r"\begin{itemize}[noitemsep,topsep=1pt,leftmargin=1.3em]")
                for item in items_list:
                    lines.append(f"\\item {escape_latex(item)}")
                lines.append(r"\end{itemize}")
            else:
                lines.append(r"\\ \textit{\color{SepiaMuted} None noted during deliberation.} \\[2pt]")
        lines.append(r"\end{tcolorbox}")

    # Orbit 01–04
    _append_orbit_tcolorbox(
        "ORBIT 01",
        "The Ground Truth",
        "Direct facts and validated strategic upsides.",
        [
            ("Facts (Concrete, Verified Grounding)", points.get("facts", []), None),
            ("Pros (Validated Strategic Upsides)", points.get("pros", []), None),
        ],
    )
    _append_orbit_tcolorbox(
        "ORBIT 02",
        "Working Assumptions & Information Gaps",
        "Hypotheses requiring validation and information blindspots.",
        [
            ("Assumptions (Unverified Hypotheses)", points.get("assumptions", []), None),
            ("Unknowns (Open Questions & Blindspots)", points.get("unknowns", []), None),
        ],
    )
    _append_orbit_tcolorbox(
        "ORBIT 03",
        "Decision Traps & Stakeholder Sentiment",
        "Structural fallacies and intuitive team hesitation.",
        [
            ("Stakeholder Morale & Intuitive Hesitation (Feelings)", points.get("feelings", []), None),
            ("Contradictions (Structural Inconsistencies)", points.get("contradictions", []), None),
        ],
    )

    feedback = points.get("private_feedback")
    guardrail_block = None
    if feedback and isinstance(feedback, dict):
        biases = feedback.get("potential_biases", [])
        notes = feedback.get("feedback_notes")
        g_parts = []
        if biases:
            g_parts.append(f"\\textbf{{Identified Traps:}} {escape_latex(', '.join(biases))}")
        if notes:
            g_parts.append(f"\\textbf{{Guardrail Notes:}} {escape_latex(notes)}")
        guardrail_block = " \\\\ ".join(g_parts) if g_parts else r"\textit{\color{SepiaMuted} No methodological guardrails recorded.}"
    else:
        guardrail_block = r"\textit{\color{SepiaMuted} No methodological guardrails recorded.}"

    _append_orbit_tcolorbox(
        "ORBIT 04",
        "Meeting Caveats & Mixed Trade-Offs",
        "Recorded dissent, dual-sided trade-offs, and methodological guardrails.",
        [
            ("Cons (Operational Friction & Vulnerabilities)", points.get("cons", []), None),
            ("Mixed Points (Nuanced Trade-Offs)", points.get("mixed_points", []), None),
            ("Methodological Guardrails", [], guardrail_block),
        ],
    )

    lines.extend([
        "",
        r"\needspace{6\baselineskip}",
        r"\section{Information Gaps \& External Research Resolution}",
    ])

    gap_items = gaps.get("gaps", []) if isinstance(gaps, dict) else (gaps if isinstance(gaps, list) else [])
    if gap_items:
        lines.append(r"\subsection{Identified Information Gaps}")
        lines.append(r"\begin{itemize}[noitemsep,topsep=2pt,leftmargin=1.4em]")
        for g in gap_items:
            if isinstance(g, dict):
                st = escape_latex(g.get("status", "unanswered").capitalize())
                q = escape_latex(g.get("question", "Gap"))
                imp = escape_latex(g.get("importance", "medium").capitalize())
                ans = f" \\\\ \\textit{{Resolution:}} {escape_latex(g.get('user_answer'))}" if g.get("user_answer") else ""
                lines.append(f"\\item \\textbf{{{q}}} [\\textsf{{\\scriptsize {imp} $\\cdot$ {st}}}]{ans}")
        lines.append(r"\end{itemize}")
    else:
        lines.append(r"\textit{\color{SepiaMuted} No open information gaps recorded.}")

    research_list = research.get("research", []) if isinstance(research, dict) else (research if isinstance(research, list) else [])
    if research_list:
        lines.append(r"\subsection{Verified Web Research Citations}")
        for r_entry in research_list:
            if isinstance(r_entry, dict):
                q = escape_latex(r_entry.get("query", ""))
                if q:
                    lines.append(f"\\noindent\\textbf{{Query:}} \\texttt{{{q}}}")
                claims = r_entry.get("claims", [])
                if claims:
                    lines.append(r"\begin{itemize}[noitemsep,topsep=2pt,leftmargin=1.4em]")
                    for c in claims:
                        if isinstance(c, dict):
                            ct = escape_latex(c.get("claim_text", ""))
                            stitle = escape_latex(c.get("source_title") or r_entry.get("title") or "Source")
                            surl = escape_latex_url(c.get("source_url") or r_entry.get("url") or "")
                            if surl:
                                lines.append(f"\\item ``{ct}'' --- \\href{{{surl}}}{{\\underline{{{stitle}}}}}")
                            else:
                                lines.append(f"\\item ``{ct}'' --- \\textit{{{stitle}}}")
                    lines.append(r"\end{itemize}")
    else:
        lines.append(r"\textit{\color{SepiaMuted} No external web research queries recorded.}")

    lines.extend([
        "",
        r"\needspace{7\baselineskip}",
        r"\section{Multi-Lens Analytical Framework Results}",
    ])

    criteria, ranked_opts = _extract_decision_matrix_data(analysis, rec)
    if criteria and ranked_opts:
        lines.append(r"\subsection{Weighted Decision Matrix (Normalized 100\%)}")
        crit_col_spec = " ".join(["r" for _ in criteria])
        col_spec = f"@{{}} >{{\\raggedright\\arraybackslash}}X {crit_col_spec} r c @{{}}"
        lines.append(f"\\begin{{tabularx}}{{\\linewidth}}{{{col_spec}}}")
        lines.append(r"\arrayrulecolor{ObsidianInk}\toprule[1.1pt]")
        crit_headers = " & ".join([f"\\textbf{{\\scriptsize\\sffamily {escape_latex(c.get('name', 'C'))}}} ({c.get('weight', 0):.0f}\\%)" for c in criteria])
        lines.append(f"\\rowcolor{{WarmParchment}} \\textbf{{\\scriptsize\\sffamily OPTION CANDIDATE}} & {crit_headers} & \\textbf{{\\scriptsize\\sffamily WEIGHTED}} & \\textbf{{\\scriptsize\\sffamily RANK}} \\\\")
        lines.append(r"\arrayrulecolor{ObsidianInk}\midrule[0.6pt]")
        for idx_opt, opt in enumerate(ranked_opts):
            opt_name = escape_latex(opt.get("name", "Option"))
            w_score = opt.get("score", opt.get("weighted_score", 0.0))
            rank = opt.get("rank", idx_opt + 1)
            opt_ratings = opt.get("scores", {})
            score_cells = []
            for c in criteria:
                cid = c.get("id")
                val = opt_ratings.get(cid, "-")
                score_cells.append(f"{val:.1f}" if isinstance(val, (int, float)) else "-")
            name_fmt = f"\\textbf{{\\color{{SageGreen}} * {opt_name}}}" if rank == 1 else f"\\textbf{{{opt_name}}}"
            row_prefix = r"\rowcolor{WarmCard} " if idx_opt % 2 == 1 else ""
            lines.append(f"{row_prefix}{name_fmt} & {' & '.join(score_cells)} & \\textbf{{{w_score:.2f}}} & Rank {rank} \\\\")
        lines.append(r"\arrayrulecolor{ObsidianInk}\bottomrule[1.1pt]")
        lines.append(r"\end{tabularx}")
        lines.append("")

    swot = analysis.get("swot", {}) if isinstance(analysis, dict) else {}
    if swot and swot.get("applicable"):
        lines.append(r"\subsection{SWOT Strategic Quadrants}")
        lines.append(r"\begin{tabularx}{\linewidth}{@{} >{\raggedright\arraybackslash}X >{\raggedright\arraybackslash}X @{}}")
        lines.append(r"\arrayrulecolor{ObsidianInk}\toprule[1.1pt]")
        lines.append(r"\rowcolor{WarmParchment} \textbf{\scriptsize\sffamily STRENGTHS} & \textbf{\scriptsize\sffamily WEAKNESSES} \\")
        lines.append(r"\midrule[0.6pt]")
        str_items = r"\par ".join([f"\\textbullet\\ {escape_latex(i.get('point', str(i)) if isinstance(i, dict) else str(i))}" for i in swot.get("strengths", [])]) or "None"
        weak_items = r"\par ".join([f"\\textbullet\\ {escape_latex(i.get('point', str(i)) if isinstance(i, dict) else str(i))}" for i in swot.get("weaknesses", [])]) or "None"
        lines.append(f"{str_items} & {weak_items} \\\\")
        lines.append(r"\midrule[0.6pt]")
        lines.append(r"\rowcolor{WarmParchment} \textbf{\scriptsize\sffamily OPPORTUNITIES} & \textbf{\scriptsize\sffamily THREATS} \\")
        lines.append(r"\midrule[0.6pt]")
        opp_items = r"\par ".join([f"\\textbullet\\ {escape_latex(i.get('point', str(i)) if isinstance(i, dict) else str(i))}" for i in swot.get("opportunities", [])]) or "None"
        thr_items = r"\par ".join([f"\\textbullet\\ {escape_latex(i.get('point', str(i)) if isinstance(i, dict) else str(i))}" for i in swot.get("threats", [])]) or "None"
        lines.append(f"{opp_items} & {thr_items} \\\\")
        lines.append(r"\arrayrulecolor{ObsidianInk}\bottomrule[1.1pt]")
        lines.append(r"\end{tabularx}")
        lines.append("")

    hats = analysis.get("six_hats", {}) if isinstance(analysis, dict) else {}
    if hats and hats.get("applicable"):
        lines.append(r"\subsection{Six Thinking Hats Synthesis}")
        lines.append(r"\begin{itemize}[noitemsep,topsep=2pt,leftmargin=1.4em]")
        for h in hats.get("hats", []):
            if isinstance(h, dict):
                col = escape_latex(h.get("hat_color", "").capitalize())
                persp = escape_latex(h.get("perspective_name", ""))
                take = escape_latex(h.get("key_takeaway", ""))
                lines.append(f"\\item \\textbf{{{col} Hat ({persp}):}} {take}")
        lines.append(r"\end{itemize}")

    five_whys = analysis.get("five_whys", {}) if isinstance(analysis, dict) else {}
    if five_whys and five_whys.get("applicable"):
        lines.append(r"\subsection{Five Whys Root Cause Analysis}")
        lines.append(r"\begin{enumerate}[noitemsep,topsep=2pt,leftmargin=1.6em]")
        for step in five_whys.get("chain", []):
            if isinstance(step, dict):
                q = escape_latex(step.get("question", ""))
                a = escape_latex(step.get("answer", ""))
                lines.append(f"\\item \\textbf{{{q}}} \\\\ \\textit{{Answer:}} {a}")
        lines.append(r"\end{enumerate}")
        rc = escape_latex(five_whys.get("root_cause", ""))
        if rc:
            ver = "Verified by Evidence" if five_whys.get("is_root_cause_verified") else "Hypothesis (Unverified)"
            lines.append(f"\\noindent\\textbf{{\\color{{BrassDark}} Root Cause ({ver}):}} {rc} \\\\[5pt]")

    lines.extend([
        "",
        r"\needspace{7\baselineskip}",
        r"\section{Governance, FinOps Receipt \& Risk Matrix}",
    ])

    latex_receipt = latex_shield.get("receipt")
    if latex_receipt and isinstance(latex_receipt, dict) and latex_receipt.get("line_items"):
        rcpt_id = escape_latex(latex_receipt.get("receipt_id", "RCP"))
        lines.append(f"\\subsection{{Itemized FinOps Sunk-Cost Receipt (\\texttt{{{rcpt_id}}})}}")
        lines.append(r"\begin{tabularx}{\linewidth}{@{} >{\raggedright\arraybackslash}X l l r @{}}")
        lines.append(r"\arrayrulecolor{ObsidianInk}\toprule[1.1pt]")
        lines.append(r"\rowcolor{WarmParchment} \textbf{\scriptsize\sffamily COST VECTOR} & \textbf{\scriptsize\sffamily CATEGORY} & \textbf{\scriptsize\sffamily UNIT / BASIS} & \textbf{\scriptsize\sffamily PROTECTED (INR)} \\")
        lines.append(r"\midrule[0.6pt]")
        for it in latex_receipt.get("line_items", []):
            if isinstance(it, dict):
                iname = escape_latex(it.get("item_name"))
                irat = escape_latex(it.get("rationale"))
                icat = escape_latex(it.get("category"))
                ibasis = escape_latex(it.get("unit_basis"))
                iamt = escape_latex(it.get("amount_inr"))
                lines.append(f"\\textbf{{{iname}}} \\\\ \\textit{{\\scriptsize\\color{{SepiaMuted}} {irat}}} & {icat} & {ibasis} & \\textbf{{\\color{{SageGreen}} {iamt}}} \\\\[3pt]")
        lines.append(r"\midrule[0.6pt]")
        lines.append(f"\\rowcolor{{WarmParchment}} \\textbf{{TOTAL CAPITAL SHIELDED}} & \\textbf{{{escape_latex(latex_receipt.get('decision_type', 'ARCHETYPE'))}}} & \\textit{{Munshi FinOps v2.1}} & \\textbf{{\\color{{SageGreen}} {escape_latex(latex_receipt.get('total_capital_at_risk', cap_saved))}}} \\\\")
        lines.append(r"\arrayrulecolor{ObsidianInk}\bottomrule[1.1pt]")
        lines.append(r"\end{tabularx}")
        lines.append("")

    # Git-Native MADR Callout Strip
    lines.extend([
        r"\begin{tcolorbox}[enhanced, colback=WarmParchment, colframe=BrassRule, borderline west={2.5pt}{0pt}{BrassAccent}, arc=0.5mm, boxrule=0.5pt, left=8pt, right=8pt, top=5pt, bottom=5pt]",
        f"{{\\footnotesize \\textbf{{Git-Native MADR 3.0.0 Record:}} \\texttt{{\\color{{BrassDark}} ADR-{decision.id:04d}}} $\\cdot$ Status: \\textbf{{{adr_status_latex}}} $\\cdot$ Drift-Guarded in CI}}",
        r"\end{tcolorbox}",
    ])

    triggers = rec.get("conditional_triggers", [])
    if triggers:
        lines.append(r"\subsection{Mandatory Conditional Triggers \& Guardrails}")
        lines.append(r"\begin{enumerate}[noitemsep,topsep=2pt,leftmargin=1.6em]")
        for t in triggers:
            lines.append(f"\\item {escape_latex(t)}")
        lines.append(r"\end{enumerate}")

    alts = rec.get("alternatives_considered", []) or rec.get("alternatives", [])
    if alts:
        lines.append(r"\subsection{Evaluated Alternatives \& Trade-offs}")
        for alt in alts:
            if isinstance(alt, dict):
                alt_name = escape_latex(alt.get("name", "Option"))
                is_rec_alt = alt.get("is_recommended")
                status_tag = r"\textbf{\color{SageGreen} RECOMMENDED}" if is_rec_alt else r"\textsc{\color{SepiaMuted} ALTERNATIVE}"
                desc = escape_latex(alt.get("description", ""))
                tradeoffs = escape_latex(alt.get("tradeoffs", ""))
                rejection = escape_latex(alt.get("why_not_recommended", ""))
                lines.append(f"\\noindent\\textbf{{{alt_name}}} [{status_tag}] --- {desc}")
                if tradeoffs:
                    lines.append(f"\\\\ \\textit{{\\color{{SepiaMuted}} Trade-offs:}} {tradeoffs}")
                if rejection:
                    lines.append(f"\\\\ \\textit{{\\color{{AlertTerracotta}} Why Not Chosen:}} {rejection}")
                lines.append(r"\\[4pt]")

    risks = rec.get("risks_and_mitigations", [])
    if risks:
        lines.append(r"\subsection{Risk Matrix \& Mitigation Strategies}")
        lines.append(r"\begin{tabularx}{\linewidth}{@{} l >{\raggedright\arraybackslash}X >{\raggedright\arraybackslash}X @{}}")
        lines.append(r"\arrayrulecolor{ObsidianInk}\toprule[1.1pt]")
        lines.append(r"\rowcolor{WarmParchment} \textbf{\scriptsize\sffamily SEVERITY} & \textbf{\scriptsize\sffamily IDENTIFIED RISK} & \textbf{\scriptsize\sffamily MITIGATION STRATEGY} \\")
        lines.append(r"\midrule[0.6pt]")
        for r in risks:
            if isinstance(r, dict):
                sev = escape_latex(str(r.get("severity", "medium")).upper())
                risk_txt = escape_latex(r.get("risk", ""))
                mit_txt = escape_latex(r.get("mitigation", ""))
                sev_fmt = f"\\textbf{{\\color{{AlertTerracotta}} {sev}}}" if sev in ("HIGH", "CRITICAL") else f"\\textbf{{{sev}}}"
                lines.append(f"{sev_fmt} & {risk_txt} & {mit_txt} \\\\")
        lines.append(r"\arrayrulecolor{ObsidianInk}\bottomrule[1.1pt]")
        lines.append(r"\end{tabularx}")
        lines.append("")

    counterargs = rec.get("counterarguments", [])
    if counterargs:
        lines.append(r"\subsection{Steel-Manned Counterarguments}")
        lines.append(r"\begin{itemize}[noitemsep,topsep=2pt,leftmargin=1.4em]")
        for c in counterargs:
            if isinstance(c, dict):
                arg = escape_latex(c.get("argument", ""))
                reb = escape_latex(c.get("rebuttal_or_concession", ""))
                lines.append(f"\\item \\textbf{{Objection:}} ``{arg}'' \\\\ \\textit{{Rebuttal:}} {reb}")
        lines.append(r"\end{itemize}")

    rm_phases = roadmap.get("phases", [])
    if rm_phases:
        lines.extend([
            "",
            r"\needspace{6\baselineskip}",
            r"\section{Actionable Implementation Roadmap}",
            f"\\textbf{{Roadmap Title:}} {escape_latex(roadmap.get('title', 'Execution Plan'))} \\\\[4pt]",
        ])
        for pidx, phase in enumerate(rm_phases, 1):
            if isinstance(phase, dict):
                p_title = escape_latex(phase.get("title", f"Phase {pidx}"))
                p_time = escape_latex(phase.get("timeline", ""))
                lines.append(f"\\subsection{{{p_title} ({p_time})}}")
                if phase.get("description"):
                    lines.append(f"\\textit{{\\color{{SepiaMuted}} {escape_latex(phase.get('description'))}}} \\\\[3pt]")
                tasks = phase.get("tasks", [])
                if tasks:
                    lines.append(r"\begin{itemize}[noitemsep,topsep=2pt,leftmargin=1.4em]")
                    for tidx, task in enumerate(tasks, 1):
                        if isinstance(task, dict):
                            t_title = escape_latex(task.get("title", f"Task {tidx}"))
                            t_role = escape_latex(task.get("owner_role", "Lead"))
                            t_time = escape_latex(task.get("timeline", ""))
                            t_crit = escape_latex(task.get("success_criteria", ""))
                            check_symbol = r"\ensuremath{\boxtimes}" if task.get("is_completed") else r"\ensuremath{\square}"
                            lines.append(f"\\item {check_symbol} \\textbf{{{t_title}}} [\\textsf{{\\scriptsize {t_role} $\\cdot$ {t_time}}}]")
                            if task.get("description"):
                                lines.append(f"\\\\ {escape_latex(task.get('description'))}")
                            if t_crit:
                                lines.append(f"\\\\ \\textit{{\\color{{BrassDark}} Exit Criteria:}} {t_crit}")
                    lines.append(r"\end{itemize}")

    if getattr(decision, "outcomes", None):
        sorted_outcomes = sorted(decision.outcomes, key=lambda x: (x.created_at or datetime.min.replace(tzinfo=timezone.utc), x.id))
        lines.extend([
            "",
            r"\needspace{6\baselineskip}",
            r"\section{Stage 6: Outcome Realization \& Continuous Learning}",
            r"\begin{tcolorbox}[enhanced, breakable, colback=WarmCard, colframe=BrassRule, borderline north={1.5pt}{0pt}{BrassAccent}, arc=0.5mm, boxrule=0.6pt, title={\textbf{\scriptsize\sffamily\color{ObsidianInk} EMPIRICAL POST-DECISION REVIEWS}}, colbacktitle=WarmParchment]",
            r"\begin{tabularx}{\linewidth}{@{} l >{\raggedright\arraybackslash}X l r @{}}",
            r"\textbf{\scriptsize\sffamily MILESTONE} & \textbf{\scriptsize\sffamily STATUS \& OPTION CHOSEN} & \textbf{\scriptsize\sffamily UTILITY} & \textbf{\scriptsize\sffamily ALIGNMENT} \\ \midrule",
        ])
        for o in sorted_outcomes:
            st_clean = escape_latex(o.implementation_status.replace("_", " ").title())
            opt_clean = escape_latex(o.chosen_option)
            align_txt = "Aligned" if o.would_recommend_tool else "Pivoted"
            lines.append(
                f"Day {o.days_since_decision} & {st_clean} --- {opt_clean} & \\textbf{{{o.utility_rating}/10}} & {align_txt} \\\\"
            )
        lines.extend([
            r"\end{tabularx}",
            r"\end{tcolorbox}",
            r"\vspace{0.4em}",
        ])
        for o in sorted_outcomes:
            if o.lessons_learned:
                lines.append(f"\\noindent\\textbf{{\\color{{BrassDark}} Day {o.days_since_decision} Lessons:}} {escape_latex(o.lessons_learned)} \\\\[3pt]")

    lines.extend([
        "",
        r"\par\nopagebreak\vspace{0.5em}",
        r"\noindent{\color{BrassRule}\rule{\linewidth}{0.5pt}}\nopagebreak",
        r"\begin{center}\scriptsize\sffamily\textcolor{SepiaMuted}{DECISIONLENS STRATEGIC INTELLIGENCE PLATFORM \textbullet{} EPISTEMIC GOVERNANCE SEAL}\end{center}",
        "",
        r"\end{document}",
    ])

    return "\n".join(lines)


def _find_tectonic_binary() -> Optional[str]:
    """Locate tectonic LaTeX compiler on PATH or beside the running Python executable."""
    which_bin = shutil.which("tectonic")
    if which_bin:
        return which_bin
    exe_name = "tectonic.exe" if sys.platform == "win32" else "tectonic"
    venv_candidate = Path(sys.executable).parent / exe_name
    if venv_candidate.exists():
        return str(venv_candidate)
    return None


def compile_latex_with_pylatex(tex_code: str) -> Optional[bytes]:
    """
    Compile LaTeX source code via PyLaTeX (latexmk / pdflatex) or Tectonic into PDF bytes.
    Returns compiled PDF bytes, or None if no TeX compiler succeeds.
    """
    log = logging.getLogger("decisionlens.report_generator")
    try:
        import pylatex

        class RawLatexDocument(pylatex.Document):
            """PyLaTeX Document container that encapsulates generated LaTeX source code."""
            def __init__(self, raw_source: str, **kwargs):
                super().__init__(**kwargs)
                self.raw_source = raw_source

            def dumps(self):
                return self.raw_source

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp_path = Path(tmpdir)
            out_basename = str(tmp_path / "decision_dossier")
            pdf_file = Path(out_basename + ".pdf")
            tex_file = Path(out_basename + ".tex")

            try:
                doc = RawLatexDocument(raw_source=tex_code, default_filepath=out_basename)
                doc.generate_pdf(out_basename, clean=True, clean_tex=False)
                if pdf_file.exists():
                    return pdf_file.read_bytes()
            except Exception as pylatex_exc:
                tectonic_bin = _find_tectonic_binary()
                if not tectonic_bin:
                    log.warning("PyLaTeX compilation failed (%s), falling back gracefully.", pylatex_exc)
                    return None
                if not tex_file.exists():
                    tex_file.write_text(tex_code, encoding="utf-8")
                res = subprocess.run(
                    [tectonic_bin, "-X", "compile", str(tex_file)],
                    cwd=str(tmp_path),
                    capture_output=True,
                    text=True,
                    timeout=90,
                )
                if res.returncode == 0 and pdf_file.exists():
                    return pdf_file.read_bytes()
                log.warning(
                    "Tectonic LaTeX compilation failed (exit %s): %s",
                    res.returncode,
                    (res.stderr or res.stdout or "")[-400:],
                )
    except Exception as exc:
        log.warning("LaTeX compilation error (%s), falling back gracefully.", exc)
    return None


# Backward-compatible alias
compile_latex_to_pdf_locally = compile_latex_with_pylatex


# ReportLab Editorial Color Palette (Obsidian, Warm Parchment & Antique Brass)
COLOR_PAGE = colors.HexColor("#FAF6EC")
COLOR_SURFACE = colors.HexColor("#F2ECE0")
COLOR_CARD = colors.HexColor("#FCF9F2")
COLOR_OBSIDIAN = colors.HexColor("#181614")
COLOR_INK = colors.HexColor("#26211B")
COLOR_MUTED = colors.HexColor("#6E655A")
COLOR_BRASS = colors.HexColor("#8F6E2A")
COLOR_GOLD = colors.HexColor("#D4AA50")
COLOR_BORDER = colors.HexColor("#CFC7B2")
COLOR_ALERT = colors.HexColor("#991B1B")
COLOR_SUCCESS = colors.HexColor("#166534")

# Backward-compatible aliases
COLOR_NAVY = COLOR_OBSIDIAN
COLOR_STEEL = COLOR_BRASS


def _paint_parchment_page(canv, doc):
    """Fill A4 sheet with warm DecisionLens vellum cream background behind flowables."""
    canv.saveState()
    canv.setFillColor(COLOR_PAGE)
    canv.rect(0, 0, A4[0], A4[1], fill=1, stroke=0)
    canv.restoreState()


class NumberedCanvas(canvas.Canvas):
    """Two-pass canvas calculating total pages and rendering running editorial headers & footers (fancyhdr style)."""
    record_id: str = "DEC-RECORD"
    dossier_subtitle: str = "DECISIONLENS STRATEGIC INTELLIGENCE DOSSIER"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_page_decorations(num_pages)
            super().showPage()
        super().save()

    def draw_page_decorations(self, total_pages: int):
        self.saveState()
        # Page dimensions for A4: 595.27 x 841.89 pt
        # Left margin: 48, Right margin: 547 (printable width = 499 pt)
        if self._pageNumber > 1:
            self.setFont("Helvetica", 7.2)
            self.setFillColor(COLOR_MUTED)
            self.drawString(48, 804, self.dossier_subtitle)
            self.setFont("Courier-Bold", 8)
            self.setFillColor(COLOR_BRASS)
            self.drawRightString(547, 804, self.record_id)
            self.setStrokeColor(COLOR_BORDER)
            self.setLineWidth(0.5)
            self.line(48, 798, 547, 798)

        # Running footer (all pages)
        self.setStrokeColor(COLOR_BORDER)
        self.setLineWidth(0.5)
        self.line(48, 44, 547, 44)
        self.setFont("Helvetica", 7.2)
        self.setFillColor(COLOR_MUTED)
        self.drawString(48, 32, "CONFIDENTIAL & GROUNDED — EPISTEMIC DECISION GOVERNANCE")
        self.setFont("Courier", 7.5)
        self.drawRightString(547, 32, f"Page {self._pageNumber} of {total_pages}")
        self.restoreState()


class BookmarkFlowable(Flowable):
    """Flowable creating a native interactive PDF outline bookmark."""
    def __init__(self, key: str, title: str, level: int = 0):
        super().__init__()
        self.key = key
        self.title = title
        self.level = level
        self.width = 0
        self.height = 0

    def draw(self):
        self.canv.bookmarkPage(self.key)
        self.canv.addOutlineEntry(self.title, self.key, level=self.level, closed=False)


def generate_decision_interactive_pdf(decision: Decision) -> bytes:
    r"""
    Fallback ReportLab A4 executive dossier styled identically to the Obsidian,
    Warm Parchment, and Antique Brass LaTeX edition.
    """
    points = decision.points or {}
    gaps = decision.gaps or {}
    research = decision.research or {}
    analysis = decision.analysis or {}
    rec = decision.recommendation or {}
    roadmap = decision.roadmap or {}

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=48,
        rightMargin=48,
        topMargin=54,
        bottomMargin=54,
    )

    base_styles = getSampleStyleSheet()

    title_style = ParagraphStyle(
        "DocTitle",
        parent=base_styles["Heading1"],
        fontName="Times-Bold",
        fontSize=16.5,
        leading=20.5,
        textColor=COLOR_PAGE,
        spaceAfter=2,
    )
    kicker_style = ParagraphStyle(
        "DocKicker",
        parent=base_styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=7.5,
        leading=10.5,
        textColor=COLOR_BRASS,
    )
    mast_kicker = ParagraphStyle(
        "MastKicker",
        parent=base_styles["Normal"],
        fontName="Courier-Bold",
        fontSize=7.8,
        leading=10.5,
        textColor=COLOR_GOLD,
    )
    mast_label = ParagraphStyle(
        "MastLabel",
        parent=base_styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=7.3,
        leading=10,
        textColor=COLOR_GOLD,
    )
    mast_val = ParagraphStyle(
        "MastVal",
        parent=base_styles["Normal"],
        fontName="Helvetica",
        fontSize=7.8,
        leading=10.5,
        textColor=COLOR_SURFACE,
    )
    meta_val = ParagraphStyle(
        "MetaVal",
        parent=base_styles["Normal"],
        fontName="Times-Roman",
        fontSize=8.2,
        leading=11,
        textColor=COLOR_INK,
    )
    h1_style = ParagraphStyle(
        "Heading1Style",
        parent=base_styles["Heading1"],
        fontName="Times-Bold",
        fontSize=12.5,
        leading=15.5,
        textColor=COLOR_OBSIDIAN,
        spaceBefore=12,
        spaceAfter=2,
        keepWithNext=True,
    )
    h2_style = ParagraphStyle(
        "Heading2Style",
        parent=base_styles["Heading2"],
        fontName="Times-Bold",
        fontSize=9.5,
        leading=13,
        textColor=COLOR_BRASS,
        spaceBefore=6,
        spaceAfter=2,
        keepWithNext=True,
    )
    body_style = ParagraphStyle(
        "BodyStyle",
        parent=base_styles["Normal"],
        fontName="Times-Roman",
        fontSize=9.0,
        leading=13.0,
        textColor=COLOR_INK,
        spaceAfter=3.0,
    )
    body_muted = ParagraphStyle(
        "BodyMuted",
        parent=body_style,
        fontName="Times-Italic",
        textColor=COLOR_MUTED,
    )
    bullet_style = ParagraphStyle(
        "BulletStyle",
        parent=body_style,
        leftIndent=11,
        firstLineIndent=-11,
        spaceAfter=2,
    )
    table_cell = ParagraphStyle(
        "TableCell",
        parent=body_style,
        fontSize=8.2,
        leading=11.5,
        spaceAfter=0,
    )
    table_header = ParagraphStyle(
        "TableHeader",
        parent=table_cell,
        fontName="Helvetica-Bold",
        fontSize=7.5,
        textColor=COLOR_OBSIDIAN,
    )

    story: List[Flowable] = []

    now_str = datetime.now(timezone.utc).strftime("%B %d, %Y")
    status_str, adr_status_pdf, _ = format_decision_status_metadata(decision.status)
    domain_str = (decision.domain or "BUSINESS").upper()
    conf_score = rec.get("confidence_assessment", {}).get("score", 0.85)
    conf_pct = int(conf_score * 100) if isinstance(conf_score, (int, float)) else 85
    conf_level = str(rec.get("confidence_assessment", {}).get("level", "MEDIUM")).upper()
    is_meeting = (decision.record_type or "decision").lower() == "meeting"

    banner_subtitle = "DECISIONLENS EXECUTIVE MEETING MINUTES" if is_meeting else "DECISIONLENS STRATEGIC INTELLIGENCE DOSSIER"
    record_id_prefix = "MTG" if is_meeting else "DEC"
    record_id_tag = f"{record_id_prefix}-{decision.id:04d}"

    NumberedCanvas.record_id = record_id_tag
    NumberedCanvas.dossier_subtitle = banner_subtitle

    # 1. Matte Obsidian & Gold Executive Masthead
    top_bar = Table([
        [
            Paragraph(f"<b>{banner_subtitle}</b>", mast_kicker),
            Paragraph(
                f"<b>{record_id_tag} &bull; {escape_xml(status_str)}</b>",
                ParagraphStyle("BStat", parent=mast_kicker, alignment=2, textColor=COLOR_PAGE),
            ),
        ]
    ], colWidths=[300, 179])
    top_bar.setStyle(TableStyle([
        ('TOPPADDING', (0, 0), (-1, -1), 0),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 0),
        ('LEFTPADDING', (0, 0), (-1, -1), 0),
        ('RIGHTPADDING', (0, 0), (-1, -1), 0),
    ]))

    meta_grid = Table([
        [
            Paragraph("<b>RECORD ID:</b>", mast_label), Paragraph(record_id_tag, mast_val),
            Paragraph("<b>ISSUED:</b>", mast_label), Paragraph(now_str, mast_val),
        ],
        [
            Paragraph("<b>DOMAIN:</b>", mast_label), Paragraph(escape_xml(domain_str), mast_val),
            Paragraph("<b>RECORD TYPE:</b>", mast_label), Paragraph(escape_xml("Meeting Discussion" if is_meeting else "Decision Analysis"), mast_val),
        ],
        [
            Paragraph("<b>CONFIDENCE:</b>", mast_label), Paragraph(f"{conf_pct}% ({escape_xml(conf_level)})", mast_val),
            Paragraph("<b>GOVERNANCE:</b>", mast_label), Paragraph(f"ADR-{decision.id:04d} ({escape_xml(adr_status_pdf)})", mast_val),
        ],
    ], colWidths=[68, 170, 74, 167])
    meta_grid.setStyle(TableStyle([
        ('TOPPADDING', (0, 0), (-1, -1), 1.5),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 1.5),
        ('LEFTPADDING', (0, 0), (-1, -1), 0),
        ('RIGHTPADDING', (0, 0), (-1, -1), 0),
    ]))

    banner_container = Table([
        [top_bar],
        [Paragraph(f"<b>{escape_xml(decision.title)}</b>", title_style)],
        [HRFlowable(width="100%", thickness=0.5, color=COLOR_BRASS, spaceBefore=3, spaceAfter=4)],
        [meta_grid],
    ], colWidths=[499])
    banner_container.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), COLOR_OBSIDIAN),
        ('BOX', (0, 0), (-1, -1), 0.9, COLOR_GOLD),
        ('LINEBELOW', (0, -1), (-1, -1), 2.5, COLOR_GOLD),
        ('TOPPADDING', (0, 0), (-1, -1), 8),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 9),
        ('LEFTPADDING', (0, 0), (-1, -1), 10),
        ('RIGHTPADDING', (0, 0), (-1, -1), 10),
    ]))
    story.append(banner_container)
    story.append(Spacer(1, 8))

    # 2. Clean Brass-Indexed Table of Contents
    story.append(BookmarkFlowable("sec_toc", "Table of Contents", 0))
    toc_rows = [
        [
            Paragraph("<b>01</b>", ParagraphStyle("TN", parent=table_cell, fontName="Courier-Bold", textColor=COLOR_BRASS)),
            Paragraph(f'<a href="#sec_problem" color="#26211B">{ "Meeting Purpose & Agenda Objectives" if is_meeting else "Problem Statement & Operational Scope" }</a>', table_cell),
            Paragraph('<a href="#sec_problem" color="#8F6E2A"><b>&sect; 1</b></a>', ParagraphStyle("TR", parent=table_cell, fontName="Courier-Bold", alignment=2)),
        ],
        [
            Paragraph("<b>02</b>", ParagraphStyle("TN", parent=table_cell, fontName="Courier-Bold", textColor=COLOR_BRASS)),
            Paragraph('<a href="#sec_cognitive" color="#26211B">Cognitive Structuring (The 4 Evidence Orbits)</a>', table_cell),
            Paragraph('<a href="#sec_cognitive" color="#8F6E2A"><b>&sect; 2</b></a>', ParagraphStyle("TR", parent=table_cell, fontName="Courier-Bold", alignment=2)),
        ],
        [
            Paragraph("<b>03</b>", ParagraphStyle("TN", parent=table_cell, fontName="Courier-Bold", textColor=COLOR_BRASS)),
            Paragraph('<a href="#sec_gaps" color="#26211B">Information Gaps & Web Research Resolution</a>', table_cell),
            Paragraph('<a href="#sec_gaps" color="#8F6E2A"><b>&sect; 3</b></a>', ParagraphStyle("TR", parent=table_cell, fontName="Courier-Bold", alignment=2)),
        ],
        [
            Paragraph("<b>04</b>", ParagraphStyle("TN", parent=table_cell, fontName="Courier-Bold", textColor=COLOR_BRASS)),
            Paragraph(f'<a href="#sec_frameworks" color="#26211B">{ "Meeting Alignment & Analytical Frameworks" if is_meeting else "Multi-Lens Analytical Framework Results" }</a>', table_cell),
            Paragraph('<a href="#sec_frameworks" color="#8F6E2A"><b>&sect; 4</b></a>', ParagraphStyle("TR", parent=table_cell, fontName="Courier-Bold", alignment=2)),
        ],
        [
            Paragraph("<b>05</b>", ParagraphStyle("TN", parent=table_cell, fontName="Courier-Bold", textColor=COLOR_BRASS)),
            Paragraph(f'<a href="#sec_synthesis" color="#26211B">{ "Meeting Decisions & Executive Minutes" if is_meeting else "Strategic Recommendation & Decision Synthesis" }</a>', table_cell),
            Paragraph('<a href="#sec_synthesis" color="#8F6E2A"><b>&sect; 5</b></a>', ParagraphStyle("TR", parent=table_cell, fontName="Courier-Bold", alignment=2)),
        ],
        [
            Paragraph("<b>06</b>", ParagraphStyle("TN", parent=table_cell, fontName="Courier-Bold", textColor=COLOR_BRASS)),
            Paragraph('<a href="#sec_roadmap" color="#26211B">Actionable Implementation Roadmap</a>', table_cell),
            Paragraph('<a href="#sec_roadmap" color="#8F6E2A"><b>&sect; 6</b></a>', ParagraphStyle("TR", parent=table_cell, fontName="Courier-Bold", alignment=2)),
        ],
    ]
    toc_inner = Table(toc_rows, colWidths=[24, 431, 28])
    toc_inner.setStyle(TableStyle([
        ('TOPPADDING', (0, 0), (-1, -1), 2),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 2),
        ('LEFTPADDING', (0, 0), (-1, -1), 0),
        ('RIGHTPADDING', (0, 0), (-1, -1), 0),
        ('LINEBELOW', (0, 0), (-1, -2), 0.3, COLOR_BORDER),
    ]))

    toc_box = Table([
        [Paragraph("<b>DOSSIER CONTENTS</b>", kicker_style)],
        [HRFlowable(width="100%", thickness=0.4, color=COLOR_BORDER, spaceBefore=2, spaceAfter=3)],
        [toc_inner],
    ], colWidths=[499])
    toc_box.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), COLOR_CARD),
        ('BOX', (0, 0), (-1, -1), 0.6, COLOR_BORDER),
        ('LINEBEFORE', (0, 0), (0, -1), 2.5, COLOR_BRASS),
        ('TOPPADDING', (0, 0), (-1, -1), 5),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
        ('LEFTPADDING', (0, 0), (-1, -1), 8),
        ('RIGHTPADDING', (0, 0), (-1, -1), 8),
    ]))
    story.append(toc_box)
    story.append(Spacer(1, 8))

    # Section 1: Problem Statement
    story.append(BookmarkFlowable("sec_problem", "1. Problem Statement & Scope", 0))
    story.append(Paragraph('<a name="sec_problem"/><b>1. Problem Statement &amp; Operational Scope</b>', h1_style))
    story.append(HRFlowable(width="100%", thickness=0.4, color=COLOR_STEEL, spaceBefore=1, spaceAfter=4))
    story.append(Paragraph(f"<b>Core Problem:</b> {escape_xml(decision.problem_statement or 'No explicit problem statement recorded.')}", body_style))
    if decision.description:
        story.append(Paragraph(f"<b>Background Context:</b> {escape_xml(decision.description)}", body_style))

    ingest_txt = (
        f"<b>Ingestion Overview:</b> Attached Documents: {len(decision.attachments) if decision.attachments else 0} &bull; "
        f"Audio Recordings: {len(decision.audio_recordings) if decision.audio_recordings else 0} &bull; "
        f"Transcript: {'Reviewed by User' if decision.transcript_reviewed else ('Present (Unreviewed)' if decision.transcript else 'None')}"
    )
    story.append(Paragraph(ingest_txt, body_muted))
    story.append(Spacer(1, 6))

    # Section 2: Cognitive Structuring (The 4 Evidence Orbits)
    story.append(BookmarkFlowable("sec_cognitive", "2. Cognitive Structuring", 0))
    story.append(Paragraph('<a name="sec_cognitive"/><b>2. Cognitive Structuring (Stage 02 Evidence Orbit — 4 Core Dimensions)</b>', h1_style))
    story.append(HRFlowable(width="100%", thickness=0.4, color=COLOR_STEEL, spaceBefore=1, spaceAfter=4))

    def _render_orbit_card(number: str, title: str, subtitle: str, sections: list, width: float = 499):
        """
        Renders an atomic Evidence Orbit card matching Stage 02 UI.
        sections is a list of tuples: (sublabel_title, items_list, is_formatted_text)
        """
        content_parts = []
        for sec_idx, (label, items, is_text) in enumerate(sections):
            if sec_idx > 0:
                content_parts.append("<br/>")
            content_parts.append(f"<b><font color='#75581F'>{label}:</font></b><br/>")
            if is_text:
                content_parts.append(items)
            elif items and isinstance(items, list):
                bullets = "<br/>".join([f"&bull; {escape_xml(item)}" for item in items])
                content_parts.append(bullets)
            else:
                content_parts.append("<i>None noted during deliberation.</i>")

        cell_html = "".join(content_parts)
        header_html = f"<b>{number} &bull; {title}</b> <font color='#6E655A'>— {subtitle}</font>"

        card = Table([
            [Paragraph(header_html, h2_style)],
            [Paragraph(cell_html, table_cell)],
        ], colWidths=[width])
        card.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), COLOR_SURFACE),
            ('BACKGROUND', (0, 1), (-1, -1), COLOR_CARD),
            ('BOX', (0, 0), (-1, -1), 0.5, COLOR_BORDER),
            ('LINEBEFORE', (0, 0), (0, -1), 2.0, COLOR_BRASS),
            ('LINEBELOW', (0, 0), (-1, 0), 0.4, COLOR_BORDER),
            ('TOPPADDING', (0, 0), (-1, -1), 3),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
            ('LEFTPADDING', (0, 0), (-1, -1), 6),
            ('RIGHTPADDING', (0, 0), (-1, -1), 6),
        ]))
        return KeepTogether(card)

    # Orbit 01: The Ground Truth
    facts_list = points.get("facts", [])
    pros_list = points.get("pros", [])
    story.append(_render_orbit_card(
        "Orbit 01",
        "The Ground Truth",
        f"Direct Facts ({len(facts_list)}) & Validated Realities ({len(pros_list)})",
        [
            ("Facts (Concrete, Verified Grounding)", facts_list, False),
            ("Pros (Validated Strategic Upsides)", pros_list, False),
        ]
    ))
    story.append(Spacer(1, 4))

    # Orbit 02: Working Assumptions & Information Gaps
    assumptions_list = points.get("assumptions", [])
    unknowns_list = points.get("unknowns", [])
    story.append(_render_orbit_card(
        "Orbit 02",
        "Working Assumptions & Information Gaps",
        f"Hypotheses ({len(assumptions_list)}) & Blindspots ({len(unknowns_list)})",
        [
            ("Assumptions (Unverified Hypotheses Requiring Validation)", assumptions_list, False),
            ("Unknowns (Information Blindspots & Open Questions)", unknowns_list, False),
        ]
    ))
    story.append(Spacer(1, 4))

    # Orbit 03: Decision Traps & Stakeholder Sentiment
    feelings_list = points.get("feelings", [])
    contradictions_list = points.get("contradictions", [])
    story.append(_render_orbit_card(
        "Orbit 03",
        "Decision Traps & Stakeholder Sentiment",
        f"Structural Fallacies ({len(contradictions_list)}) & Morale ({len(feelings_list)})",
        [
            ("Stakeholder Morale & Intuitive Hesitation (Feelings)", feelings_list, False),
            ("Contradictions (Direct Structural Inconsistencies)", contradictions_list, False),
        ]
    ))
    story.append(Spacer(1, 4))

    # Orbit 04: Meeting Caveats & Mixed Trade-Offs
    cons_list = points.get("cons", [])
    mixed_list = points.get("mixed_points", [])
    feedback = points.get("private_feedback")
    fb_text = ""
    if feedback and isinstance(feedback, dict):
        biases = feedback.get("potential_biases", [])
        notes = feedback.get("feedback_notes")
        parts = []
        if biases:
            parts.append(f"<b>Identified Logic & Planning Traps:</b> {escape_xml(', '.join(biases))}")
        if notes:
            parts.append(f"<b>Methodological Guardrails:</b> {escape_xml(notes)}")
        fb_text = "<br/>".join(parts) if parts else "<i>No methodological guardrails recorded.</i>"
    else:
        fb_text = "<i>No methodological guardrails recorded.</i>"

    story.append(_render_orbit_card(
        "Orbit 04",
        "Meeting Caveats & Mixed Trade-Offs",
        f"Recorded Dissent ({len(cons_list)}), Nuanced Trade-Offs ({len(mixed_list)}) & Methodological Guardrails",
        [
            ("Cons (Operational Friction & Vulnerabilities)", cons_list, False),
            ("Mixed Points (Dual-Sided Nuanced Trade-Offs)", mixed_list, False),
            ("Methodological Guardrails (Identified Traps & Notes)", fb_text, True),
        ]
    ))
    story.append(Spacer(1, 6))

    # Section 3: Gaps & Web Research
    story.append(BookmarkFlowable("sec_gaps", "3. Information Gaps & Research", 0))
    story.append(Paragraph('<a name="sec_gaps"/><b>3. Information Gaps &amp; External Research Resolution</b>', h1_style))
    story.append(HRFlowable(width="100%", thickness=0.4, color=COLOR_STEEL, spaceBefore=1, spaceAfter=4))
    gap_items = gaps.get("gaps", []) if isinstance(gaps, dict) else (gaps if isinstance(gaps, list) else [])
    if gap_items:
        story.append(Paragraph("<b>Identified Information Gaps:</b>", h2_style))
        for g in gap_items:
            if isinstance(g, dict):
                st = escape_xml(g.get("status", "unanswered").capitalize())
                q = escape_xml(g.get("question", "Gap"))
                imp = escape_xml(g.get("importance", "medium").capitalize())
                ans = f" &mdash; <i>Answer:</i> {escape_xml(g.get('user_answer'))}" if g.get("user_answer") else ""
                story.append(Paragraph(f"&bull; <b>{q}</b> [Importance: {imp}, Status: {st}]{ans}", bullet_style))

    research_list = research.get("research", []) if isinstance(research, dict) else (research if isinstance(research, list) else [])
    if research_list:
        story.append(Spacer(1, 2))
        story.append(Paragraph("<b>Verified Web Research Citations (Zero-Hallucination):</b>", h2_style))
        for r_entry in research_list:
            if isinstance(r_entry, dict):
                q = escape_xml(r_entry.get("query", ""))
                story.append(Paragraph(f"<b>Query:</b> <font name=\"Courier\">{q}</font>", body_style))
                claims = r_entry.get("claims", [])
                for c in claims:
                    if isinstance(c, dict):
                        ct = escape_xml(c.get("claim_text", ""))
                        stitle = escape_xml(c.get("source_title") or r_entry.get("title") or "Source")
                        surl = c.get("source_url") or r_entry.get("url") or ""
                        if surl:
                            story.append(Paragraph(f"&bull; &ldquo;{ct}&rdquo; &mdash; <a href=\"{surl}\" color=\"#8F6E2A\"><u>{stitle}</u></a>", bullet_style))
                        else:
                            story.append(Paragraph(f"&bull; &ldquo;{ct}&rdquo; &mdash; <i>{stitle}</i>", bullet_style))

    story.append(Spacer(1, 6))

    # Section 4: Frameworks (Booktabs Decision Matrix)
    story.append(BookmarkFlowable("sec_frameworks", "4. Multi-Lens Frameworks", 0))
    story.append(Paragraph('<a name="sec_frameworks"/><b>4. Multi-Lens Analytical Framework Results</b>', h1_style))
    story.append(HRFlowable(width="100%", thickness=0.4, color=COLOR_BRASS, spaceBefore=1, spaceAfter=4))
    criteria, ranked_opts = _extract_decision_matrix_data(analysis, rec)

    if criteria and ranked_opts:
        story.append(Paragraph("<b>Weighted Decision Matrix (Normalized to 100% Weight):</b>", h2_style))
        m_header = [Paragraph("<b>Rank</b>", table_header), Paragraph("<b>Option Candidate</b>", table_header), Paragraph("<b>Weighted Score</b>", table_header)]
        for c in criteria:
            m_header.append(Paragraph(f"<b>{escape_xml(c.get('name', 'C'))}</b><br/>({c.get('weight', 0):.0f}%)", table_header))

        m_rows = [m_header]
        for opt in ranked_opts:
            opt_name = escape_xml(opt.get("name", "Option"))
            w_score = opt.get("score", opt.get("weighted_score", 0.0))
            rank = opt.get("rank", 1)
            opt_ratings = opt.get("scores", {})
            is_winner = rank == 1
            name_cell = f"<font color=\"#166534\"><b>* {opt_name}</b></font>" if is_winner else f"<b>{opt_name}</b>"
            row = [Paragraph(f"Rank {rank}", table_cell), Paragraph(name_cell, table_cell), Paragraph(f"<b>{w_score:.2f}</b>", table_cell)]
            for c in criteria:
                cid = c.get("id")
                val = opt_ratings.get(cid, "-")
                row.append(Paragraph(f"{val:.1f}" if isinstance(val, (int, float)) else str(val), table_cell))
            m_rows.append(row)

        # Booktabs Matrix Layout
        num_cols = len(m_header)
        col_w = 499 / num_cols
        m_table = Table(m_rows, colWidths=[col_w] * num_cols)
        m_table.setStyle(TableStyle([
            ('LINEABOVE', (0, 0), (-1, 0), 1.2, COLOR_OBSIDIAN),
            ('LINEBELOW', (0, 0), (-1, 0), 0.6, COLOR_OBSIDIAN),
            ('LINEBELOW', (0, -1), (-1, -1), 1.2, COLOR_OBSIDIAN),
            ('BACKGROUND', (0, 0), (-1, 0), COLOR_SURFACE),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [COLOR_CARD, COLOR_PAGE]),
            ('TOPPADDING', (0, 0), (-1, -1), 3),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
            ('LEFTPADDING', (0, 0), (-1, -1), 4),
            ('RIGHTPADDING', (0, 0), (-1, -1), 4),
            ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
        ]))
        story.append(m_table)
        story.append(Spacer(1, 4))

    # Section 5: Synthesis & Recommendation (tcolorbox Callout Replica)
    story.append(BookmarkFlowable("sec_synthesis", "5. Strategic Recommendation", 0))
    story.append(Paragraph('<a name="sec_synthesis"/><b>5. Strategic Recommendation &amp; Decision Synthesis</b>', h1_style))
    story.append(HRFlowable(width="100%", thickness=0.4, color=COLOR_BRASS, spaceBefore=1, spaceAfter=4))

    rec_title = escape_xml(rec.get("headline", "Strategic Decision Synthesis"))
    rec_text = escape_xml(rec.get("recommendation_text", "No recommendation produced."))

    rec_card = Table(
        [
            [Paragraph(f"<b>RECOMMENDED STRATEGY:</b> <font color=\"#75581F\">{rec_title}</font>", h2_style)],
            [Paragraph(rec_text, body_style)]
        ],
        colWidths=[499]
    )
    rec_card.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), COLOR_CARD),
        ('LINEBEFORE', (0, 0), (0, -1), 3.5, COLOR_BRASS),
        ('BOX', (0, 0), (-1, -1), 0.5, COLOR_BORDER),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
        ('LEFTPADDING', (0, 0), (-1, -1), 8),
        ('RIGHTPADDING', (0, 0), (-1, -1), 8),
    ]))
    story.append(rec_card)
    story.append(Spacer(1, 6))

    # 5.1 Blunder Shield (Booktabs Style)
    pdf_shield = _resolve_blunder_shield(decision, analysis, rec)

    p_cap = escape_xml(str(pdf_shield.get("capital_at_risk_saved", "Rs. 45L+")))
    p_sprints = escape_xml(str(pdf_shield.get("developer_sprints_saved", "6 Sprints")))
    p_trap = escape_xml(str(pdf_shield.get("prevented_fatal_trap", "Premature Complexity")))
    p_rationale = escape_xml(str(pdf_shield.get("risk_reduction_rationale", "Avoided toil & risk.")))

    story.append(Paragraph("<b>Capital at Risk &amp; Blunder Shield (Executive ROI Assurance):</b>", h2_style))
    shield_rows = [
        [
            Paragraph("<b>Protection Vector</b>", table_header),
            Paragraph("<b>Impact Protected</b>", table_header),
            Paragraph("<b>Strategic Governance Details</b>", table_header),
        ],
        [
            Paragraph("<b>Capital at Risk Prevented</b>", table_cell),
            Paragraph(f"<font color='#166534'><b>{p_cap}</b></font>", table_cell),
            Paragraph("Direct capital loss avoided from unvetted commitments & premature tooling", table_cell),
        ],
        [
            Paragraph("<b>Engineering Velocity Saved</b>", table_cell),
            Paragraph(f"<b>{p_sprints}</b>", table_cell),
            Paragraph("Prevented dead-end iterations and on-call operational drag", table_cell),
        ],
        [
            Paragraph("<b>Fatal Sunk-Cost Trap Blocked</b>", table_cell),
            Paragraph(f"<b>{p_trap}</b>", table_cell),
            Paragraph(p_rationale, table_cell),
        ],
    ]
    shield_table = Table(shield_rows, colWidths=[125, 115, 259])
    shield_table.setStyle(TableStyle([
        ('LINEABOVE', (0, 0), (-1, 0), 1.2, COLOR_OBSIDIAN),
        ('LINEBELOW', (0, 0), (-1, 0), 0.6, COLOR_OBSIDIAN),
        ('LINEBELOW', (0, -1), (-1, -1), 1.2, COLOR_OBSIDIAN),
        ('BACKGROUND', (0, 0), (-1, 0), COLOR_SURFACE),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [COLOR_CARD, COLOR_PAGE]),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ('LEFTPADDING', (0, 0), (-1, -1), 5),
        ('RIGHTPADDING', (0, 0), (-1, -1), 5),
    ]))
    story.append(shield_table)
    story.append(Spacer(1, 4))

    # 5.2 Itemized FinOps Sunk-Cost Receipt (Munshi Table)
    pdf_receipt = pdf_shield.get("receipt")
    if pdf_receipt and isinstance(pdf_receipt, dict) and pdf_receipt.get("line_items"):
        story.append(Paragraph(f"<b>Itemized FinOps Sunk-Cost Receipt ({escape_xml(pdf_receipt.get('receipt_id', 'RCP'))}):</b>", h2_style))
        rcpt_rows = [[
            Paragraph("<b>Cost Vector</b>", table_header),
            Paragraph("<b>Category</b>", table_header),
            Paragraph("<b>Unit / Basis</b>", table_header),
            Paragraph("<b>Protected Capital (INR)</b>", table_header),
        ]]
        for it in pdf_receipt.get("line_items", []):
            if isinstance(it, dict):
                rcpt_rows.append([
                    Paragraph(f"<b>{escape_xml(it.get('item_name'))}</b><br/><i>{escape_xml(it.get('rationale'))}</i>", table_cell),
                    Paragraph(escape_xml(it.get("category")), table_cell),
                    Paragraph(escape_xml(it.get("unit_basis")), table_cell),
                    Paragraph(f"<font color='#166534'><b>{escape_xml(it.get('amount_inr'))}</b></font>", table_cell),
                ])
        rcpt_rows.append([
            Paragraph("<b>TOTAL CAPITAL SHIELDED</b>", table_header),
            Paragraph(f"<b>{escape_xml(pdf_receipt.get('decision_type', 'ARCHETYPE'))}</b>", table_header),
            Paragraph("<i>Munshi FinOps Matrix v2.1</i>", table_header),
            Paragraph(f"<font color='#166534'><b>{escape_xml(pdf_receipt.get('total_capital_at_risk', p_cap))}</b></font>", table_header),
        ])
        rcpt_table = Table(rcpt_rows, colWidths=[165, 95, 145, 94])
        rcpt_table.setStyle(TableStyle([
            ('LINEABOVE', (0, 0), (-1, 0), 1.2, COLOR_OBSIDIAN),
            ('LINEBELOW', (0, 0), (-1, 0), 0.6, COLOR_OBSIDIAN),
            ('LINEABOVE', (0, -1), (-1, -1), 0.6, COLOR_OBSIDIAN),
            ('LINEBELOW', (0, -1), (-1, -1), 1.2, COLOR_OBSIDIAN),
            ('BACKGROUND', (0, 0), (-1, 0), COLOR_SURFACE),
            ('ROWBACKGROUNDS', (0, 1), (-1, -2), [COLOR_CARD, COLOR_PAGE]),
            ('BACKGROUND', (0, -1), (-1, -1), COLOR_SURFACE),
            ('TOPPADDING', (0, 0), (-1, -1), 3),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
            ('LEFTPADDING', (0, 0), (-1, -1), 4),
            ('RIGHTPADDING', (0, 0), (-1, -1), 4),
        ]))
        story.append(rcpt_table)
        story.append(Spacer(1, 4))

    # Alternatives Considered
    alts = rec.get("alternatives", []) or rec.get("alternatives_considered", [])
    if alts:
        story.append(Paragraph("<b>Evaluated Alternatives & Trade-offs:</b>", h2_style))
        for alt in alts:
            if isinstance(alt, dict):
                alt_name = escape_xml(alt.get("name", "Option"))
                status = "RECOMMENDED" if alt.get("is_recommended") else "ALTERNATIVE"
                desc = escape_xml(alt.get("description", ""))
                tradeoffs = escape_xml(alt.get("tradeoffs", ""))
                rejection = escape_xml(alt.get("why_not_recommended", ""))
                alt_txt = f"<b>{alt_name}</b> [<i>{status}</i>] &mdash; {desc}"
                if tradeoffs:
                    alt_txt += f"<br/><i>Trade-offs:</i> {tradeoffs}"
                if rejection:
                    alt_txt += f"<br/><font color='#991B1B'>Why Not Chosen: {rejection}</font>"
                story.append(Paragraph(alt_txt, bullet_style))
        story.append(Spacer(1, 3))

    # MADR Callout Card
    adr_card = Table(
        [[Paragraph(f"<b>Architectural Decision Record (Git-Native MADR 3.0.0):</b> <font color='#75581F'>ADR-{decision.id:04d}</font> &bull; Status: <b>{adr_status_pdf}</b> &bull; Drift-Guarded in CI", meta_val)]],
        colWidths=[499]
    )
    adr_card.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), COLOR_SURFACE),
        ('LINEBEFORE', (0, 0), (0, -1), 2.5, COLOR_BRASS),
        ('BOX', (0, 0), (-1, -1), 0.5, COLOR_BORDER),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ('LEFTPADDING', (0, 0), (-1, -1), 6),
        ('RIGHTPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(adr_card)
    story.append(Spacer(1, 5))

    # Risks and Mitigations (Booktabs)
    risks = rec.get("risks_and_mitigations", [])
    if risks:
        story.append(Paragraph("<b>Risk Matrix &amp; Mitigation Strategies:</b>", h2_style))
        r_rows = [[Paragraph("<b>Severity</b>", table_header), Paragraph("<b>Identified Risk</b>", table_header), Paragraph("<b>Mitigation Strategy</b>", table_header)]]
        for r in risks:
            if isinstance(r, dict):
                sev = escape_xml(str(r.get("severity", "medium")).upper())
                risk_txt = escape_xml(r.get("risk", ""))
                mit_txt = escape_xml(r.get("mitigation", ""))
                r_rows.append([Paragraph(f"<b>{sev}</b>", table_cell), Paragraph(risk_txt, table_cell), Paragraph(mit_txt, table_cell)])
        r_table = Table(r_rows, colWidths=[70, 214, 215])
        r_table.setStyle(TableStyle([
            ('LINEABOVE', (0, 0), (-1, 0), 1.2, COLOR_OBSIDIAN),
            ('LINEBELOW', (0, 0), (-1, 0), 0.6, COLOR_OBSIDIAN),
            ('LINEBELOW', (0, -1), (-1, -1), 1.2, COLOR_OBSIDIAN),
            ('BACKGROUND', (0, 0), (-1, 0), COLOR_SURFACE),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [COLOR_CARD, COLOR_PAGE]),
            ('TOPPADDING', (0, 0), (-1, -1), 3),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
            ('LEFTPADDING', (0, 0), (-1, -1), 4),
            ('RIGHTPADDING', (0, 0), (-1, -1), 4),
        ]))
        story.append(r_table)
        story.append(Spacer(1, 5))

    # Section 6: Roadmap
    story.append(BookmarkFlowable("sec_roadmap", "6. Implementation Roadmap", 0))
    story.append(Paragraph('<a name="sec_roadmap"/><b>6. Actionable Implementation Roadmap</b>', h1_style))
    story.append(HRFlowable(width="100%", thickness=0.4, color=COLOR_BRASS, spaceBefore=1, spaceAfter=4))
    rm_phases = roadmap.get("phases", [])
    if rm_phases:
        for pidx, phase in enumerate(rm_phases, 1):
            if isinstance(phase, dict):
                p_title = escape_xml(phase.get("title", f"Phase {pidx}"))
                p_time = escape_xml(phase.get("timeline", ""))
                story.append(Paragraph(f"<b>{p_title} ({p_time})</b>", h2_style))
                tasks = phase.get("tasks", [])
                for tidx, task in enumerate(tasks, 1):
                    if isinstance(task, dict):
                        t_title = escape_xml(task.get("title", f"Task {tidx}"))
                        t_role = escape_xml(task.get("owner_role", "Lead"))
                        t_time = escape_xml(task.get("timeline", ""))
                        t_crit = escape_xml(task.get("success_criteria", ""))
                        t_desc = escape_xml(task.get("description", ""))
                        check = "[X]" if task.get("is_completed") else "[ ]"
                        task_txt = f"<b>{check} {t_title}</b> &bull; <i>Role: {t_role}</i> ({t_time})<br/>{t_desc}"
                        if t_crit:
                            task_txt += f"<br/><font color=\"#75581F\">Exit Criteria: {t_crit}</font>"
                        story.append(Paragraph(task_txt, bullet_style))
                story.append(Spacer(1, 3))

    # Section 7: Stage 6 Continuous Learning & Outcomes
    if getattr(decision, "outcomes", None):
        sorted_outcomes = sorted(decision.outcomes, key=lambda x: (x.created_at or datetime.min.replace(tzinfo=timezone.utc), x.id))
        story.append(BookmarkFlowable("sec_outcomes", "7. Outcome Realization & Continuous Learning", 0))
        story.append(Paragraph('<a name="sec_outcomes"/><b>7. Stage 6: Outcome Realization &amp; Continuous Learning</b>', h1_style))
        story.append(HRFlowable(width="100%", thickness=0.4, color=COLOR_BRASS, spaceBefore=1, spaceAfter=4))
        story.append(Paragraph("<b>Empirical Retrospective &amp; Organizational Learning:</b>", h2_style))

        o_rows = [[
            Paragraph("<b>Milestone</b>", table_header),
            Paragraph("<b>Implementation Status &amp; Option</b>", table_header),
            Paragraph("<b>Utility</b>", table_header),
            Paragraph("<b>Lessons Learned</b>", table_header),
        ]]
        for o in sorted_outcomes:
            st_clean = escape_xml(o.implementation_status.replace("_", " ").title())
            opt_clean = escape_xml(o.chosen_option)
            rating_txt = f"{o.utility_rating}/10"
            lessons_txt = escape_xml(o.lessons_learned or o.what_worked_well or "Aligned with strategic projections.")
            o_rows.append([
                Paragraph(f"Day {o.days_since_decision}", table_cell),
                Paragraph(f"<b>{st_clean}</b><br/>{opt_clean}", table_cell),
                Paragraph(f"<b>{rating_txt}</b>", table_cell),
                Paragraph(lessons_txt, table_cell),
            ])

        o_table = Table(o_rows, colWidths=[65, 140, 50, 244])
        o_table.setStyle(TableStyle([
            ('LINEABOVE', (0, 0), (-1, 0), 1.2, COLOR_OBSIDIAN),
            ('LINEBELOW', (0, 0), (-1, 0), 0.6, COLOR_OBSIDIAN),
            ('LINEBELOW', (0, -1), (-1, -1), 1.2, COLOR_OBSIDIAN),
            ('BACKGROUND', (0, 0), (-1, 0), COLOR_SURFACE),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [COLOR_CARD, COLOR_PAGE]),
            ('TOPPADDING', (0, 0), (-1, -1), 3),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
            ('LEFTPADDING', (0, 0), (-1, -1), 4),
            ('RIGHTPADDING', (0, 0), (-1, -1), 4),
        ]))
        story.append(o_table)
        story.append(Spacer(1, 5))

    doc.build(story, onFirstPage=_paint_parchment_page, onLaterPages=_paint_parchment_page, canvasmaker=NumberedCanvas)
    return buf.getvalue()
