"use client";

import { useEffect, useState, useCallback, useMemo, useRef, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import ModalPortal from "@/components/ModalPortal";
import DossierTiltCard from "@/components/DossierTiltCard";
import {
  getFolder,
  getDecisions,
  createDecision,
  deleteFolder,
  Folder,
  Decision,
} from "@/lib/api";
import {
  Plus,
  Trash2,
  AlertCircle,
  X,
  Loader2,
  ArrowRight,
  Search,
  LayoutList,
  Columns3,
} from "lucide-react";

const FAULT_LINE_NAMES = [
  "Assumptions",
  "Evidence",
  "Blind spots",
  "Bias",
  "Trade-offs",
  "Alternatives",
] as const;

type FaultLineName = (typeof FAULT_LINE_NAMES)[number];
type StatusCategory = "decided" | "evidence" | "scrutiny";

function getDecisionFaultLines(d: Decision): Record<FaultLineName, number> {
  const stored = (d.fault_lines || {}) as Record<string, number>;
  return {
    Assumptions: typeof stored["Assumptions"] === "number" ? stored["Assumptions"] : 0,
    Evidence: typeof stored["Evidence"] === "number" ? stored["Evidence"] : 0,
    "Blind spots": typeof stored["Blind spots"] === "number" ? stored["Blind spots"] : 0,
    Bias: typeof stored["Bias"] === "number" ? stored["Bias"] : 0,
    "Trade-offs": typeof stored["Trade-offs"] === "number" ? stored["Trade-offs"] : 0,
    Alternatives: typeof stored["Alternatives"] === "number" ? stored["Alternatives"] : 0,
  };
}

function deriveDecisionStatus(
  d: Decision,
  levels?: Record<FaultLineName, number>
): StatusCategory {
  if (d.status === "decided") return "decided";
  const fl = levels || getDecisionFaultLines(d);
  const anyStarted = Object.values(fl).some((v) => v > 0);
  const evidenceOpen = fl["Evidence"] === 0;
  if (anyStarted && evidenceOpen) return "evidence";
  return "scrutiny";
}

function getDecisionStageProgress(d: Decision): { label: string; done: boolean }[] {
  const s1 = Boolean(
    (d.description && d.description.trim()) ||
      (d.transcript && d.transcript.trim()) ||
      (d.raw_input && d.raw_input.trim()) ||
      (d.points && typeof d.points === "object" && Object.keys(d.points).length > 0)
  );
  const s2 = Boolean(
    Array.isArray(d.gaps)
      ? d.gaps.length > 0
      : d.gaps && typeof d.gaps === "object" && Object.keys(d.gaps).length > 0
  );
  const s3 = Boolean(
    d.recommendation &&
      typeof d.recommendation === "object" &&
      "headline" in d.recommendation
  );
  return [
    { label: "01 Input & Evidence", done: s1 },
    { label: "02 Unknowns & Gaps", done: s2 },
    { label: "03 Final Report", done: s3 },
  ];
}

function ThreeStageBar({ decision }: { decision: Decision }) {
  const stages = getDecisionStageProgress(decision);
  const completed = stages.filter((s) => s.done).length;
  return (
    <div className="flex items-center gap-2" title="Deliberation stages completed">
      <div className="flex items-center gap-1.5">
        {stages.map((st) => (
          <span
            key={st.label}
            title={`${st.label}: ${st.done ? "Completed" : "Pending"}`}
            className={`inline-block w-[36px] h-[5px] rounded-[1px] shrink-0 transition-colors ${
              st.done
                ? "bg-[#7A581B] dark:bg-[#D4AA50]"
                : "bg-[#CFC7B2]/65 dark:bg-[#38332C]"
            }`}
          />
        ))}
      </div>
      <span className="font-courier text-[11px] font-bold uppercase tracking-[0.08em] tabular-nums text-[#524B42] dark:text-[#B5AC9D]">
        {completed}/3
      </span>
    </div>
  );
}

function getStatusMeta(cat: StatusCategory): {
  label: string;
  textClass: string;
} {
  if (cat === "decided") {
    return {
      label: "Decided",
      textClass: "text-[#255C41] dark:text-[#68B58A]",
    };
  }
  if (cat === "evidence") {
    return {
      label: "Needs evidence",
      textClass: "text-[#8F2D2D] dark:text-[#E57373]",
    };
  }
  return {
    label: "Under scrutiny",
    textClass: "text-[#7A581B] dark:text-[#D4AA50]",
  };
}

export default function FolderDetailPage({
  params,
}: {
  params: Promise<{ folderId: string }>;
}) {
  const router = useRouter();
  const { folderId: folderIdStr } = use(params);
  const folderId = parseInt(folderIdStr, 10);

  const [folder, setFolder] = useState<Folder | null>(null);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter & View State
  const [statusFilter, setStatusFilter] = useState<"all" | StatusCategory>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<"index" | "board">("index");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // New Decision Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newlyCreatedId, setNewlyCreatedId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Inline Delete Confirmation State (avoids window.confirm / window.alert)
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deletingFolder, setDeletingFolder] = useState(false);

  const loadFolderData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [fData, dData] = await Promise.all([
        getFolder(folderId),
        getDecisions(folderId),
      ]);
      setFolder(fData);
      setDecisions(dData);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load workspace");
    } finally {
      setLoading(false);
    }
  }, [folderId]);

  useEffect(() => {
    loadFolderData();
  }, [loadFolderData]);

  const handleOpenCreateModal = useCallback(() => {
    setTitle("");
    setError(null);
    setShowCreateModal(true);
  }, []);

  // Keyboard shortcuts: 'N' new decision, '/' focus search, 'Escape' dismiss
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showCreateModal) setShowCreateModal(false);
        if (confirmingDelete) setConfirmingDelete(false);
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.key === "n" || e.key === "N") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        handleOpenCreateModal();
      } else if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showCreateModal, confirmingDelete, handleOpenCreateModal]);

  const handleCreateDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Please specify the decision you are facing.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const initialFaultLines: Record<FaultLineName, number> = {
        Assumptions: 0,
        Evidence: 0,
        "Blind spots": 0,
        Bias: 0,
        "Trade-offs": 0,
        Alternatives: 0,
      };

      const newD = await createDecision({
        title: title.trim(),
        problem_statement: title.trim(),
        status: "draft",
        folder_id: folderId,
        record_type: "decision",
      });

      const withFaultLines: Decision = {
        ...newD,
        fault_lines: initialFaultLines,
      };
      setDecisions((prev) => [withFaultLines, ...prev]);
      setNewlyCreatedId(newD.id);
      setShowCreateModal(false);
      setTitle("");
      router.push(`/decisions/${newD.id}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create decision");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteFolder = async () => {
    setDeletingFolder(true);
    setError(null);
    try {
      await deleteFolder(folderId);
      router.push("/dashboard");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete workspace");
      setConfirmingDelete(false);
    } finally {
      setDeletingFolder(false);
    }
  };

  const counts = useMemo(() => {
    let scrutiny = 0;
    let evidence = 0;
    let decided = 0;
    decisions.forEach((d) => {
      const cat = deriveDecisionStatus(d);
      if (cat === "decided") decided++;
      else if (cat === "evidence") evidence++;
      else scrutiny++;
    });
    return { all: decisions.length, scrutiny, evidence, decided };
  }, [decisions]);

  const filteredDecisions = useMemo(() => {
    return decisions.filter((d) => {
      const cat = deriveDecisionStatus(d);
      const matchesStatus = statusFilter === "all" || cat === statusFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        d.title.toLowerCase().includes(q) ||
        (d.problem_statement && d.problem_statement.toLowerCase().includes(q));
      return matchesStatus && matchesSearch;
    });
  }, [decisions, statusFilter, searchQuery]);

  const boardColumns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filterQuery = (list: Decision[]) =>
      list.filter(
        (d) =>
          !q ||
          d.title.toLowerCase().includes(q) ||
          (d.problem_statement && d.problem_statement.toLowerCase().includes(q))
      );

    return {
      scrutiny: filterQuery(decisions.filter((d) => deriveDecisionStatus(d) === "scrutiny")),
      evidence: filterQuery(decisions.filter((d) => deriveDecisionStatus(d) === "evidence")),
      decided: filterQuery(decisions.filter((d) => deriveDecisionStatus(d) === "decided")),
    };
  }, [decisions, searchQuery]);

  return (
    <AppShell
      activeFolderId={folderId}
      breadcrumbs={[
        { label: folder?.name || "Workspace", href: `/folders/${folderId}` },
      ]}
      onRefresh={loadFolderData}
      maxWidthClass="max-w-[1220px]"
    >
      <div className="space-y-6 font-courier text-[#242019] dark:text-[#F0EAE1]">
        {error && !folder ? (
          <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-[2px] p-6 text-red-700 dark:text-red-300 text-sm flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>{error}</span>
            </div>
            <Link
              href="/dashboard"
              className="text-xs font-bold uppercase tracking-wider px-3.5 py-2 bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] hover:border-[#7A581B] dark:hover:border-[#D4AA50] text-[#242019] dark:text-[#F0EAE1] whitespace-nowrap"
            >
              Back to Workspaces
            </Link>
          </div>
        ) : loading ? (
          <div className="space-y-5 animate-pulse">
            <div className="h-28 bg-[#EDE5D5] dark:bg-[#221F1C] rounded-[2px] border border-[#CFC7B2] dark:border-[#38332C]" />
            <div className="h-12 bg-[#EDE5D5] dark:bg-[#221F1C] rounded-[2px] border border-[#CFC7B2] dark:border-[#38332C]" />
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-24 bg-[#EDE5D5] dark:bg-[#221F1C] rounded-[2px] border border-[#CFC7B2] dark:border-[#38332C]"
                />
              ))}
            </div>
          </div>
        ) : folder ? (
          <>
            {/* A) COMPACT EDITORIAL MASTHEAD (Content immediately above the fold) */}
            <div className="pb-6 border-b border-[#CFC7B2] dark:border-[#38332C]">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
                <div className="space-y-2 max-w-3xl">
                  <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[#7A581B] dark:text-[#D4AA50] tabular-nums">
                    <span>Workspace</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {decisions.length} {decisions.length === 1 ? "Decision" : "Decisions"}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#7D7567] dark:text-[#9A9184] font-normal">
                      Created{" "}
                      {new Date(folder.created_at).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </span>
                  </div>

                  <h1 className="font-newsreader text-4xl sm:text-5xl lg:text-[56px] font-normal leading-[1.02] tracking-tight text-[#242019] dark:text-[#F0EAE1] text-balance">
                    {folder.name}
                  </h1>

                  {folder.description && folder.description.trim() && (
                    <p className="font-newsreader italic text-base sm:text-lg text-[#524B42] dark:text-[#B5AC9D] leading-relaxed max-w-2xl">
                      {folder.description}
                    </p>
                  )}
                </div>

                {/* Primary Action + Safe Inline Delete Confirmation */}
                <div className="flex items-center gap-2.5 shrink-0 self-start lg:self-end">
                  <button
                    type="button"
                    onClick={handleOpenCreateModal}
                    className="dl-btn-ink px-4 py-2.5 bg-[#242019] hover:bg-[#383228] text-[#F4F0E6] border border-[#242019] dark:border-[#D4AA50] dark:bg-[#D4AA50] dark:text-[#181614] dark:hover:bg-[#E5BE64] text-xs font-bold uppercase tracking-[0.1em] rounded-[2px] flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    title="Start challenging a new decision (Shortcut: N)"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New decision</span>
                  </button>

                  {confirmingDelete ? (
                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 rounded-[2px]">
                      <span className="text-[11px] font-bold text-red-700 dark:text-red-300 whitespace-nowrap">
                        Delete?
                      </span>
                      <button
                        type="button"
                        disabled={deletingFolder}
                        onClick={handleDeleteFolder}
                        className="px-2 py-1 text-[11px] font-bold uppercase bg-red-700 text-white hover:bg-red-800 rounded-[2px] cursor-pointer disabled:opacity-50"
                      >
                        {deletingFolder ? "..." : "Yes"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingDelete(false)}
                        className="px-2 py-1 text-[11px] font-bold uppercase text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1] cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(true)}
                      title="Delete workspace"
                      aria-label="Delete workspace"
                      className="dl-btn-vellum p-2.5 text-[#7D7567] hover:text-red-700 dark:hover:text-red-400 hover:border-red-300 dark:hover:border-red-800 bg-[#EDE5D5]/70 dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {error && (
              <div className="p-3 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs rounded-[2px] border border-red-200 dark:border-red-900 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* B) CLEAN FILTER, SEARCH & VIEW TOOLBAR */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Filter Segmented Control */}
              <div
                className="inline-flex items-center p-0.5 bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] overflow-x-auto scrollbar-none"
                role="tablist"
                aria-label="Filter decisions by status"
              >
                {(
                  [
                    { id: "all", label: "All", count: counts.all },
                    { id: "scrutiny", label: "Under scrutiny", count: counts.scrutiny },
                    { id: "evidence", label: "Needs evidence", count: counts.evidence },
                    { id: "decided", label: "Decided", count: counts.decided },
                  ] as const
                ).map((tab) => {
                  const active = statusFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStatusFilter(tab.id)}
                      className={`px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                        active
                          ? "bg-[#242019] text-[#F4F0E6] dark:bg-[#D4AA50] dark:text-[#181614]"
                          : "text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1]"
                      }`}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  );
                })}
              </div>

              {/* Search Input & View Switcher */}
              <div className="flex items-center gap-2.5">
                <div className="relative flex-1 sm:w-64 sm:flex-none">
                  <Search className="w-3.5 h-3.5 text-[#7D7567] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search decisions..."
                    aria-label="Search decisions by title"
                    className="w-full pl-9 pr-9 py-2 text-xs font-courier bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] text-[#242019] dark:text-[#F0EAE1] placeholder-[#7D7567] focus:border-[#7A581B] dark:focus:border-[#D4AA50] focus:outline-none transition-colors"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7D7567] hover:text-[#242019] dark:hover:text-[#F0EAE1] cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <kbd className="hidden sm:inline-block absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-bold bg-[#F4F0E6] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] text-[#7D7567] rounded-[2px] pointer-events-none">
                      /
                    </kbd>
                  )}
                </div>

                <div
                  className="inline-flex p-0.5 bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] shrink-0"
                  role="group"
                  aria-label="Layout view"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode("index")}
                    className={`px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                      viewMode === "index"
                        ? "bg-[#242019] text-[#F4F0E6] dark:bg-[#D4AA50] dark:text-[#181614]"
                        : "text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1]"
                    }`}
                  >
                    <LayoutList className="w-3.5 h-3.5" />
                    <span>Index</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("board")}
                    className={`px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                      viewMode === "board"
                        ? "bg-[#242019] text-[#F4F0E6] dark:bg-[#D4AA50] dark:text-[#181614]"
                        : "text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1]"
                    }`}
                  >
                    <Columns3 className="w-3.5 h-3.5" />
                    <span>Board</span>
                  </button>
                </div>
              </div>
            </div>

            {/* C) BODY: HIGH-CLARITY INDEX OR EDITORIAL BOARD */}
            <div className="w-full">
              {viewMode === "index" ? (
                filteredDecisions.length === 0 ? (
                  <div className="dl-plate bg-[#EDE5D5] dark:bg-[#221F1C] rounded-[2px] border border-dashed border-[#CFC7B2] dark:border-[#38332C] p-12 text-center space-y-4">
                    <p className="font-newsreader italic text-xl text-[#524B42] dark:text-[#B5AC9D]">
                      {decisions.length === 0
                        ? "No decisions in this workspace yet. Bring the one you are about to make."
                        : "No decisions match the active filter."}
                    </p>
                    {decisions.length === 0 ? (
                      <button
                        type="button"
                        onClick={handleOpenCreateModal}
                        className="dl-btn-ink inline-flex items-center gap-2 px-5 py-2.5 bg-[#242019] text-[#F4F0E6] dark:bg-[#D4AA50] dark:text-[#181614] text-xs font-bold uppercase tracking-[0.1em] rounded-[2px] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>New decision</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setStatusFilter("all");
                          setSearchQuery("");
                        }}
                        className="text-xs font-bold uppercase tracking-[0.12em] text-[#7A581B] dark:text-[#D4AA50] underline underline-offset-4 cursor-pointer"
                      >
                        Reset filters
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="dl-plate relative overflow-hidden bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] divide-y divide-[#CFC7B2] dark:divide-[#38332C]">
                    <div className="dl-brass-bar h-[2px] w-full" />
                    {filteredDecisions.map((decision, index) => {
                      const levels = getDecisionFaultLines(decision);
                      const statusCat = deriveDecisionStatus(decision, levels);
                      const statusMeta = getStatusMeta(statusCat);
                      const isNewlyCreated = decision.id === newlyCreatedId;
                      const numStr = String(index + 1).padStart(2, "0");

                      return (
                        <Link
                          key={decision.id}
                          href={`/decisions/${decision.id}`}
                          className={`group dl-index-row flex items-center justify-between gap-4 sm:gap-6 py-4 sm:py-5 px-4 sm:px-6 hover:bg-[#E5DEC9]/70 dark:hover:bg-[#2A2622] transition-colors cursor-pointer ${
                            isNewlyCreated ? "animate-fadeIn" : ""
                          }`}
                        >
                          {/* Number Column */}
                          <span className="font-courier text-xs font-bold tabular-nums text-[#7A581B] dark:text-[#D4AA50] w-6 shrink-0 self-start pt-1">
                            {numStr}
                          </span>

                          {/* Primary Content */}
                          <div className="flex-1 min-w-0 space-y-1.5">
                            {/* Unboxed Metadata Line */}
                            <div className="flex flex-wrap items-center gap-2 text-[11px] font-courier uppercase tracking-[0.1em]">
                              <span className={`font-bold ${statusMeta.textClass}`}>
                                {statusMeta.label}
                              </span>
                              <span aria-hidden="true" className="text-[#CFC7B2] dark:text-[#524B40]">
                                ·
                              </span>
                              <span className="text-[#7D7567] dark:text-[#9A9184] tabular-nums">
                                {new Date(decision.created_at).toLocaleDateString("en-US", {
                                  month: "short",
                                  day: "numeric",
                                  year: "numeric",
                                })}
                              </span>
                            </div>

                            {/* Decision Title */}
                            <h2 className="font-newsreader text-2xl sm:text-[26px] font-normal text-[#242019] dark:text-[#F0EAE1] leading-snug group-hover:text-[#7A581B] dark:group-hover:text-[#D4AA50] transition-colors truncate">
                              {decision.title}
                            </h2>

                            {/* Stage Progress */}
                            <div className="pt-0.5">
                              <ThreeStageBar decision={decision} />
                            </div>
                          </div>

                          {/* Open Action */}
                          <div className="flex items-center gap-1.5 text-[11px] font-courier font-bold uppercase tracking-[0.12em] text-[#524B42] dark:text-[#B5AC9D] group-hover:text-[#7A581B] dark:group-hover:text-[#D4AA50] shrink-0 transition-colors">
                            <span className="hidden sm:inline">Open</span>
                            <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-1" />
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )
              ) : (
                /* BOARD VIEW: Three architectural desk columns */
                <div className="dl-plate grid grid-cols-1 md:grid-cols-3 border border-[#CFC7B2] dark:border-[#38332C] divide-y md:divide-y-0 md:divide-x divide-[#CFC7B2] dark:divide-[#38332C] bg-[#E5DEC9]/75 dark:bg-[#1C1917] rounded-[2px]">
                  {(
                    [
                      {
                        key: "scrutiny",
                        label: "Under scrutiny",
                        items: boardColumns.scrutiny,
                        headerClass: "text-[#7A581B] dark:text-[#D4AA50]",
                        barClass: "bg-[#B58732] dark:bg-[#D4AA50]",
                        cardTopClass: "border-t-[#7A581B] dark:border-t-[#D4AA50]",
                      },
                      {
                        key: "evidence",
                        label: "Needs evidence",
                        items: boardColumns.evidence,
                        headerClass: "text-[#8F2D2D] dark:text-[#E57373]",
                        barClass: "bg-[#8F2D2D] dark:bg-[#E57373]",
                        cardTopClass: "border-t-[#8F2D2D] dark:border-t-[#E57373]",
                      },
                      {
                        key: "decided",
                        label: "Decided",
                        items: boardColumns.decided,
                        headerClass: "text-[#255C41] dark:text-[#68B58A]",
                        barClass: "bg-[#255C41] dark:bg-[#68B58A]",
                        cardTopClass: "border-t-[#255C41] dark:border-t-[#68B58A]",
                      },
                    ] as const
                  ).map((col) => (
                    <div key={col.key} className="relative p-4 sm:p-5 space-y-4">
                      <div className={`h-[3px] -mx-4 sm:-mx-5 -mt-4 sm:-mt-5 mb-3 ${col.barClass}`} />
                      <div className="flex items-center justify-between pb-2.5 border-b border-[#C9BFA6] dark:border-[#3B352D]">
                        <span
                          className={`font-courier text-[11px] font-bold uppercase tracking-[0.14em] ${col.headerClass}`}
                        >
                          {col.label}
                        </span>
                        <span
                          className={`font-courier text-xs font-bold tabular-nums ${col.headerClass}`}
                        >
                          {col.items.length}
                        </span>
                      </div>

                      {col.items.length === 0 ? (
                        <p className="font-newsreader italic text-sm text-[#7A7163] py-8 text-center">
                          No decisions in this stage.
                        </p>
                      ) : (
                        <div className="space-y-5 pb-2">
                          {col.items.map((d, dIdx) => (
                            <DossierTiltCard key={d.id} maxTiltDeg={3}>
                              <Link
                                href={`/decisions/${d.id}`}
                                className={`group dl-dossier-card dl-folio-stack block p-4 border border-[#CFC7B2] dark:border-[#38332C] border-t-2 ${col.cardTopClass} hover:border-[#7A581B] dark:hover:border-[#D4AA50] bg-[#EDE5D5] dark:bg-[#221F1C] rounded-[2px] cursor-pointer`}
                              >
                                <div className="flex items-start justify-between gap-2 mb-2">
                                  <span className="font-courier text-[10px] font-bold uppercase tracking-[0.12em] text-[#7D7567] dark:text-[#9E9486] tabular-nums">
                                    FOLIO #{String(dIdx + 1).padStart(2, "0")}
                                  </span>
                                </div>
                                <h3 className="font-newsreader text-[20px] font-normal leading-snug line-clamp-2 text-[#242019] dark:text-[#F0EAE1] group-hover:text-[#7A581B] dark:group-hover:text-[#D4AA50] mb-3 transition-colors">
                                  {d.title}
                                </h3>
                                <ThreeStageBar decision={d} />
                                <div className="pt-3 mt-3 border-t border-[#D6CCB4] dark:border-[#3B352D] flex items-center justify-between text-[11px] font-courier font-bold uppercase tracking-[0.1em]">
                                  <span className="text-[#7A7163] dark:text-[#9E9486] tabular-nums">
                                    {new Date(d.created_at).toLocaleDateString("en-US", {
                                      month: "short",
                                      day: "numeric",
                                    })}
                                  </span>
                                  <span className={`${col.headerClass} inline-flex items-center gap-1`}>
                                    <span>Open</span>
                                    <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-1" />
                                  </span>
                                </div>
                              </Link>
                            </DossierTiltCard>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : null}

        {/* NEW DECISION MODAL */}
        {showCreateModal && (
          <ModalPortal>
            <div
              className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 font-courier"
              onClick={(e) => {
                if (e.target === e.currentTarget) setShowCreateModal(false);
              }}
            >
              <div className="dl-rise bg-[#EDE5D5] dark:bg-[#221F1C] rounded-[2px] shadow-2xl border border-[#CFC7B2] border-t-2 border-t-[#7A581B] dark:border-[#38332C] dark:border-t-[#D4AA50] max-w-lg w-full p-6 text-[#242019] dark:text-[#F0EAE1]">
                <div className="flex items-center justify-between pb-3.5 border-b border-[#CFC7B2] dark:border-[#38332C] mb-5">
                  <div>
                    <span className="font-courier text-[11px] font-bold text-[#7A581B] dark:text-[#D4AA50] uppercase tracking-[0.14em] block mb-0.5">
                      New Decision
                    </span>
                    <h3 className="font-newsreader text-2xl font-normal text-[#242019] dark:text-[#F0EAE1]">
                      What decision are you facing?
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="text-[#7D7567] hover:text-[#242019] dark:hover:text-[#F0EAE1] transition p-1 cursor-pointer"
                    aria-label="Close dialog"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {error && (
                  <div className="mb-4 p-3 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs rounded-[2px] border border-red-200 dark:border-red-900 flex items-center gap-2 font-courier">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleCreateDecision} className="space-y-4 font-courier">
                  <div>
                    <label className="block text-[11px] font-bold text-[#242019] dark:text-[#F0EAE1] uppercase tracking-[0.12em] mb-1.5">
                      Decision question or dilemma <span className="text-red-600">*</span>
                    </label>
                    <textarea
                      required
                      autoFocus
                      rows={3}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Should we migrate our production infrastructure to the cloud?"
                      className="w-full px-3.5 py-2.5 text-base font-newsreader bg-[#F4F0E6] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] text-[#242019] dark:text-[#F0EAE1] placeholder-[#7D7567] focus:border-[#7A581B] dark:focus:border-[#D4AA50] focus:outline-none transition-colors"
                    />
                    <p className="mt-1.5 text-xs text-[#7D7567] dark:text-[#9A9184]">
                      Sets your core problem statement and frames deliberation.
                    </p>
                  </div>

                  <div className="pt-3.5 flex items-center justify-end gap-3 border-t border-[#CFC7B2] dark:border-[#38332C]">
                    <button
                      type="button"
                      onClick={() => setShowCreateModal(false)}
                      className="px-4 py-2 text-xs font-bold uppercase tracking-[0.1em] text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1] transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="dl-btn-ink px-5 py-2.5 text-xs font-bold uppercase tracking-[0.1em] rounded-[2px] flex items-center gap-1.5 disabled:opacity-50 bg-[#242019] hover:bg-[#383228] text-[#F4F0E6] border border-[#242019] dark:border-[#D4AA50] dark:bg-[#D4AA50] dark:text-[#181614] dark:hover:bg-[#E5BE64] cursor-pointer"
                    >
                      {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{isSubmitting ? "Creating..." : "Start deliberation"}</span>
                      {!isSubmitting && <ArrowRight className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </ModalPortal>
        )}
      </div>
    </AppShell>
  );
}
