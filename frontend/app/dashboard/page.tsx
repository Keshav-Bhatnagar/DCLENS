"use client";

import { useEffect, useState, useCallback, useMemo, useRef, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import ModalPortal from "@/components/ModalPortal";
import DossierTiltCard from "@/components/DossierTiltCard";
import {
  getFolders,
  getDecisions,
  createFolder,
  createDecision,
  Folder,
  Decision,
  User,
  getMe,
} from "@/lib/api";
import {
  Search,
  X,
  Plus,
  Compass,
  ArrowRight,
  ArrowUpDown,
} from "lucide-react";

type WorkspaceFilter = "all" | "scrutiny" | "decided";
type WorkspaceSort = "decisions" | "alpha";

function ActionParamWatcher({
  onOpenNewFolder,
  onOpenChallenge,
}: {
  onOpenNewFolder: () => void;
  onOpenChallenge: (prefillTitle?: string) => void;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const callbacksRef = useRef({ onOpenNewFolder, onOpenChallenge });
  callbacksRef.current = { onOpenNewFolder, onOpenChallenge };

  useEffect(() => {
    if (!searchParams) return;
    const action = searchParams.get("action");
    const challenge = searchParams.get("challenge");
    const prefillTitle = searchParams.get("title") || undefined;
    if (action !== "new-workspace" && action !== "new" && challenge !== "true") {
      return;
    }

    if (action === "new-workspace") {
      callbacksRef.current.onOpenNewFolder();
    } else {
      callbacksRef.current.onOpenChallenge(prefillTitle);
    }

    const params = new URLSearchParams(searchParams.toString());
    params.delete("action");
    params.delete("challenge");
    params.delete("title");
    const query = params.toString();
    router.replace(query ? `/dashboard?${query}` : "/dashboard", { scroll: false });
  }, [searchParams, router]);

  return null;
}

export default function DashboardPage() {
  const router = useRouter();

  // Core Data
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Search, Filter & Sort
  const [searchQuery, setSearchQuery] = useState("");
  const [workspaceFilter, setWorkspaceFilter] = useState<WorkspaceFilter>("all");
  const [workspaceSort, setWorkspaceSort] = useState<WorkspaceSort>("decisions");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Modals
  const [showCreateFolderModal, setShowCreateFolderModal] = useState(false);
  const [showChallengeModal, setShowChallengeModal] = useState(false);

  // Forms
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderDesc, setNewFolderDesc] = useState("");
  const [newFolderDomain, setNewFolderDomain] = useState("AUTO");
  const [folderSubmitting, setFolderSubmitting] = useState(false);

  const [challengeTitle, setChallengeTitle] = useState("");
  const [challengeFolderId, setChallengeFolderId] = useState<number | "">("");
  const [challengeSubmitting, setChallengeSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const user = await getMe();
      setCurrentUser(user);
      if (user) {
        const [folderData, decisionData] = await Promise.all([
          getFolders().catch(() => []),
          getDecisions().catch(() => []),
        ]);
        setFolders(folderData);
        setDecisions(decisionData);
        if (folderData.length > 0) {
          setChallengeFolderId((prev) => (prev === "" ? folderData[0].id : prev));
        }
      } else {
        setFolders([]);
        setDecisions([]);
      }
    } catch {
      setCurrentUser(null);
      setFolders([]);
      setDecisions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Keyboard shortcuts: '/' focuses search, Escape closes modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (showCreateFolderModal || showChallengeModal)) {
        setShowCreateFolderModal(false);
        setShowChallengeModal(false);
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
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showCreateFolderModal, showChallengeModal]);

  // Handle Create Workspace
  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setFolderSubmitting(true);
    setError(null);
    try {
      const created = await createFolder({
        name: newFolderName.trim(),
        description: newFolderDesc.trim(),
        domain: newFolderDomain !== "AUTO" ? newFolderDomain : undefined,
      });
      setShowCreateFolderModal(false);
      setNewFolderName("");
      setNewFolderDesc("");
      setNewFolderDomain("AUTO");
      await loadData();
      router.push(`/folders/${created.id}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create workspace");
    } finally {
      setFolderSubmitting(false);
    }
  };

  // Handle Create Decision (routes into workspace)
  const handleChallengeDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeTitle.trim()) return;
    setChallengeSubmitting(true);
    setError(null);
    try {
      let targetFolderId = challengeFolderId;
      if (!targetFolderId && folders.length > 0) {
        targetFolderId = folders[0].id;
      }
      if (!targetFolderId) {
        const defaultFolder = await createFolder({
          name: "General Decisions",
          description: "Default workspace",
        });
        targetFolderId = defaultFolder.id;
      }

      const created = await createDecision({
        folder_id: Number(targetFolderId),
        title: challengeTitle.trim(),
        problem_statement: challengeTitle.trim(),
        status: "evaluating",
        record_type: "decision",
      });

      setShowChallengeModal(false);
      setChallengeTitle("");
      await loadData();
      router.push(`/decisions/${created.id}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create decision");
    } finally {
      setChallengeSubmitting(false);
    }
  };

  // Helper to resolve decision status
  const resolveStatus = (
    d: Decision
  ): "UNDER_SCRUTINY" | "NEEDS_EVIDENCE" | "READY_TO_DECIDE" | "DECIDED" => {
    const rawGaps = d.gaps as { gaps?: unknown[] } | undefined;
    const gapCount = Array.isArray(rawGaps?.gaps) ? rawGaps.gaps.length : 0;
    if (d.status === "decided") return "DECIDED";
    if (d.status === "conditional") return "NEEDS_EVIDENCE";
    if (d.status === "evaluating" && gapCount > 0) return "NEEDS_EVIDENCE";
    if (d.status === "evaluating") return "UNDER_SCRUTINY";
    if (d.status === "ready") return "READY_TO_DECIDE";
    return "UNDER_SCRUTINY";
  };

  // Metrics
  const activeFoldersCount = folders.length;
  const activeDecisionsCount = decisions.length;
  const underScrutinyCount = decisions.filter(
    (d) => resolveStatus(d) === "UNDER_SCRUTINY"
  ).length;
  const decidedCount = decisions.filter(
    (d) => resolveStatus(d) === "DECIDED"
  ).length;
  const resolutionPercent =
    activeDecisionsCount > 0
      ? Math.round((decidedCount / activeDecisionsCount) * 100)
      : 0;

  // Map decisions by folder once for clean filtering & sorting
  const decisionsByFolder = useMemo(() => {
    const map = new Map<number, Decision[]>();
    for (const d of decisions) {
      const existing = map.get(d.folder_id);
      if (existing) {
        existing.push(d);
      } else {
        map.set(d.folder_id, [d]);
      }
    }
    return map;
  }, [decisions]);

  const folderNameById = useMemo(() => {
    const map = new Map<number, string>();
    folders.forEach((f) => map.set(f.id, f.name));
    return map;
  }, [folders]);

  // Quick-resume strip: up to 3 most recently updated active deliberations
  const recentActiveDecisions = useMemo(() => {
    return [...decisions]
      .filter((d) => d.status !== "decided")
      .sort(
        (a, b) =>
          new Date(b.updated_at || b.created_at).getTime() -
          new Date(a.updated_at || a.created_at).getTime()
      )
      .slice(0, 3);
  }, [decisions]);

  // Filtered & sorted workspaces
  const filteredFolders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = folders.filter((f) => {
      const matchesSearch =
        !q ||
        f.name.toLowerCase().includes(q) ||
        (f.description && f.description.toLowerCase().includes(q));
      if (!matchesSearch) return false;

      if (workspaceFilter === "all") return true;
      const wsDecisions = decisionsByFolder.get(f.id) || [];
      if (workspaceFilter === "scrutiny") {
        return wsDecisions.some((d) => d.status !== "decided");
      }
      if (workspaceFilter === "decided") {
        return wsDecisions.some((d) => d.status === "decided");
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (workspaceSort === "alpha") {
        return a.name.localeCompare(b.name);
      }
      const countA = (decisionsByFolder.get(a.id) || []).length;
      const countB = (decisionsByFolder.get(b.id) || []).length;
      return countB - countA || a.name.localeCompare(b.name);
    });
  }, [folders, decisionsByFolder, searchQuery, workspaceFilter, workspaceSort]);

  const openQuickChallengeForFolder = (folderId: number) => {
    setChallengeFolderId(folderId);
    setShowChallengeModal(true);
  };

  return (
    <AppShell onRefresh={loadData}>
      <Suspense fallback={null}>
        <ActionParamWatcher
          onOpenNewFolder={() => setShowCreateFolderModal(true)}
          onOpenChallenge={(prefillTitle) => {
            if (prefillTitle) setChallengeTitle(prefillTitle);
            setShowChallengeModal(true);
          }}
        />
      </Suspense>

      {loading ? (
        /* Loading Skeleton */
        <div className="space-y-8 font-courier animate-pulse">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#CFC7B2] dark:border-[#38332C] pb-5">
            <div className="space-y-2">
              <div className="h-9 w-48 bg-[#EDE7D6] dark:bg-[#221F1C] rounded-[2px]" />
              <div className="h-4 w-72 bg-[#EDE7D6] dark:bg-[#221F1C] rounded-[2px]" />
            </div>
            <div className="flex items-center gap-2.5">
              <div className="h-10 w-36 bg-[#EDE7D6] dark:bg-[#221F1C] rounded-[2px]" />
              <div className="h-10 w-44 bg-[#EDE7D6] dark:bg-[#221F1C] rounded-[2px]" />
            </div>
          </div>
          <div className="h-24 bg-[#EDE7D6] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px]" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-56 bg-[#EDE7D6] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px]"
              />
            ))}
          </div>
        </div>
      ) : !currentUser ? (
        /* Unauthenticated State */
        <div className="dl-dossier-card bg-[#EDE7D6] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] border-t-2 border-t-[#7A581B] dark:border-t-[#D4AA50] rounded-[2px] p-8 sm:p-12 text-center max-w-[540px] mx-auto my-12 font-courier">
          <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#7A581B] dark:text-[#D4AA50] block mb-2">
            ARCHIVAL ACCESS REQUIRED
          </span>
          <h2 className="font-newsreader text-3xl font-normal text-[#242019] dark:text-[#F0EAE1] mb-2 tracking-tight">
            Sign in to your archive
          </h2>
          <p className="text-sm text-[#4A433B] dark:text-[#B5AC9D] leading-relaxed max-w-sm mx-auto mb-6">
            Access your strategic workspaces, decision records, and evidence trails.
          </p>
          <Link
            href="/auth"
            className="dl-btn-ink inline-flex items-center gap-2 px-6 py-3 bg-[#242019] hover:bg-[#383228] text-[#F4F0E6] border border-[#242019] dark:border-[#D4AA50] dark:bg-[#D4AA50] dark:text-[#181614] dark:hover:bg-[#E5BE64] text-xs font-bold uppercase tracking-[0.12em] whitespace-nowrap"
          >
            <span>Sign in to DecisionLens</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      ) : (
        <div className="space-y-8 font-courier text-[#242019] dark:text-[#F0EAE1]">
          {/* HEADER: Workspaces */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#CFC7B2] dark:border-[#38332C] pb-5">
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#7A581B] dark:text-[#D4AA50] block">
                ARCHIVE INDEX
              </span>
              <h1 className="font-newsreader text-3xl sm:text-[42px] font-normal tracking-tight leading-none text-[#242019] dark:text-[#F0EAE1]">
                Workspaces
              </h1>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowCreateFolderModal(true)}
                className="dl-btn-vellum px-4 py-2.5 bg-[#EDE7D6]/70 hover:bg-[#EDE7D6] text-[#242019] border border-[#CFC7B2] hover:border-[#242019] dark:border-[#38332C] dark:bg-[#221F1C]/70 dark:text-[#F0EAE1] dark:hover:border-[#D4AA50] dark:hover:bg-[#221F1C] text-xs font-bold uppercase tracking-[0.1em] rounded-[2px] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New workspace</span>
              </button>
              <button
                type="button"
                onClick={() => setShowChallengeModal(true)}
                className="dl-btn-ink group px-4 py-2.5 bg-[#242019] hover:bg-[#383228] text-[#F4F0E6] border border-[#242019] dark:border-[#D4AA50] dark:bg-[#D4AA50] dark:text-[#181614] dark:hover:bg-[#E5BE64] text-xs font-bold uppercase tracking-[0.1em] rounded-[2px] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Challenge a decision</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
              </button>
            </div>
          </div>

          {/* EDITORIAL LEDGER METRICS BAR */}
          {activeFoldersCount > 0 && (
            <div className="dl-plate relative overflow-hidden bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px]">
              <div className="dl-brass-bar absolute top-0 inset-x-0 h-[2px] z-10 pointer-events-none" />
              <div className="py-5 px-6 grid grid-cols-2 sm:grid-cols-4 gap-y-5 divide-y sm:divide-y-0 sm:divide-x divide-[#CFC7B2] dark:divide-[#38332C]">
                <div className="sm:pr-6">
                  <div className="font-newsreader text-[36px] font-normal tabular-nums text-[#242019] dark:text-[#F0EAE1] leading-none">
                    {activeFoldersCount}
                  </div>
                  <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#524B42] dark:text-[#B5AC9D] mt-2">
                    Workspaces
                  </div>
                </div>

                <div className="sm:px-6">
                  <div className="font-newsreader text-[36px] font-normal tabular-nums text-[#242019] dark:text-[#F0EAE1] leading-none">
                    {activeDecisionsCount}
                  </div>
                  <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#524B42] dark:text-[#B5AC9D] mt-2">
                    Total Decisions
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setWorkspaceFilter(
                      workspaceFilter === "scrutiny" ? "all" : "scrutiny"
                    )
                  }
                  className="text-left pt-4 sm:pt-0 sm:px-6 cursor-pointer group"
                >
                  <div className="font-newsreader text-[36px] font-normal tabular-nums text-[#7A581B] dark:text-[#D4AA50] leading-none">
                    {underScrutinyCount}
                  </div>
                  <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#7A581B] dark:text-[#D4AA50] mt-2 group-hover:underline underline-offset-4">
                    Under Scrutiny
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setWorkspaceFilter(
                      workspaceFilter === "decided" ? "all" : "decided"
                    )
                  }
                  className="text-left pt-4 sm:pt-0 sm:pl-6 cursor-pointer group"
                >
                  <div className="flex items-baseline gap-2.5">
                    <div className="font-newsreader text-[36px] font-normal tabular-nums text-[#255C41] dark:text-[#68B58A] leading-none">
                      {decidedCount}
                    </div>
                    {activeDecisionsCount > 0 && (
                      <span className="text-[11px] font-bold uppercase tracking-[0.1em] tabular-nums text-[#7A581B] dark:text-[#D4AA50]">
                        {resolutionPercent}% resolved
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#524B42] dark:text-[#B5AC9D] mt-2 group-hover:underline underline-offset-4">
                    Decided
                  </div>
                </button>
              </div>

              {/* Brass Archive Resolution Progress Hairline */}
              <div
                className="h-[3px] w-full bg-[#E0D6C0] dark:bg-[#181614]"
                title={`${resolutionPercent}% of archived decisions resolved`}
              >
                <div
                  className="h-full dl-brass-bar transition-all duration-500 ease-out"
                  style={{ width: `${resolutionPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* QUICK-RESUME STRIP: Jump directly into active scrutiny */}
          {recentActiveDecisions.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#524B42] dark:text-[#B5AC9D]">
                  Continue scrutiny
                </span>
                <Link
                  href="/portfolio"
                  className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#7A581B] dark:text-[#D4AA50] hover:underline underline-offset-4 whitespace-nowrap"
                >
                  Open 3D desk →
                </Link>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {recentActiveDecisions.map((d) => (
                  <DossierTiltCard key={d.id} maxTiltDeg={3}>
                    <Link
                      href={`/decisions/${d.id}`}
                      className="group dl-dossier-card bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] border-t-2 border-t-[#7A581B] dark:border-t-[#D4AA50] hover:border-[#7A581B] dark:hover:border-[#D4AA50] rounded-[2px] px-4 py-4 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <span className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#7A581B] dark:text-[#D4AA50] block truncate">
                          {folderNameById.get(d.folder_id) || "Workspace"} ·{" "}
                          {d.status === "draft" ? "Needs evidence" : "Under scrutiny"}
                        </span>
                        <p className="font-newsreader text-[18px] leading-snug text-[#242019] dark:text-[#F0EAE1] group-hover:text-[#7A581B] dark:group-hover:text-[#D4AA50] transition-colors truncate">
                          {d.title}
                        </p>
                      </div>
                      <ArrowRight className="w-4 h-4 shrink-0 text-[#7A581B] dark:text-[#D4AA50] transition-transform duration-150 group-hover:translate-x-1" />
                    </Link>
                  </DossierTiltCard>
                ))}
              </div>
            </div>
          )}

          {/* SEARCH, ARCHIVAL FILTER TABS & WORKSPACES CATALOG */}
          {activeFoldersCount > 0 ? (
            <div className="space-y-6">
              {/* Search, Filter & Sort Toolbar */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#7D7567] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter workspaces..."
                    aria-label="Filter workspaces"
                    className="w-full pl-10 pr-10 py-2.5 text-sm bg-[#EDE7D6] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] text-[#242019] dark:text-[#F0EAE1] placeholder-[#7D7567] focus:border-[#7A581B] dark:focus:border-[#D4AA50] focus:outline-none transition-colors"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear workspace search"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7D7567] hover:text-[#242019] dark:hover:text-[#F0EAE1] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <kbd className="hidden sm:inline-block absolute right-3 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-bold bg-[#F4F0E6] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] text-[#7D7567] rounded-[2px] pointer-events-none">
                      /
                    </kbd>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {/* Crisp Square Archival Filter Tabs */}
                  <div
                    role="tablist"
                    aria-label="Filter workspaces by status"
                    className="inline-flex p-0.5 bg-[#EDE7D6] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] text-[11px] font-bold uppercase tracking-[0.1em]"
                  >
                    {(
                      [
                        { id: "all", label: "All" },
                        { id: "scrutiny", label: "In Scrutiny" },
                        { id: "decided", label: "Decided" },
                      ] as { id: WorkspaceFilter; label: string }[]
                    ).map((tab) => {
                      const active = workspaceFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setWorkspaceFilter(tab.id)}
                          className={`px-3 py-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? "bg-[#242019] text-[#F4F0E6] dark:bg-[#D4AA50] dark:text-[#181614]"
                              : "text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1]"
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Sort Toggle */}
                  <button
                    type="button"
                    onClick={() =>
                      setWorkspaceSort((prev) =>
                        prev === "decisions" ? "alpha" : "decisions"
                      )
                    }
                    className="dl-btn-vellum inline-flex items-center gap-1.5 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.1em] bg-[#EDE7D6] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1] hover:border-[#7A581B] dark:hover:border-[#D4AA50] rounded-[2px] cursor-pointer whitespace-nowrap"
                    title="Toggle workspace ordering"
                  >
                    <ArrowUpDown className="w-3.5 h-3.5 text-[#7A581B] dark:text-[#D4AA50]" />
                    <span>{workspaceSort === "decisions" ? "Most active" : "A–Z"}</span>
                  </button>

                  <div className="text-xs uppercase tracking-[0.1em] tabular-nums text-[#524B42] dark:text-[#B5AC9D] pl-1">
                    <strong className="text-[#242019] dark:text-[#F0EAE1]">
                      {filteredFolders.length}
                    </strong>{" "}
                    / {folders.length}
                  </div>
                </div>
              </div>

              {/* Workspaces Grid */}
              {filteredFolders.length === 0 ? (
                <div className="bg-[#EDE7D6] dark:bg-[#221F1C] border border-dashed border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] p-10 text-center space-y-3">
                  <p className="text-[#524B42] dark:text-[#B5AC9D] text-sm">
                    No workspaces match the current filter
                    {searchQuery ? ` for "${searchQuery}"` : ""}.
                  </p>
                  {(searchQuery || workspaceFilter !== "all") && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setWorkspaceFilter("all");
                      }}
                      className="text-xs font-bold uppercase tracking-[0.12em] text-[#7A581B] dark:text-[#D4AA50] underline underline-offset-4 cursor-pointer"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-9 pt-3">
                  {filteredFolders.map((f, idx) => {
                    const workspaceDecisions = decisionsByFolder.get(f.id) || [];
                    const count = workspaceDecisions.length;
                    const resolvedCount = workspaceDecisions.filter(
                      (d) => d.status === "decided"
                    ).length;
                    const wsProgress =
                      count > 0 ? Math.round((resolvedCount / count) * 100) : 0;
                    const isAllResolved = count > 0 && resolvedCount === count;
                    const folioCode = `WS-${String(idx + 1).padStart(2, "0")}`;

                    return (
                      <DossierTiltCard key={f.id} maxTiltDeg={3} className="h-full pt-5">
                        <div className="relative h-full">
                          {/* Physical Archival Manila Folder Top-Left Index Tab */}
                          <div
                            aria-hidden="true"
                            className="absolute -top-[23px] left-0 h-[24px] px-3 flex items-center gap-1.5 bg-[#E5DEC9] dark:bg-[#282420] border border-b-0 border-[#CFC7B2] dark:border-[#38332C] border-t-2 border-t-[#7A581B] dark:border-t-[#D4AA50] rounded-t-[2px] text-[10px] font-bold uppercase tracking-[0.14em] text-[#7A581B] dark:text-[#D4AA50] tabular-nums"
                          >
                            <span>{folioCode}</span>
                          </div>

                          <Link
                            href={`/folders/${f.id}`}
                            className="group h-full dl-dossier-card dl-folio-stack bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] hover:border-[#7A581B] dark:hover:border-[#D4AA50] rounded-[2px] rounded-tl-none p-6 flex flex-col justify-between focus:outline-none"
                          >
                            <div className="space-y-3.5">
                              <div className="flex items-start justify-between gap-3">
                                <div className="space-y-1.5 min-w-0">
                                  <div className="text-[11px] uppercase tracking-[0.12em] font-bold tabular-nums text-[#7A581B] dark:text-[#D4AA50]">
                                    {count} {count === 1 ? "DECISION" : "DECISIONS"}
                                    {resolvedCount > 0 ? ` · ${resolvedCount} DECIDED` : ""}
                                  </div>

                                  <h2 className="font-newsreader text-2xl font-normal text-[#242019] dark:text-[#F0EAE1] group-hover:text-[#7A581B] dark:group-hover:text-[#D4AA50] transition-colors leading-snug">
                                    {f.name}
                                  </h2>
                                </div>

                                {count > 0 && (
                                  <span
                                    title={isAllResolved ? "All decisions resolved" : `${wsProgress}% resolved`}
                                    className={`text-[10.5px] font-bold uppercase tracking-[0.1em] tabular-nums shrink-0 pt-0.5 ${
                                      isAllResolved
                                        ? "text-[#255C41] dark:text-[#68B58A]"
                                        : "text-[#7A581B] dark:text-[#D4AA50]"
                                    }`}
                                  >
                                    {wsProgress}%
                                  </span>
                                )}
                              </div>

                              <p className="text-[13.5px] text-[#524B42] dark:text-[#B5AC9D] line-clamp-2 leading-relaxed">
                                {f.description || "Strategic decision workspace."}
                              </p>

                              {/* Preview of recent decisions inside this workspace */}
                              {workspaceDecisions.length > 0 ? (
                                <div className="pt-3.5 border-t border-[#D6CCB4] dark:border-[#3B352D] space-y-2">
                                  <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#6B6256] dark:text-[#9E9486] block">
                                    Recent dossiers
                                  </span>
                                  <div className="space-y-1.5">
                                    {workspaceDecisions.slice(0, 3).map((d) => (
                                      <button
                                        key={d.id}
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          e.preventDefault();
                                          router.push(`/decisions/${d.id}`);
                                        }}
                                        className="w-full text-left flex items-center justify-between gap-3 text-[13px] text-[#201C16] dark:text-[#F3EDE3] hover:text-[#7A581B] dark:hover:text-[#D4AA50] transition-colors py-0.5 cursor-pointer group/item"
                                        title={`Open decision: ${d.title}`}
                                      >
                                        <span className="truncate group-hover/item:underline">
                                          • {d.title}
                                        </span>
                                        <span
                                          className={`text-[10.5px] uppercase tracking-[0.08em] font-bold shrink-0 ${
                                            d.status === "decided"
                                              ? "text-[#255C41] dark:text-[#68B58A]"
                                              : "text-[#7A581B] dark:text-[#D4AA50]"
                                          }`}
                                        >
                                          {d.status === "draft"
                                            ? "Draft"
                                            : d.status === "decided"
                                              ? "Decided"
                                              : "Scrutiny"}
                                        </span>
                                      </button>
                                    ))}
                                  </div>
                                  {workspaceDecisions.length > 3 && (
                                    <span className="text-xs text-[#7A7163] block pt-0.5 tabular-nums">
                                      +{workspaceDecisions.length - 3} more
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <div className="pt-3.5 border-t border-[#D6CCB4] dark:border-[#3B352D] text-xs text-[#7A7163] italic">
                                  No decisions recorded yet
                                </div>
                              )}
                            </div>

                            <div className="mt-5 space-y-3">
                              {/* Per-Workspace Segmented Brass Resolution Meter */}
                              {count > 0 && (
                                <div className="flex items-center gap-1" title={`${resolvedCount} of ${count} decided`}>
                                  {workspaceDecisions.slice(0, 8).map((d) => (
                                    <span
                                      key={d.id}
                                      className={`h-[4px] flex-1 rounded-[1px] ${
                                        d.status === "decided"
                                          ? "bg-[#255C41] dark:bg-[#68B58A]"
                                          : d.status === "draft"
                                            ? "bg-[#C9BFA6] dark:bg-[#3B352D]"
                                            : "bg-[#B58732] dark:bg-[#D4AA50]"
                                      }`}
                                    />
                                  ))}
                                </div>
                              )}

                              <div className="pt-3 border-t border-[#D6CCB4] dark:border-[#3B352D] text-xs uppercase tracking-[0.12em] font-bold flex items-center justify-between gap-2">
                                <span className="text-[#524A3F] dark:text-[#D4AA50] group-hover:text-[#201C16] dark:group-hover:text-[#E8C268] inline-flex items-center gap-1.5 transition-colors">
                                  <span>Open workspace</span>
                                  <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-1" />
                                </span>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    openQuickChallengeForFolder(f.id);
                                  }}
                                  className="dl-btn-vellum px-2.5 py-1 text-[10.5px] uppercase tracking-[0.1em] border border-[#C9BFA6] dark:border-[#443C33] bg-[#F2ECE0] dark:bg-[#191613] text-[#201C16] dark:text-[#D4AA50] hover:border-[#7A581B] hover:text-[#7A581B] dark:hover:border-[#D4AA50] rounded-[2px] cursor-pointer whitespace-nowrap"
                                  title={`Challenge a new decision inside ${f.name}`}
                                >
                                  + Challenge
                                </button>
                              </div>
                            </div>
                          </Link>
                        </div>
                      </DossierTiltCard>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            /* Empty State */
            <div className="dl-dossier-card bg-[#EDE7D6] dark:bg-[#221F1C] border border-dashed border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] p-12 text-center max-w-[560px] mx-auto my-8">
              <Compass className="w-10 h-10 text-[#7A581B] dark:text-[#D4AA50] mx-auto mb-4 stroke-[1.5]" />
              <h2 className="font-newsreader text-3xl font-normal text-[#242019] dark:text-[#F0EAE1] mb-2">
                No workspaces yet
              </h2>
              <p className="text-sm text-[#4A433B] dark:text-[#B5AC9D] max-w-sm mx-auto mb-6 leading-relaxed">
                Create your first workspace to organize strategic deliberations, test assumptions, and track decision records.
              </p>
              <button
                type="button"
                onClick={() => setShowCreateFolderModal(true)}
                className="dl-btn-ink inline-flex items-center gap-2 px-6 py-3 bg-[#242019] hover:bg-[#383228] text-[#F4F0E6] border border-[#242019] dark:border-[#D4AA50] dark:bg-[#D4AA50] dark:text-[#181614] dark:hover:bg-[#E5BE64] rounded-[2px] text-xs font-bold uppercase tracking-[0.12em] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Workspace</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* MODAL: CREATE WORKSPACE */}
      {showCreateFolderModal && (
        <ModalPortal>
          <div
            onClick={() => setShowCreateFolderModal(false)}
            className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 font-courier"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="dl-rise bg-[#EDE7D6] dark:bg-[#221F1C] rounded-[2px] border border-[#CFC7B2] border-t-2 border-t-[#7A581B] dark:border-[#38332C] dark:border-t-[#D4AA50] max-w-md w-full p-6 relative shadow-2xl text-[#242019] dark:text-[#F0EAE1]"
            >
              <div className="flex items-center justify-between pb-3.5 border-b border-[#CFC7B2] dark:border-[#38332C] mb-5">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#7A581B] dark:text-[#D4AA50] block mb-0.5">
                    WORKSPACE ARCHIVE
                  </span>
                  <h3 className="font-newsreader text-2xl font-normal text-[#242019] dark:text-[#F0EAE1]">
                    New workspace
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateFolderModal(false)}
                  aria-label="Close dialog"
                  className="text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1] p-1 rounded-[2px] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {error && (
                <div className="mb-4 p-3 rounded-[2px] bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs">
                  {error}
                </div>
              )}

              <form onSubmit={handleCreateFolder} className="space-y-4 text-xs">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#242019] dark:text-[#F0EAE1] mb-1.5">
                    Workspace name <span className="text-red-500">*</span>
                  </label>
                  <input
                    autoFocus
                    type="text"
                    required
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="e.g. Infrastructure, Leadership, Product Strategy"
                    className="w-full px-3 py-2.5 text-sm bg-[#F4F0E6] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] text-[#242019] dark:text-[#F0EAE1] placeholder-[#7D7567] focus:border-[#7A581B] dark:focus:border-[#D4AA50] focus:outline-none transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#242019] dark:text-[#F0EAE1] mb-1.5">
                    Decision domain / focus
                  </label>
                  <select
                    value={newFolderDomain}
                    onChange={(e) => setNewFolderDomain(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm bg-[#F4F0E6] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] text-[#242019] dark:text-[#F0EAE1] focus:border-[#7A581B] dark:focus:border-[#D4AA50] focus:outline-none transition-colors cursor-pointer"
                  >
                    <option value="AUTO">Auto-detect from content (Recommended)</option>
                    <option value="SOFTWARE">Software Engineering &amp; Cloud Infrastructure</option>
                    <option value="BUSINESS">Enterprise Strategy &amp; Corporate Deliberation</option>
                    <option value="PRODUCT">Product Strategy &amp; Growth Experiments</option>
                    <option value="FINANCE">Finance, Capital Allocation &amp; Treasury</option>
                    <option value="REAL_ESTATE">Real Estate, Land &amp; Property Acquisition</option>
                    <option value="CAREER">Executive Career &amp; Leadership Hiring</option>
                    <option value="OPERATIONS">Operations, Logistics &amp; Supply Chain</option>
                    <option value="EDUCATION">Education &amp; Academic Research</option>
                    <option value="PERSONAL">Personal Life &amp; Habit Changes</option>
                  </select>
                  <p className="text-xs text-[#524B42] dark:text-[#B5AC9D] mt-1.5 leading-relaxed">
                    Pre-calibrates evaluation criteria and domain benchmarks across deliberations.
                  </p>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#242019] dark:text-[#F0EAE1] mb-1.5">
                    Description (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={newFolderDesc}
                    onChange={(e) => setNewFolderDesc(e.target.value)}
                    placeholder="Brief context for decisions in this workspace..."
                    className="w-full px-3 py-2.5 text-sm bg-[#F4F0E6] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] text-[#242019] dark:text-[#F0EAE1] placeholder-[#7D7567] focus:border-[#7A581B] dark:focus:border-[#D4AA50] focus:outline-none transition-colors"
                  />
                </div>

                <div className="pt-3.5 flex items-center justify-end gap-2.5 border-t border-[#CFC7B2] dark:border-[#38332C]">
                  <button
                    type="button"
                    onClick={() => setShowCreateFolderModal(false)}
                    className="px-3.5 py-2 text-xs font-bold uppercase tracking-[0.1em] text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={folderSubmitting}
                    className="dl-btn-ink px-5 py-2.5 bg-[#242019] hover:bg-[#383228] text-[#F4F0E6] border border-[#242019] dark:border-[#D4AA50] dark:bg-[#D4AA50] dark:text-[#181614] dark:hover:bg-[#E5BE64] text-xs font-bold uppercase tracking-[0.12em] rounded-[2px] disabled:opacity-50 cursor-pointer"
                  >
                    {folderSubmitting ? "Creating..." : "Create workspace"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* MODAL: CHALLENGE A DECISION */}
      {showChallengeModal && (
        <ModalPortal>
          <div
            onClick={() => setShowChallengeModal(false)}
            className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 font-courier"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="dl-rise bg-[#EDE7D6] dark:bg-[#221F1C] rounded-[2px] border border-[#CFC7B2] border-t-2 border-t-[#7A581B] dark:border-[#38332C] dark:border-t-[#D4AA50] max-w-md w-full p-6 relative shadow-2xl text-[#242019] dark:text-[#F0EAE1]"
            >
              <div className="flex items-center justify-between pb-3.5 border-b border-[#CFC7B2] dark:border-[#38332C] mb-5">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#7A581B] dark:text-[#D4AA50] block mb-0.5">
                    NEW DECISION SCRUTINY
                  </span>
                  <h3 className="font-newsreader text-2xl font-normal text-[#242019] dark:text-[#F0EAE1]">
                    Challenge a decision
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowChallengeModal(false)}
                  aria-label="Close dialog"
                  className="text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1] p-1 rounded-[2px] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {error && (
                <div className="mb-4 p-3 rounded-[2px] bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs">
                  {error}
                </div>
              )}

              <form onSubmit={handleChallengeDecision} className="space-y-4 text-xs">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#242019] dark:text-[#F0EAE1] mb-1.5">
                    Target workspace <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={challengeFolderId}
                    onChange={(e) => setChallengeFolderId(Number(e.target.value))}
                    className="w-full px-3 py-2.5 text-sm bg-[#F4F0E6] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] text-[#242019] dark:text-[#F0EAE1] focus:border-[#7A581B] dark:focus:border-[#D4AA50] focus:outline-none transition-colors cursor-pointer"
                  >
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                    {folders.length === 0 && (
                      <option value="">General Decisions (created automatically)</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-[0.12em] text-[#242019] dark:text-[#F0EAE1] mb-1.5">
                    What decision are you weighing? <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    autoFocus
                    required
                    rows={3}
                    value={challengeTitle}
                    onChange={(e) => setChallengeTitle(e.target.value)}
                    placeholder="e.g. Choose between Kubernetes vs Cloud Run for multi-region scale"
                    className="w-full px-3 py-2.5 text-sm bg-[#F4F0E6] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] text-[#242019] dark:text-[#F0EAE1] placeholder-[#7D7567] focus:border-[#7A581B] dark:focus:border-[#D4AA50] focus:outline-none transition-colors"
                  />
                </div>

                <div className="pt-3.5 flex items-center justify-end gap-2.5 border-t border-[#CFC7B2] dark:border-[#38332C]">
                  <button
                    type="button"
                    onClick={() => setShowChallengeModal(false)}
                    className="px-3.5 py-2 text-xs font-bold uppercase tracking-[0.1em] text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={challengeSubmitting}
                    className="dl-btn-ink inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold uppercase tracking-[0.12em] rounded-[2px] disabled:opacity-50 bg-[#242019] hover:bg-[#383228] text-[#F4F0E6] border border-[#242019] dark:border-[#D4AA50] dark:bg-[#D4AA50] dark:text-[#181614] dark:hover:bg-[#E5BE64] cursor-pointer"
                  >
                    <span>{challengeSubmitting ? "Starting Scrutiny..." : "Challenge Decision"}</span>
                    {!challengeSubmitting && <ArrowRight className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </AppShell>
  );
}
