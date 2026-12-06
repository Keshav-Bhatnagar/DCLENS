"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getMe, User } from "@/lib/api";
import { motion, AnimatePresence } from "framer-motion";
import dynamic from "next/dynamic";
import BrandLogo from "@/components/BrandLogo";
import ApertureToggle from "@/components/ApertureToggle";
import { useTheme } from "@/context/ThemeContext";

const TornDecisionCanvas = dynamic(
  () => import("@/components/TornDecisionCanvas"),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-[85vh] flex flex-col items-center justify-center gap-3 font-courier text-xs opacity-65 tracking-[0.16em] uppercase">
        <span className="w-8 h-px bg-[#7A581B] dark:bg-[#D4AA50] animate-pulse" />
        <span>Preparing reasoning canvas...</span>
      </div>
    ),
  }
);

interface ScrutinyStage {
  num: string;
  label: string;
  title: string;
  marginalia: string;
  extractTag: string;
  extractQuote: string;
  verdictStamp: string;
}

const SCRUTINY_STAGES: ScrutinyStage[] = [
  {
    num: "01",
    label: "DECISION",
    title: "Frame the irreversible choice.",
    marginalia:
      "Define the real decision, deadline, and status-quo baseline before debating solutions.",
    extractTag: "DECISION STATEMENT",
    extractQuote: "“Migrate core production ledger to multi-region cloud before Q4?”",
    verdictStamp: "12-MO LOCK-IN",
  },
  {
    num: "02",
    label: "ASSUMPTIONS",
    title: "Expose hidden premises.",
    marginalia:
      "Isolate the unspoken beliefs holding the proposal together — and test what breaks first.",
    extractTag: "FLAGGED PREMISE",
    extractQuote: "“Assumes a 3-person SRE team can absorb dual-run cutover with zero downtime.”",
    verdictStamp: "UNVERIFIED PREMISE",
  },
  {
    num: "03",
    label: "EVIDENCE",
    title: "Audit claims against telemetry.",
    marginalia:
      "Separate primary documents and verified metrics from anecdote and borrowed benchmarks.",
    extractTag: "EVIDENCE DELTA",
    extractQuote: "“Write bursts hit 8,200 IOPS lock contention — not the assumed CPU ceiling.”",
    verdictStamp: "TELEMETRY CONFLICT",
  },
  {
    num: "04",
    label: "BIAS",
    title: "Surface cognitive blind spots.",
    marginalia:
      "Detect sunk-cost inertia, authority anchoring, and confirmation framing across arguments.",
    extractTag: "BIAS INTERCEPT",
    extractQuote: "“Vendor anchor inherited from last year’s pilot outweighs neutral cost data.”",
    verdictStamp: "ANCHORING DETECTED",
  },
  {
    num: "05",
    label: "TRADE-OFFS",
    title: "Price the second-order cost.",
    marginalia:
      "Make explicit what velocity, margin, or resilience you sacrifice to secure the upside.",
    extractTag: "ASYMMETRIC COST",
    extractQuote: "“+18% recurring data egress cost in exchange for 99.99% regional failover.”",
    verdictStamp: "MARGIN TRADE-OFF",
  },
  {
    num: "06",
    label: "RISKS",
    title: "Set falsifiable tripwires.",
    marginalia:
      "Lock in pre-mortem guardrails and abort thresholds before committing capital or teams.",
    extractTag: "PRE-MORTEM GUARD",
    extractQuote: "“Halt cutover automatically if P99 write latency exceeds 140ms during canary.”",
    verdictStamp: "TRIPWIRE ARMED",
  },
];

interface CaseActionData {
  id: string;
  folio: string;
  tabLabel: string;
  category: string;
  question: string;
  flaggedAssumption: string;
  followUpQuestion: string;
  auditDetail: string;
  auditRows: { label: string; value: string }[];
}

const CASES_DATA: CaseActionData[] = [
  {
    id: "cloud",
    folio: "FOLIO 01",
    tabLabel: "Cloud",
    category: "INFRASTRUCTURE & ARCHITECTURE",
    question: "Should we migrate our core production infrastructure to the cloud?",
    flaggedAssumption:
      "“Cloud migration will directly reduce infrastructure spend within 12 months without increasing operational headcount.”",
    followUpQuestion:
      "What is the amortized cost when accounting for continuous data egress and managing dual-run cutover for 10 weeks with a 3-person SRE team?",
    auditDetail:
      "Telemetry audit shows 8,200 IOPS write bursts against GP3 limits. The true bottleneck is transactional lock contention, not server compute capacity.",
    auditRows: [
      { label: "FAULT VECTOR", value: "Unmodeled data egress & dual-run cutover overhead" },
      { label: "EVIDENCE DELTA", value: "8,200 IOPS lock contention vs. assumed CPU saturation" },
      { label: "REVERSIBILITY", value: "Low — 10-week migration lock-in on 3-person SRE team" },
    ],
  },
  {
    id: "hire",
    folio: "FOLIO 02",
    tabLabel: "Hire",
    category: "TALENT & ORGANIZATIONAL DESIGN",
    question: "Which candidate best fits the technical lead role?",
    flaggedAssumption:
      "“Hiring an external enterprise lead will immediately establish engineering rigor faster than coaching our internal top performer.”",
    followUpQuestion:
      "How much execution velocity will be lost during the 4-month domain ramp-up window compared to elevating an existing engineer who already knows the legacy codebase?",
    auditDetail:
      "Historical onboarding metrics indicate domain ramp-up takes 120 days for distributed systems, introducing execution risk during the upcoming product milestone.",
    auditRows: [
      { label: "FAULT VECTOR", value: "Halo-effect bias favoring external pedigree over context" },
      { label: "EVIDENCE DELTA", value: "120-day distributed-systems ramp vs. Q3 launch window" },
      { label: "REVERSIBILITY", value: "Medium — attrition risk among existing senior engineers" },
    ],
  },
  {
    id: "launch",
    folio: "FOLIO 03",
    tabLabel: "Launch",
    category: "PRODUCT STRATEGY & GO-TO-MARKET",
    question: "Should we launch our B2B product MVP to enterprise clients this quarter?",
    flaggedAssumption:
      "“Early adopters will forgive the absence of enterprise role-based access control (RBAC) and audit logs if core workflows deliver value.”",
    followUpQuestion:
      "What percentage of targeted enterprise security officers will block vendor procurement immediately during SOC-2 compliance review?",
    auditDetail:
      "Security compliance review indicates 85% of enterprise IT departments mandate immutable audit logs before granting production database access.",
    auditRows: [
      { label: "FAULT VECTOR", value: "Buyer–gatekeeper mismatch in enterprise procurement" },
      { label: "EVIDENCE DELTA", value: "85% of IT reviews hard-block without immutable audit logs" },
      { label: "REVERSIBILITY", value: "Medium — stalled pilots burn 6-month enterprise cycles" },
    ],
  },
  {
    id: "offer",
    folio: "FOLIO 04",
    tabLabel: "Offer",
    category: "EXECUTIVE COMPENSATION & CAREER",
    question: "Should I accept a high-equity Series A offer over an established tech role?",
    flaggedAssumption:
      "“A 1.5% equity grant at current valuation guarantees a superior 4-year outcome compared to higher cash compensation and liquid assets.”",
    followUpQuestion:
      "What is the net diluted value of the grant under a 3x liquidation preference and 40% future secondary dilution if an exit takes 7 years?",
    auditDetail:
      "Symmetrical financial accounting surfaces illiquid risk: the cash shortfall requires substantial personal reserves during the mandatory vesting cliff.",
    auditRows: [
      { label: "FAULT VECTOR", value: "Headline valuation anchoring ignoring preference stack" },
      { label: "EVIDENCE DELTA", value: "40% dilution + 3x pref reduces net payout across 7-yr hold" },
      { label: "REVERSIBILITY", value: "Low — 12-month cliff & illiquid private secondary market" },
    ],
  },
];

const ZIGZAG_CLIP =
  "polygon(0% 0%, 2% 100%, 4% 0%, 6% 100%, 8% 0%, 10% 100%, 12% 0%, 14% 100%, 16% 0%, 18% 100%, 20% 0%, 22% 100%, 24% 0%, 26% 100%, 28% 0%, 30% 100%, 32% 0%, 34% 100%, 36% 0%, 38% 100%, 40% 0%, 42% 100%, 44% 0%, 46% 100%, 48% 0%, 50% 100%, 52% 0%, 54% 100%, 56% 0%, 58% 100%, 60% 0%, 62% 100%, 64% 0%, 66% 100%, 68% 0%, 70% 100%, 72% 0%, 74% 100%, 76% 0%, 78% 100%, 80% 0%, 82% 100%, 84% 0%, 86% 100%, 88% 0%, 90% 100%, 92% 0%, 94% 100%, 96% 0%, 98% 100%, 100% 0%, 100% 100%, 0% 100%)";

export default function EditorialLandingPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const { theme, toggleTheme } = useTheme();
  const [scrollY, setScrollY] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [activeStageIdx, setActiveStageIdx] = useState<number>(0);
  const [heroTilt, setHeroTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  const heroCardRef = useRef<HTMLDivElement>(null);
  const [activeCaseTab, setActiveCaseTab] = useState<string>("cloud");
  const [cardViewMode, setCardViewMode] = useState<"assumption" | "audit">("assumption");
  const [cardTilt, setCardTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  const caseCardRef = useRef<HTMLDivElement>(null);
  const [draftDecision, setDraftDecision] = useState("");

  useEffect(() => {
    async function checkAuth() {
      try {
        const u = await getMe();
        setUser(u);
      } catch {
        setUser(null);
      } finally {
        setLoadingUser(false);
      }
    }
    checkAuth();
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      const y = window.scrollY;
      setScrollY(y);
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      setScrollProgress(maxScroll > 0 ? Math.min(Math.max(y / maxScroll, 0), 1) : 0);
    };

    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const CTA_ROUTE = user
    ? "/dashboard?action=new"
    : "/auth?redirect=/dashboard?action=new";

  const handleSubmitDocket = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftDecision.trim();
    const targetDashboard = trimmed
      ? `/dashboard?action=new&title=${encodeURIComponent(trimmed)}`
      : "/dashboard?action=new";
    const destination = user
      ? targetDashboard
      : `/auth?redirect=${encodeURIComponent(targetDashboard)}`;
    router.push(destination);
  };

  const handlePointerMoveHeroCard = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!heroCardRef.current) return;
    const rect = heroCardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    const ry = ((x - centerX) / centerX) * 5;
    const rx = -((y - centerY) / centerY) * 4.5;
    const gx = Math.max(0, Math.min(100, (x / rect.width) * 100));
    const gy = Math.max(0, Math.min(100, (y / rect.height) * 100));
    setHeroTilt({ rx, ry, gx, gy, active: true });
  };

  const handlePointerLeaveHeroCard = () => {
    setHeroTilt({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  };

  const handleStepStage = (delta: number) => {
    setActiveStageIdx((prev) => (prev + delta + SCRUTINY_STAGES.length) % SCRUTINY_STAGES.length);
  };

  const handlePointerMoveCard = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!caseCardRef.current) return;
    const rect = caseCardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    const ry = ((x - centerX) / centerX) * 6.5;
    const rx = -((y - centerY) / centerY) * 5.5;
    const gx = Math.max(0, Math.min(100, (x / rect.width) * 100));
    const gy = Math.max(0, Math.min(100, (y / rect.height) * 100));
    setCardTilt({ rx, ry, gx, gy, active: true });
  };

  const handlePointerLeaveCard = () => {
    setCardTilt({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  };

  const currentCaseIdx = Math.max(
    0,
    CASES_DATA.findIndex((c) => c.id === activeCaseTab)
  );
  const currentCase = CASES_DATA[currentCaseIdx] || CASES_DATA[0];

  const handleStepCase = (delta: number) => {
    const nextIdx = (currentCaseIdx + delta + CASES_DATA.length) % CASES_DATA.length;
    setActiveCaseTab(CASES_DATA[nextIdx].id);
  };

  const isDark = theme === "dark";
  const isScrolled = scrollY > 12;
  const activeStage = SCRUTINY_STAGES[activeStageIdx] || SCRUTINY_STAGES[0];

  return (
    <div
      data-theme={theme}
      className={`min-h-screen font-courier antialiased transition-colors duration-300 ${
        isDark
          ? "dark bg-[#181614] text-[#F0EAE1] selection:bg-[#D4AA50] selection:text-[#181614]"
          : "bg-[#F4F0E6] text-[#242019] selection:bg-[#242019] selection:text-[#F4F0E6]"
      }`}
    >
      {/* ==================================================
          EDITORIAL MASTHEAD (Fixed 62px, Frosted Vellum)
          ================================================== */}
      <nav
        className={`fixed top-0 left-0 right-0 h-[62px] z-40 px-6 lg:px-14 flex items-center justify-between transition-all duration-300 backdrop-blur-md border-b ${
          isDark
            ? isScrolled
              ? "bg-[#181614]/90 border-[#38332C] text-[#F0EAE1] shadow-[0_8px_24px_-16px_rgba(0,0,0,0.8)]"
              : "bg-transparent border-[#38332C]/80 text-[#F0EAE1]"
            : isScrolled
              ? "bg-[#E9E3D7]/90 border-[#242019]/15 text-[#242019] shadow-[0_8px_24px_-18px_rgba(36,32,25,0.22)]"
              : "bg-transparent border-[#242019]/12 text-[#242019]"
        }`}
      >
        {/* Left: Antique Magnifying Lens & Serif Wordmark */}
        <BrandLogo theme={theme} />

        {/* Right: Sharp Archival Actions + Optical Aperture Shutter Dial + Profile */}
        <div className="flex items-center space-x-2.5 sm:space-x-3 shrink-0">
          {loadingUser ? (
            <div
              aria-hidden="true"
              className={`h-8 w-28 animate-pulse ${
                isDark ? "bg-[#2C2722]" : "bg-[#D9D0BE]"
              }`}
            />
          ) : user ? (
            <Link
              href="/dashboard"
              className={`dl-btn-ink text-xs font-bold tracking-[0.12em] uppercase px-4 py-2 border whitespace-nowrap ${
                isDark
                  ? "border-[#D4AA50] bg-[#D4AA50] text-[#181614] hover:bg-[#E5BE64]"
                  : "border-[#242019] bg-[#242019] text-[#F5F1E8] hover:bg-[#383228]"
              }`}
              title="Open active reasoning dashboard & workspaces"
            >
              DASHBOARD →
            </Link>
          ) : (
            <div className="flex items-center space-x-2 sm:space-x-3">
              <Link
                href="/auth"
                className={`text-xs font-bold tracking-[0.12em] uppercase px-2.5 py-1.5 whitespace-nowrap transition-colors ${
                  isDark
                    ? "text-[#B5AC9D] hover:text-[#D4AA50]"
                    : "text-[#524B42] hover:text-[#242019]"
                }`}
              >
                SIGN IN
              </Link>
              <Link
                href="/auth?redirect=/dashboard?action=new"
                className={`dl-btn-ink text-xs font-bold tracking-[0.12em] uppercase px-4 py-2 border whitespace-nowrap ${
                  isDark
                    ? "border-[#D4AA50] bg-[#D4AA50] text-[#181614] hover:bg-[#E5BE64]"
                    : "border-[#242019] bg-[#242019] text-[#F5F1E8] hover:bg-[#383228]"
                }`}
              >
                CHALLENGE A DECISION
              </Link>
            </div>
          )}

          {/* Optical Aperture Shutter Dial (f/1.4 Lux <-> f/16 Nox) */}
          <div
            className={`pl-2.5 sm:pl-3 border-l flex items-center ${
              isDark ? "border-[#38332C]" : "border-[#242019]/15"
            }`}
          >
            <ApertureToggle theme={theme} onToggle={toggleTheme} />
          </div>

          {/* Account Avatar & Name when signed in */}
          {user && (
            <div
              className={`pl-2.5 sm:pl-3 border-l flex items-center ${
                isDark ? "border-[#38332C]" : "border-[#242019]/15"
              }`}
            >
              <Link
                href="/profile"
                className="group flex items-center gap-2 hover:opacity-85 transition-opacity"
                title={`Signed in as ${user.display_name || user.email} (View Profile)`}
              >
                <div className="w-7 h-7 rounded-full bg-[#242019] dark:bg-[#D4AA50] text-[#F5F1E8] dark:text-[#181614] font-bold text-xs flex items-center justify-center uppercase group-hover:scale-105 transition-transform">
                  {(user.display_name || user.email)[0]}
                </div>
                <span
                  className={`hidden sm:inline text-xs tracking-[0.08em] font-bold transition-colors ${
                    isDark
                      ? "text-[#F0EAE1] group-hover:text-[#D4AA50]"
                      : "text-[#242019] group-hover:text-[#7A581B]"
                  }`}
                >
                  {user.display_name || user.email.split("@")[0]}
                </span>
              </Link>
            </div>
          )}
        </div>

        {/* 2px Antique Brass Scroll-Progress Hairline */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 right-0 bottom-0 h-[2px] overflow-hidden"
        >
          <div
            className={`h-full origin-left transition-transform duration-75 ease-out ${
              isDark ? "bg-[#D4AA50]" : "bg-[#7A581B]"
            }`}
            style={{ transform: `scaleX(${scrollProgress})` }}
          />
        </div>
      </nav>

      {/* ==================================================
          HERO SECTION (Full-Bleed Printed Vellum Monograph)
          ================================================== */}
      <section
        className={`relative dl-vellum-grain flex flex-col justify-center min-h-[96dvh] pt-24 pb-24 sm:pb-28 px-6 sm:px-12 lg:px-20 border-b overflow-hidden transition-colors duration-300 ${
          isDark
            ? "bg-[#221F1C] border-[#38332C]"
            : "bg-[#E9E3D7] border-[#242019]/15"
        }`}
      >
        {/* Subtle Warm Editorial Vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: isDark
              ? "radial-gradient(920px 500px at 50% 28%, rgba(212, 170, 80, 0.075), transparent 72%)"
              : "radial-gradient(920px 500px at 50% 24%, rgba(255, 251, 242, 0.62), transparent 72%)",
          }}
        />

        {/* Subtle Archival Press-Sheet Registration Crop Marks */}
        <div
          aria-hidden="true"
          className={`pointer-events-none hidden sm:block absolute top-[82px] left-6 lg:left-14 w-4 h-4 border-t border-l ${
            isDark ? "border-[#D4AA50]/35" : "border-[#7A581B]/35"
          }`}
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none hidden sm:block absolute top-[82px] right-6 lg:right-14 w-4 h-4 border-t border-r ${
            isDark ? "border-[#D4AA50]/35" : "border-[#7A581B]/35"
          }`}
        />

        <div className="w-full max-w-6xl mx-auto relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Column (7 Cols): Kicker, Monumental Headline, CTAs & 6-Stage Index */}
          <div className="lg:col-span-7">
            {/* Monumental Literary Serif Headline */}
            <motion.h1
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.04, ease: [0.22, 1, 0.36, 1] }}
              className={`font-newsreader text-[clamp(2.85rem,5.4vw,4.75rem)] font-normal tracking-[-0.025em] leading-[1.03] text-balance mb-10 ${
                isDark ? "text-[#F0EAE1]" : "text-[#242019]"
              }`}
            >
              Don&apos;t just make the decision.{" "}
              <span
                className={`italic font-normal block sm:inline ${
                  isDark ? "text-[#D4AA50]" : "text-[#6E6254]"
                }`}
              >
                Challenge it.
              </span>
            </motion.h1>

            {/* Razor-Sharp Archival CTAs */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.48, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 mb-12"
            >
              <Link
                href={CTA_ROUTE}
                className={`dl-btn-ink group px-7 py-3.5 border font-courier text-xs tracking-[0.14em] uppercase font-bold text-center inline-flex items-center justify-center gap-2 whitespace-nowrap ${
                  isDark
                    ? "border-[#D4AA50] bg-[#D4AA50] text-[#181614] hover:bg-[#E5BE64]"
                    : "border-[#242019] bg-[#242019] text-[#F5F1E8] hover:bg-[#383228]"
                }`}
              >
                <span>CHALLENGE A DECISION</span>
                <span className="inline-block transition-transform duration-150 group-hover:translate-x-1">→</span>
              </Link>
              <a
                href="#the-flow"
                className={`dl-btn-vellum group px-7 py-3.5 border font-courier text-xs tracking-[0.14em] uppercase font-bold text-center inline-flex items-center justify-center gap-2 whitespace-nowrap ${
                  isDark
                    ? "border-[#4A433B] bg-[#181614]/35 text-[#F0EAE1] hover:border-[#D4AA50] hover:text-[#D4AA50]"
                    : "border-[#242019]/30 bg-[#F4F0E6]/65 text-[#242019] hover:border-[#242019] hover:bg-[#F4F0E6]"
                }`}
              >
                <span>SEE HOW IT WORKS</span>
                <span className="inline-block transition-transform duration-150 group-hover:translate-y-0.5">↓</span>
              </a>
            </motion.div>

            {/* Interactive 6-Stage Scrutiny Process Strip (Drives Right-Side Proof Sheet) */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.48, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className={`pt-5 border-t ${
                isDark ? "border-[#38332C]" : "border-[#242019]/15"
              }`}
            >
              <div
                role="tablist"
                aria-label="Six stages of reasoning scrutiny"
                className="grid grid-cols-2 sm:grid-cols-3 gap-y-2.5 gap-x-3 text-xs font-courier tracking-[0.1em]"
              >
                {SCRUTINY_STAGES.map((stage, idx) => {
                  const isSelected = activeStageIdx === idx;
                  return (
                    <button
                      key={stage.label}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveStageIdx(idx)}
                      onFocus={() => setActiveStageIdx(idx)}
                      onClick={() => setActiveStageIdx(idx)}
                      className={`group relative pb-2 text-left flex items-center gap-1.5 transition-colors cursor-pointer ${
                        isSelected
                          ? isDark
                            ? "text-[#F0EAE1]"
                            : "text-[#242019]"
                          : isDark
                            ? "text-[#8E867A] hover:text-[#D4AA50]"
                            : "text-[#5F564B] hover:text-[#242019]"
                      }`}
                    >
                      <span
                        className={`font-bold tabular-nums transition-colors ${
                          isSelected
                            ? isDark
                              ? "text-[#D4AA50]"
                              : "text-[#7A581B]"
                            : isDark
                              ? "text-[#D4AA50]/55"
                              : "text-[#7A581B]/60"
                        }`}
                      >
                        {stage.num}
                      </span>
                      <span
                        className={`whitespace-nowrap transition-colors ${
                          isSelected ? "font-bold" : "font-normal"
                        }`}
                      >
                        {stage.label}
                      </span>
                      {isSelected && (
                        <motion.span
                          layoutId="hero-stage-underline"
                          transition={{ type: "spring", stiffness: 460, damping: 36 }}
                          className={`absolute left-0 right-4 bottom-0 h-[1.5px] ${
                            isDark ? "bg-[#D4AA50]" : "bg-[#7A581B]"
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </div>

          {/* Right Column (5 Cols): Live Interactive Archival Scrutiny Proof Sheet */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.58, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-5 relative"
            style={{ perspective: "1100px" }}
            onPointerMove={handlePointerMoveHeroCard}
            onPointerLeave={handlePointerLeaveHeroCard}
          >
            {/* Layered Backing Vellum Sheet for Printed Folio Depth */}
            <div
              aria-hidden="true"
              className={`hidden sm:block absolute inset-0 translate-x-2.5 translate-y-2.5 border transition-colors ${
                isDark
                  ? "bg-[#1B1815] border-[#38332C]/80"
                  : "bg-[#DFD6C3]/80 border-[#C6BBA2]"
              }`}
            />

            {/* Primary Interactive Specimen Folio Card */}
            <div
              ref={heroCardRef}
              className={`relative overflow-hidden dl-dossier-card border p-6 sm:p-7 font-courier transition-transform duration-150 ease-out ${
                isDark
                  ? "bg-[#1C1917] border-[#38332C] text-[#F0EAE1]"
                  : "bg-[#F4F0E6] border-[#CFC7B2] text-[#242019]"
              }`}
              style={{
                transform: `rotateX(${heroTilt.rx}deg) rotateY(${heroTilt.ry}deg)`,
                transformStyle: "preserve-3d",
              }}
            >
              {/* Pointer-Tracking Warm Specular Vellum Sheen */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 transition-opacity duration-200"
                style={{
                  opacity: heroTilt.active ? 1 : 0,
                  background: isDark
                    ? `radial-gradient(320px circle at ${heroTilt.gx}% ${heroTilt.gy}%, rgba(212, 170, 80, 0.14), transparent 65%)`
                    : `radial-gradient(320px circle at ${heroTilt.gx}% ${heroTilt.gy}%, rgba(255, 252, 242, 0.8), transparent 65%)`,
                }}
              />

              {/* Top Archival Specimen Header + Stepper */}
              <div
                className={`relative z-10 flex items-center justify-between gap-2 pb-3.5 mb-5 border-b ${
                  isDark ? "border-[#38332C]" : "border-[#CFC7B2]"
                }`}
              >
                <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.14em] tabular-nums">
                  <span className={`font-bold ${isDark ? "text-[#D4AA50]" : "text-[#7A581B]"}`}>
                    {activeStage.num}
                  </span>
                  <span className="opacity-35">·</span>
                  <span className={isDark ? "text-[#B5AC9D]" : "text-[#524B42]"}>
                    {activeStage.label}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleStepStage(-1)}
                    aria-label="Previous scrutiny stage"
                    className={`w-6 h-6 border flex items-center justify-center text-[11px] transition-colors cursor-pointer ${
                      isDark
                        ? "border-[#38332C] bg-[#221F1C] text-[#B5AC9D] hover:border-[#D4AA50] hover:text-[#D4AA50]"
                        : "border-[#CFC7B2] bg-[#EDE7D6] text-[#524B42] hover:border-[#242019] hover:text-[#242019]"
                    }`}
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepStage(1)}
                    aria-label="Next scrutiny stage"
                    className={`w-6 h-6 border flex items-center justify-center text-[11px] transition-colors cursor-pointer ${
                      isDark
                        ? "border-[#38332C] bg-[#221F1C] text-[#B5AC9D] hover:border-[#D4AA50] hover:text-[#D4AA50]"
                        : "border-[#CFC7B2] bg-[#EDE7D6] text-[#524B42] hover:border-[#242019] hover:text-[#242019]"
                    }`}
                  >
                    →
                  </button>
                </div>
              </div>

              {/* Animated Specimen Body */}
              <div className="relative z-10 min-h-[214px] flex flex-col justify-between">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeStage.num}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -5 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    className="space-y-4"
                  >
                    <div className="space-y-2">
                      <h2
                        className={`font-newsreader text-2xl sm:text-[28px] font-normal leading-[1.18] tracking-[-0.015em] ${
                          isDark ? "text-[#F0EAE1]" : "text-[#242019]"
                        }`}
                      >
                        {activeStage.title}
                      </h2>
                      <p
                        className={`text-xs leading-[1.75] ${
                          isDark ? "text-[#B5AC9D]" : "text-[#4A433B]"
                        }`}
                      >
                        {activeStage.marginalia}
                      </p>
                    </div>

                    {/* Inset Archival Audit Extract */}
                    <div
                      className={`p-4 border space-y-1.5 ${
                        isDark
                          ? "bg-[#221F1C] border-[#38332C]"
                          : "bg-[#EDE7D6] border-[#CFC7B2]"
                      }`}
                    >
                      <span
                        className={`block text-[10px] font-bold uppercase tracking-[0.14em] ${
                          isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                        }`}
                      >
                        {activeStage.extractTag}
                      </span>
                      <p
                        className={`font-newsreader italic text-[17px] leading-[1.42] ${
                          isDark ? "text-[#F0EAE1]" : "text-[#242019]"
                        }`}
                      >
                        {activeStage.extractQuote}
                      </p>
                    </div>
                  </motion.div>
                </AnimatePresence>

                {/* Bottom 6-Segment Interactive Scrutiny Progress Meter */}
                <div className="pt-5">
                  <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="Scrutiny stage meter">
                    {SCRUTINY_STAGES.map((stage, idx) => {
                      const active = idx === activeStageIdx;
                      const passed = idx <= activeStageIdx;
                      return (
                        <button
                          key={stage.num}
                          type="button"
                          onClick={() => setActiveStageIdx(idx)}
                          aria-label={`Inspect Stage ${stage.num}: ${stage.label}`}
                          className="py-1.5 cursor-pointer group"
                        >
                          <span
                            className={`block h-[2.5px] transition-all duration-200 ${
                              active
                                ? isDark
                                  ? "bg-[#D4AA50]"
                                  : "bg-[#7A581B]"
                                : passed
                                  ? isDark
                                    ? "bg-[#D4AA50]/45 group-hover:bg-[#D4AA50]"
                                    : "bg-[#7A581B]/45 group-hover:bg-[#7A581B]"
                                  : isDark
                                    ? "bg-[#38332C] group-hover:bg-[#5E5448]"
                                    : "bg-[#CFC7B2] group-hover:bg-[#9C917A]"
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Signature Oversized Architectural DECISION Wordmark */}
        <div
          className="absolute -bottom-6 sm:-bottom-8 left-0 right-0 pointer-events-none select-none overflow-hidden opacity-[0.055] dark:opacity-[0.045] transition-transform duration-100 ease-out"
          style={{
            transform: `translateY(${Math.min(scrollY * 0.08, 30)}px) scale(${1 + Math.min(scrollY * 0.0003, 0.04)})`,
          }}
        >
          <svg
            viewBox="0 0 1000 150"
            className="block w-full h-auto"
            preserveAspectRatio="xMidYMax meet"
            aria-hidden="true"
          >
            <text
              x="500"
              y="148"
              textAnchor="middle"
              textLength="990"
              lengthAdjust="spacingAndGlyphs"
              className="font-newsreader font-bold"
              fontSize="150"
              style={{ fill: isDark ? "#F0EAE1" : "#242019" }}
            >
              DECISION
            </text>
          </svg>
        </div>
      </section>

      {/* ==================================================
          TORN-PAPER ZIGZAG DIVIDER (Hero -> Deconstruction)
          ================================================== */}
      <div
        className="w-full h-4 overflow-hidden select-none pointer-events-none -mt-2 relative z-20"
        style={{
          backgroundColor: isDark ? "#181614" : "#F4F0E6",
          clipPath: ZIGZAG_CLIP,
        }}
      />

      {/* ==================================================
          DECONSTRUCTION CANVAS (Sticky 3D Torn-Paper Stage)
          ================================================== */}
      <section id="the-flow" className="relative">
        <TornDecisionCanvas
          theme={theme}
          onChallengeClick={() => router.push(CTA_ROUTE)}
        />
      </section>

      {/* ==================================================
          CASES IN ACTION (Archival Case Dossier Showcase)
          ================================================== */}
      <section
        id="cases-in-action"
        className={`dl-vellum-grain py-20 sm:py-28 px-5 sm:px-8 lg:px-16 border-t border-b transition-colors duration-300 ${
          isDark
            ? "bg-[#181614] border-[#38332C]"
            : "bg-[#F4F0E6] border-[#CFC7B2]"
        }`}
      >
        <div className="max-w-5xl mx-auto">
          {/* Section Header */}
          <div className="mb-10 pb-6 border-b border-[#CFC7B2]/80 dark:border-[#38332C] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2
                className={`font-newsreader text-3xl sm:text-5xl font-normal leading-[1.1] tracking-[-0.02em] ${
                  isDark ? "text-[#F0EAE1]" : "text-[#242019]"
                }`}
              >
                Assumptions, exposed before commitment.
              </h2>
            </div>

            {/* Crisp Editorial Archetype Switcher with Tactile Sliding Ink Block */}
            <div
              role="tablist"
              aria-label="Decision archetypes"
              className={`p-1 border grid grid-cols-4 gap-1 font-courier text-xs shrink-0 ${
                isDark
                  ? "bg-[#221F1C] border-[#38332C]"
                  : "bg-[#EDE7D6] border-[#CFC7B2]"
              }`}
            >
              {CASES_DATA.map((c) => {
                const isActive = activeCaseTab === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveCaseTab(c.id)}
                    className={`relative py-2 px-3.5 text-center font-bold uppercase tracking-[0.1em] transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                      isActive
                        ? isDark
                          ? "text-[#181614]"
                          : "text-[#F4F0E6]"
                        : isDark
                          ? "text-[#B5AC9D] hover:text-[#F0EAE1]"
                          : "text-[#524B42] hover:text-[#242019]"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="active-case-tab"
                        transition={{ type: "spring", stiffness: 450, damping: 36 }}
                        className={`absolute inset-0 ${
                          isDark ? "bg-[#D4AA50]" : "bg-[#242019]"
                        }`}
                      />
                    )}
                    <span className="relative z-10">{c.tabLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            {/* Left Column: Question & Evidence Note (5 Cols) */}
            <div className="lg:col-span-5 space-y-6">
              {/* Folio Metadata + Sequential Stepper */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-courier tracking-[0.12em] uppercase min-w-0">
                  <span className={`font-bold shrink-0 ${isDark ? "text-[#D4AA50]" : "text-[#7A581B]"}`}>
                    {currentCase.folio}
                  </span>
                  <span className="opacity-40">·</span>
                  <span className={`truncate ${isDark ? "text-[#B5AC9D]" : "text-[#524B42]"}`}>
                    {currentCase.category}
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0 font-courier text-[11px] tabular-nums">
                  <button
                    type="button"
                    onClick={() => handleStepCase(-1)}
                    aria-label="Previous case dossier"
                    className={`w-7 h-7 border flex items-center justify-center transition-colors cursor-pointer ${
                      isDark
                        ? "border-[#38332C] bg-[#221F1C] text-[#B5AC9D] hover:border-[#D4AA50] hover:text-[#D4AA50]"
                        : "border-[#CFC7B2] bg-[#EDE7D6] text-[#524B42] hover:border-[#242019] hover:text-[#242019]"
                    }`}
                  >
                    ←
                  </button>
                  <span className={`px-1.5 ${isDark ? "text-[#8E867A]" : "text-[#6E655A]"}`}>
                    0{currentCaseIdx + 1}/0{CASES_DATA.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStepCase(1)}
                    aria-label="Next case dossier"
                    className={`w-7 h-7 border flex items-center justify-center transition-colors cursor-pointer ${
                      isDark
                        ? "border-[#38332C] bg-[#221F1C] text-[#B5AC9D] hover:border-[#D4AA50] hover:text-[#D4AA50]"
                        : "border-[#CFC7B2] bg-[#EDE7D6] text-[#524B42] hover:border-[#242019] hover:text-[#242019]"
                    }`}
                  >
                    →
                  </button>
                </div>
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={currentCase.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-5"
                >
                  <h3
                    className={`font-newsreader text-2xl sm:text-[32px] font-normal leading-[1.24] ${
                      isDark ? "text-[#F0EAE1]" : "text-[#242019]"
                    }`}
                  >
                    “{currentCase.question}”
                  </h3>

                  <p
                    className={`text-sm font-courier leading-[1.85] ${
                      isDark ? "text-[#B5AC9D]" : "text-[#4A433B]"
                    }`}
                  >
                    {currentCase.auditDetail}
                  </p>
                </motion.div>
              </AnimatePresence>

              <div className="pt-1">
                <Link
                  href={CTA_ROUTE}
                  className={`dl-btn-ink group inline-flex items-center gap-2 text-xs font-bold font-courier uppercase tracking-[0.12em] py-3 px-5 border whitespace-nowrap ${
                    isDark
                      ? "bg-[#D4AA50] text-[#181614] border-[#D4AA50] hover:bg-[#E5BE64]"
                      : "bg-[#242019] text-[#F4F0E6] border-[#242019] hover:bg-[#383228]"
                  }`}
                >
                  <span>CHALLENGE THIS ARCHETYPE</span>
                  <span className="inline-block transition-transform duration-150 group-hover:translate-x-1">→</span>
                </Link>
              </div>
            </div>

            {/* Right Column: Archival "Assumption Flagged" Dossier Card (7 Cols) */}
            <div
              className="lg:col-span-7"
              style={{ perspective: "1100px" }}
              onPointerMove={handlePointerMoveCard}
              onPointerLeave={handlePointerLeaveCard}
            >
              <motion.div
                ref={caseCardRef}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-80px" }}
                transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                className={`relative overflow-hidden dl-dossier-card p-6 sm:p-8 border transition-transform duration-150 ease-out font-courier space-y-6 ${
                  isDark
                    ? "bg-[#221F1C] border-[#38332C] text-[#F0EAE1]"
                    : "bg-[#EDE7D6] border-[#CFC7B2] text-[#242019]"
                }`}
                style={{
                  transform: `rotateX(${cardTilt.rx}deg) rotateY(${cardTilt.ry}deg)`,
                  transformStyle: "preserve-3d",
                }}
              >
                {/* Live Pointer-Tracking Specular Brass Vellum Sheen */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 transition-opacity duration-200"
                  style={{
                    opacity: cardTilt.active ? 1 : 0,
                    background: isDark
                      ? `radial-gradient(380px circle at ${cardTilt.gx}% ${cardTilt.gy}%, rgba(212, 170, 80, 0.13), transparent 65%)`
                      : `radial-gradient(380px circle at ${cardTilt.gx}% ${cardTilt.gy}%, rgba(255, 250, 236, 0.72), transparent 65%)`,
                  }}
                />

                {/* Archival Stamp Header + Interactive Mode Toggle */}
                <div
                  className={`relative z-10 flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b text-xs ${
                    isDark ? "border-[#38332C]" : "border-[#CFC7B2]"
                  }`}
                >
                  <span
                    className={`font-bold uppercase tracking-[0.14em] ${
                      isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                    }`}
                  >
                    {cardViewMode === "assumption" ? "ASSUMPTION FLAGGED" : "EMPIRICAL AUDIT"}
                  </span>

                  {/* Subtle Square Folio Inspection Switcher */}
                  <div
                    className={`inline-flex border p-0.5 text-[10px] uppercase tracking-[0.12em] ${
                      isDark
                        ? "border-[#38332C] bg-[#181614]"
                        : "border-[#CFC7B2] bg-[#F4F0E6]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setCardViewMode("assumption")}
                      className={`px-2 py-1 font-bold transition-colors cursor-pointer ${
                        cardViewMode === "assumption"
                          ? isDark
                            ? "bg-[#D4AA50] text-[#181614]"
                            : "bg-[#242019] text-[#F4F0E6]"
                          : isDark
                            ? "text-[#B5AC9D] hover:text-[#F0EAE1]"
                            : "text-[#524B42] hover:text-[#242019]"
                      }`}
                    >
                      Challenge
                    </button>
                    <button
                      type="button"
                      onClick={() => setCardViewMode("audit")}
                      className={`px-2 py-1 font-bold transition-colors cursor-pointer ${
                        cardViewMode === "audit"
                          ? isDark
                            ? "bg-[#D4AA50] text-[#181614]"
                            : "bg-[#242019] text-[#F4F0E6]"
                          : isDark
                            ? "text-[#B5AC9D] hover:text-[#F0EAE1]"
                            : "text-[#524B42] hover:text-[#242019]"
                      }`}
                    >
                      Audit Ledger
                    </button>
                  </div>
                </div>

                {/* Animated Dossier Body */}
                <div className="relative z-10 min-h-[228px] flex flex-col justify-between">
                  <AnimatePresence mode="wait">
                    {cardViewMode === "assumption" ? (
                      <motion.div
                        key={`${currentCase.id}-assumption`}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -5 }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="space-y-6"
                      >
                        {/* Flagged Assumption Quote */}
                        <div style={{ transform: "translateZ(16px)" }}>
                          <p className="font-newsreader text-xl sm:text-[26px] font-normal leading-[1.4] italic">
                            {currentCase.flaggedAssumption}
                          </p>
                        </div>

                        {/* Challenging Follow-up Question Inset */}
                        <div
                          className={`p-5 border space-y-2 ${
                            isDark
                              ? "bg-[#181614]/85 border-[#38332C]"
                              : "bg-[#F4F0E6] border-[#CFC7B2]"
                          }`}
                          style={{ transform: "translateZ(10px)" }}
                        >
                          <span
                            className={`font-bold text-[11px] uppercase tracking-[0.14em] block ${
                              isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                            }`}
                          >
                            THE CHALLENGING QUESTION
                          </span>
                          <p
                            className={`italic font-newsreader text-lg sm:text-[20px] leading-snug ${
                              isDark ? "text-[#F0EAE1]" : "text-[#242019]"
                            }`}
                          >
                            “{currentCase.followUpQuestion}”
                          </p>
                        </div>
                      </motion.div>
                    ) : (
                      <motion.div
                        key={`${currentCase.id}-audit`}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -5 }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="space-y-3"
                      >
                        {currentCase.auditRows.map((row) => (
                          <div
                            key={row.label}
                            className={`p-4 border flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 ${
                              isDark
                                ? "bg-[#181614]/85 border-[#38332C]"
                                : "bg-[#F4F0E6] border-[#CFC7B2]"
                            }`}
                          >
                            <span
                              className={`text-[10.5px] font-bold uppercase tracking-[0.14em] shrink-0 ${
                                isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                              }`}
                            >
                              {row.label}
                            </span>
                            <span
                              className={`text-xs sm:text-[13px] sm:text-right leading-relaxed ${
                                isDark ? "text-[#F0EAE1]" : "text-[#242019]"
                              }`}
                            >
                              {row.value}
                            </span>
                          </div>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            </div>
          </div>
        </div>
      </section>

      {/* ==================================================
          TORN-PAPER ZIGZAG DIVIDER (Cases -> Philosophy)
          ================================================== */}
      <div
        className="w-full h-4 overflow-hidden select-none pointer-events-none -mt-2 relative z-20"
        style={{
          backgroundColor: isDark ? "#221F1C" : "#EDE7D6",
          clipPath: ZIGZAG_CLIP,
        }}
      />

      {/* ==================================================
          CLOSING MONOGRAPH, INTERACTIVE ARCHIVAL DOCKET & COLOPHON
          ================================================== */}
      <section
        id="philosophy"
        className={`dl-vellum-grain pt-20 sm:pt-28 pb-12 sm:pb-16 px-6 sm:px-12 lg:px-20 transition-colors duration-300 relative overflow-hidden ${
          isDark
            ? "bg-[#221F1C] text-[#F0EAE1]"
            : "bg-[#EDE7D6] text-[#242019]"
        }`}
      >
        {/* Subtle Warm Editorial Vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: isDark
              ? "radial-gradient(880px 440px at 78% 34%, rgba(212, 170, 80, 0.065), transparent 72%)"
              : "radial-gradient(880px 440px at 78% 34%, rgba(255, 251, 240, 0.58), transparent 72%)",
          }}
        />

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-6xl mx-auto relative z-10"
        >
          {/* Press-Sheet Framed Monograph Plate */}
          <div
            className={`relative border-t border-b py-12 sm:py-16 ${
              isDark ? "border-[#38332C]" : "border-[#242019]/20"
            }`}
          >
            {/* Corner Archival Registration Marks */}
            <span
              aria-hidden="true"
              className={`pointer-events-none hidden sm:block absolute -top-px left-0 w-3.5 h-3.5 border-t-2 border-l-2 ${
                isDark ? "border-[#D4AA50]" : "border-[#7A581B]"
              }`}
            />
            <span
              aria-hidden="true"
              className={`pointer-events-none hidden sm:block absolute -top-px right-0 w-3.5 h-3.5 border-t-2 border-r-2 ${
                isDark ? "border-[#D4AA50]" : "border-[#7A581B]"
              }`}
            />
            <span
              aria-hidden="true"
              className={`pointer-events-none hidden sm:block absolute -bottom-px left-0 w-3.5 h-3.5 border-b-2 border-l-2 ${
                isDark ? "border-[#D4AA50]" : "border-[#7A581B]"
              }`}
            />
            <span
              aria-hidden="true"
              className={`pointer-events-none hidden sm:block absolute -bottom-px right-0 w-3.5 h-3.5 border-b-2 border-r-2 ${
                isDark ? "border-[#D4AA50]" : "border-[#7A581B]"
              }`}
            />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-0 items-stretch">
              {/* Left Column (7 Cols): Monograph Manifesto & Three Crisp Tenets */}
              <div
                className={`lg:col-span-7 flex flex-col justify-between lg:pr-12 lg:border-r ${
                  isDark ? "lg:border-[#38332C]" : "lg:border-[#242019]/15"
                }`}
              >
                <div>
                  <h2
                    className={`font-newsreader text-4xl sm:text-5xl lg:text-[56px] font-normal leading-[1.06] tracking-[-0.025em] text-balance ${
                      isDark ? "text-[#F0EAE1]" : "text-[#242019]"
                    }`}
                  >
                    DecisionLens doesn&apos;t choose for&nbsp;you.
                    <span
                      className={`block italic font-normal mt-1.5 ${
                        isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                      }`}
                    >
                      It makes the reasoning harder to ignore.
                    </span>
                  </h2>
                </div>

                {/* Three Crisp Tenets */}
                <div
                  className={`grid grid-cols-1 sm:grid-cols-3 gap-6 pt-8 mt-10 border-t ${
                    isDark ? "border-[#38332C]" : "border-[#242019]/15"
                  }`}
                >
                  {[
                    {
                      num: "01",
                      title: "Traceable Premises",
                      body: "Tied to firsthand evidence, never opaque scores.",
                    },
                    {
                      num: "02",
                      title: "Structured Dissent",
                      body: "Expose blind spots before consensus hardens.",
                    },
                    {
                      num: "03",
                      title: "Permanent Dossier",
                      body: "Exportable ledgers of every risk and trade-off.",
                    },
                  ].map((tenet) => (
                    <div key={tenet.num} className="space-y-1.5">
                      <div className="flex items-baseline gap-2">
                        <span
                          className={`font-courier text-[11px] font-bold tabular-nums ${
                            isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                          }`}
                        >
                          {tenet.num}
                        </span>
                        <h3
                          className={`font-newsreader text-[18px] font-medium leading-snug ${
                            isDark ? "text-[#F0EAE1]" : "text-[#242019]"
                          }`}
                        >
                          {tenet.title}
                        </h3>
                      </div>
                      <p
                        className={`font-courier text-xs leading-[1.65] ${
                          isDark ? "text-[#A69E90]" : "text-[#524B42]"
                        }`}
                      >
                        {tenet.body}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right Column (5 Cols): Interactive Archival Docket & Optical Seal */}
              <div className="lg:col-span-5 lg:pl-12 flex flex-col justify-center">
                <div
                  className={`dl-dossier-card p-6 sm:p-7 border font-courier space-y-5 ${
                    isDark
                      ? "bg-[#181614] border-[#38332C] text-[#F0EAE1]"
                      : "bg-[#F4F0E6] border-[#CFC7B2] text-[#242019]"
                  }`}
                >
                  {/* Clean Header + Precision Optical Aperture Seal */}
                  <div
                    className={`flex items-center justify-between gap-4 pb-4 border-b ${
                      isDark ? "border-[#38332C]" : "border-[#CFC7B2]"
                    }`}
                  >
                    <p
                      className={`font-newsreader text-2xl sm:text-[26px] leading-tight ${
                        isDark ? "text-[#F0EAE1]" : "text-[#242019]"
                      }`}
                    >
                      Put a decision on the bench.
                    </p>

                    <div
                      className="group relative shrink-0 select-none"
                      aria-hidden="true"
                    >
                      <svg
                        width="64"
                        height="64"
                        viewBox="0 0 120 120"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                        className={`transition-transform duration-700 ease-out group-hover:rotate-[30deg] ${
                          isDark ? "text-[#D4AA50]" : "text-[#7A581B]"
                        }`}
                      >
                        <circle cx="60" cy="60" r="56" stroke="currentColor" strokeWidth="1.2" />
                        <circle
                          cx="60"
                          cy="60"
                          r="48"
                          stroke="currentColor"
                          strokeWidth="0.8"
                          strokeDasharray="2 3.5"
                          strokeOpacity="0.7"
                        />
                        <path
                          d="M60 4V14 M60 106V116 M4 60H14 M106 60H116"
                          stroke="currentColor"
                          strokeWidth="1.3"
                        />
                        <circle cx="60" cy="60" r="31" stroke="currentColor" strokeWidth="1.2" />
                        <path
                          d="M60 29 L78 52 M86.8 44.5 L68 70 M86.8 75.5 L51 70 M60 91 L42 68 M33.2 75.5 L52 50 M33.2 44.5 L69 50"
                          stroke="currentColor"
                          strokeWidth="1.05"
                          strokeOpacity="0.85"
                        />
                        <circle cx="60" cy="60" r="11" stroke="currentColor" strokeWidth="1.2" />
                        <circle cx="60" cy="60" r="2.2" fill="currentColor" />
                      </svg>
                    </div>
                  </div>

                  {/* Interactive Decision Thesis Input Form */}
                  <form onSubmit={handleSubmitDocket} className="space-y-4">
                    <div className="space-y-2.5">
                      <textarea
                        id="docket-decision-input"
                        aria-label="Decision thesis"
                        rows={2}
                        value={draftDecision}
                        onChange={(e) => setDraftDecision(e.target.value)}
                        placeholder="What decision is on your desk?"
                        className={`w-full px-3.5 py-2.5 border text-xs sm:text-[13px] leading-relaxed font-courier resize-none focus:outline-none transition-colors ${
                          isDark
                            ? "bg-[#221F1C] border-[#38332C] text-[#F0EAE1] placeholder:text-[#787065] focus:border-[#D4AA50]"
                            : "bg-[#EDE7D6]/70 border-[#CFC7B2] text-[#242019] placeholder:text-[#7A7165] focus:border-[#242019] focus:bg-[#FAF7F0]"
                        }`}
                      />

                      <div
                        className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] ${
                          isDark ? "text-[#8E867A]" : "text-[#6E655A]"
                        }`}
                      >
                        {[
                          {
                            label: "Cloud cutover",
                            prompt:
                              "Should we migrate our core production infrastructure to the cloud before Q4?",
                          },
                          {
                            label: "VP hire",
                            prompt:
                              "Should we hire an external engineering VP or promote our principal architect?",
                          },
                          {
                            label: "Enterprise launch",
                            prompt:
                              "Should we ship our enterprise tier before SOC-2 audit logs are complete?",
                          },
                        ].map((preset, idx) => (
                          <React.Fragment key={preset.label}>
                            {idx > 0 && <span aria-hidden="true" className="opacity-35">·</span>}
                            <button
                              type="button"
                              onClick={() => setDraftDecision(preset.prompt)}
                              className={`underline underline-offset-4 cursor-pointer transition-colors ${
                                isDark
                                  ? "hover:text-[#D4AA50]"
                                  : "hover:text-[#242019]"
                              }`}
                            >
                              {preset.label}
                            </button>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>

                    <button
                      type="submit"
                      className={`dl-btn-ink group w-full px-6 py-3.5 border font-courier text-xs tracking-[0.14em] uppercase font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
                        isDark
                          ? "border-[#D4AA50] bg-[#D4AA50] text-[#181614] hover:bg-[#E5BE64]"
                          : "border-[#242019] bg-[#242019] text-[#F5F1E8] hover:bg-[#383228]"
                      }`}
                    >
                      <span>
                        {draftDecision.trim()
                          ? "SCRUTINIZE THIS DECISION"
                          : "CHALLENGE A DECISION"}
                      </span>
                      <span className="inline-block transition-transform duration-150 group-hover:translate-x-1">
                        →
                      </span>
                    </button>
                  </form>

                  <div className="pt-1 flex items-center justify-between text-xs">
                    <Link
                      href="/portfolio"
                      className={`font-bold tracking-[0.06em] underline underline-offset-4 transition-colors ${
                        isDark
                          ? "text-[#B5AC9D] hover:text-[#D4AA50]"
                          : "text-[#4A433B] hover:text-[#242019]"
                      }`}
                    >
                      View Decision Portfolio →
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Clean Minimal Footer */}
          <footer
            className={`pt-8 flex flex-col sm:flex-row items-start sm:items-center justify-between text-xs font-courier gap-4 ${
              isDark ? "text-[#A69E90]" : "text-[#524B42]"
            }`}
          >
            <span
              className={`font-newsreader text-base font-medium tracking-tight ${
                isDark ? "text-[#F0EAE1]" : "text-[#242019]"
              }`}
            >
              DecisionLens.
            </span>

            <div className="flex flex-wrap items-center gap-6">
              <Link
                href="/portfolio"
                className={`transition-colors tracking-[0.08em] uppercase text-[11px] whitespace-nowrap ${
                  isDark ? "hover:text-[#F0EAE1]" : "hover:text-[#242019]"
                }`}
              >
                Portfolio
              </Link>
              <Link
                href="/dashboard"
                className={`font-bold tracking-[0.1em] uppercase text-[11px] whitespace-nowrap hover:underline ${
                  isDark ? "text-[#D4AA50]" : "text-[#242019]"
                }`}
              >
                Dashboard →
              </Link>
              <button
                type="button"
                onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                className={`tracking-[0.08em] uppercase text-[11px] whitespace-nowrap cursor-pointer transition-colors ${
                  isDark ? "hover:text-[#D4AA50]" : "hover:text-[#242019]"
                }`}
              >
                Top ↑
              </button>
            </div>
          </footer>
        </motion.div>
      </section>
    </div>
  );
}
