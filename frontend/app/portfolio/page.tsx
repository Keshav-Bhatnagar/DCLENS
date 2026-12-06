"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import DossierTiltCard from "@/components/DossierTiltCard";
import { getDecisions, getFolders, Decision, Folder } from "@/lib/api";
import { ArrowRight, Search, X, LayoutGrid, List, Layers } from "lucide-react";

const ArchivalDesk3D = dynamic(() => import("@/components/ArchivalDesk3D"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[540px] sm:h-[580px] dl-plate border border-[#CFC7B2] dark:border-[#38332C] bg-[#EDE5D5] dark:bg-[#221F1C] rounded-[2px] flex items-center justify-center">
      <span className="font-newsreader italic text-lg text-[#524B42] dark:text-[#B5AC9D]">
        Arranging archival desk dossiers…
      </span>
    </div>
  ),
});

type SortMode = "recent" | "title" | "status";
type LayoutMode = "cards" | "index" | "desk3d";

const STATUS_ORDER: Record<string, number> = {
  evaluating: 0,
  conditional: 1,
  draft: 2,
  decided: 3,
};

export default function PortfolioPage() {
  const router = useRouter();
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters, Sorting & Layout State
  const [selectedDomain, setSelectedDomain] = useState<string>("ALL");
  const [selectedStatus, setSelectedStatus] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("desk3d");
  const [sortBy, setSortBy] = useState<SortMode>("recent");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const loadPortfolioData = useCallback(async () => {
    setLoading(true);
    try {
      const [decList, folderList] = await Promise.all([
        getDecisions().catch(() => []),
        getFolders().catch(() => []),
      ]);
      setDecisions(decList);
      setFolders(folderList);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPortfolioData();
  }, [loadPortfolioData]);

  // '/' shortcut focuses search, 'Escape' blurs search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        if (e.key === "Escape") {
          target.blur();
        }
        return;
      }
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const folderNameById = useMemo(() => {
    const map = new Map<number, string>();
    folders.forEach((f) => map.set(f.id, f.name));
    return map;
  }, [folders]);

  const domainsList = useMemo(() => {
    const set = new Set<string>();
    decisions.forEach((d) => {
      if (d.domain) set.add(d.domain.toUpperCase());
    });
    return ["ALL", ...Array.from(set)];
  }, [decisions]);

  const filteredDecisions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = decisions.filter((d) => {
      const matchDomain =
        selectedDomain === "ALL" ||
        (d.domain && d.domain.toUpperCase() === selectedDomain);
      const matchStatus =
        selectedStatus === "ALL" ||
        d.status.toLowerCase() === selectedStatus.toLowerCase() ||
        (selectedStatus === "evaluating" && d.status.toLowerCase() === "conditional");
      const wsName = (folderNameById.get(d.folder_id) || "").toLowerCase();
      const matchQuery =
        !q ||
        d.title.toLowerCase().includes(q) ||
        wsName.includes(q) ||
        (d.problem_statement && d.problem_statement.toLowerCase().includes(q));
      return matchDomain && matchStatus && matchQuery;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "title") {
        return a.title.localeCompare(b.title);
      }
      if (sortBy === "status") {
        const sa = STATUS_ORDER[a.status.toLowerCase()] ?? 9;
        const sb = STATUS_ORDER[b.status.toLowerCase()] ?? 9;
        if (sa !== sb) return sa - sb;
      }
      return (
        new Date(b.updated_at || b.created_at).getTime() -
        new Date(a.updated_at || a.created_at).getTime()
      );
    });
  }, [decisions, selectedDomain, selectedStatus, searchQuery, sortBy, folderNameById]);

  const decidedCount = decisions.filter((d) => d.status === "decided").length;
  const evaluatingCount = decisions.filter(
    (d) => d.status === "evaluating" || d.status === "conditional"
  ).length;
  const draftCount = decisions.filter((d) => d.status === "draft").length;

  const getStatusLabel = (status: string) => {
    if (status === "decided") return { label: "Decided", cls: "text-[#255C41] dark:text-[#68B58A]" };
    if (status === "draft") return { label: "Draft", cls: "text-[#8F2D2D] dark:text-[#E57373]" };
    return { label: "Under scrutiny", cls: "text-[#7A581B] dark:text-[#D4AA50]" };
  };

  const hasActiveFilters =
    selectedDomain !== "ALL" || selectedStatus !== "ALL" || searchQuery.trim().length > 0;

  return (
    <AppShell
      breadcrumbs={[{ label: "Portfolio" }]}
      onRefresh={loadPortfolioData}
      maxWidthClass="max-w-[1220px]"
    >
      <div className="space-y-7 font-courier text-[#242019] dark:text-[#F0EAE1] pb-12">
        {/* Editorial Masthead */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#CFC7B2] dark:border-[#38332C] pb-5">
          <div className="space-y-1.5">
            <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#7A581B] dark:text-[#D4AA50] block">
              Executive Archive
            </span>
            <h1 className="font-newsreader text-3xl sm:text-[42px] font-normal tracking-tight leading-none text-[#242019] dark:text-[#F0EAE1]">
              Decision Portfolio
            </h1>
          </div>

          {/* Sort + Layout Controls (Desk 3D | Cards | Ledger) */}
          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-end shrink-0">
            {layoutMode !== "desk3d" && (
              <div
                className="inline-flex p-0.5 bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px]"
                role="group"
                aria-label="Sort decisions"
              >
                {(
                  [
                    { id: "recent", label: "Recent" },
                    { id: "status", label: "Stage" },
                    { id: "title", label: "A–Z" },
                  ] as { id: SortMode; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSortBy(opt.id)}
                    className={`px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer whitespace-nowrap ${
                      sortBy === opt.id
                        ? "bg-[#242019] text-[#F4F0E6] dark:bg-[#D4AA50] dark:text-[#181614]"
                        : "text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <div
              className="inline-flex p-0.5 bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px]"
              role="group"
              aria-label="Portfolio layout"
            >
              <button
                type="button"
                onClick={() => setLayoutMode("desk3d")}
                className={`px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                  layoutMode === "desk3d"
                    ? "bg-[#242019] text-[#F4F0E6] dark:bg-[#D4AA50] dark:text-[#181614]"
                    : "text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1]"
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Desk 3D</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode("cards")}
                className={`px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                  layoutMode === "cards"
                    ? "bg-[#242019] text-[#F4F0E6] dark:bg-[#D4AA50] dark:text-[#181614]"
                    : "text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1]"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Cards</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode("index")}
                className={`px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                  layoutMode === "index"
                    ? "bg-[#242019] text-[#F4F0E6] dark:bg-[#D4AA50] dark:text-[#181614]"
                    : "text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1]"
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Ledger</span>
              </button>
            </div>
          </div>
        </div>

        {/* Single-Elevation Archival Metrics Strip (click to filter) */}
        <div className="dl-plate relative overflow-hidden bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] py-4 px-6 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#CFC7B2] dark:divide-[#38332C]">
          <div className="dl-brass-bar absolute top-0 inset-x-0 h-[2px] pointer-events-none" />
          <button
            type="button"
            onClick={() => setSelectedStatus("ALL")}
            className="text-left py-2 sm:py-0 sm:px-5 first:pl-0 cursor-pointer group"
          >
            <div className="font-newsreader text-[34px] font-normal tabular-nums leading-tight group-hover:text-[#7A581B] dark:group-hover:text-[#D4AA50] transition-colors">
              {decisions.length}
            </div>
            <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#524B42] dark:text-[#B5AC9D] mt-1">
              Total · {folders.length} Workspaces
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSelectedStatus(selectedStatus === "decided" ? "ALL" : "decided")}
            className="text-left py-2 sm:py-0 sm:px-5 cursor-pointer group"
          >
            <div className="font-newsreader text-[34px] font-normal tabular-nums leading-tight text-[#255C41] dark:text-[#68B58A]">
              {decidedCount}
            </div>
            <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#255C41] dark:text-[#68B58A] mt-1 group-hover:underline underline-offset-4">
              Decided
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSelectedStatus(selectedStatus === "evaluating" ? "ALL" : "evaluating")}
            className="text-left py-2 sm:py-0 sm:px-5 cursor-pointer group"
          >
            <div className="font-newsreader text-[34px] font-normal tabular-nums leading-tight text-[#7A581B] dark:text-[#D4AA50]">
              {evaluatingCount}
            </div>
            <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#7A581B] dark:text-[#D4AA50] mt-1 group-hover:underline underline-offset-4">
              Under Scrutiny
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSelectedStatus(selectedStatus === "draft" ? "ALL" : "draft")}
            className="text-left py-2 sm:py-0 sm:px-5 last:pr-0 cursor-pointer group"
          >
            <div className="font-newsreader text-[34px] font-normal tabular-nums leading-tight text-[#524B42] dark:text-[#B5AC9D]">
              {draftCount}
            </div>
            <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#524B42] dark:text-[#B5AC9D] mt-1 group-hover:underline underline-offset-4">
              Early Drafts
            </div>
          </button>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#7D7567] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search deliberations or workspaces..."
              aria-label="Search deliberations"
              className="w-full pl-10 pr-10 py-2 text-xs font-courier bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] text-[#242019] dark:text-[#F0EAE1] placeholder-[#7D7567] focus:border-[#7A581B] dark:focus:border-[#D4AA50] focus:outline-none transition-colors"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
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
            {domainsList.length > 1 && (
              <div className="inline-flex p-0.5 bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] overflow-x-auto scrollbar-none">
                {domainsList.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSelectedDomain(d)}
                    className={`px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer whitespace-nowrap ${
                      selectedDomain === d
                        ? "bg-[#242019] text-[#F4F0E6] dark:bg-[#D4AA50] dark:text-[#181614]"
                        : "text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1]"
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            )}

            <div className="inline-flex p-0.5 bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] overflow-x-auto scrollbar-none">
              {[
                { id: "ALL", label: "All" },
                { id: "decided", label: "Decided" },
                { id: "evaluating", label: "Scrutiny" },
                { id: "draft", label: "Draft" },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSelectedStatus(st.id)}
                  className={`px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.08em] transition-colors cursor-pointer whitespace-nowrap ${
                    selectedStatus === st.id
                      ? "bg-[#242019] text-[#F4F0E6] dark:bg-[#D4AA50] dark:text-[#181614]"
                      : "text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1]"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Active filter summary line */}
        {!loading && hasActiveFilters && (
          <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.12em] text-[#524B42] dark:text-[#B5AC9D]">
            <span className="tabular-nums">
              Showing {filteredDecisions.length} of {decisions.length} deliberations
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedDomain("ALL");
                setSelectedStatus("ALL");
                setSearchQuery("");
              }}
              className="font-bold text-[#7A581B] dark:text-[#D4AA50] hover:underline underline-offset-4 cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        )}

        {/* Main Portfolio View */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-pulse">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="h-48 bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px]"
              />
            ))}
          </div>
        ) : filteredDecisions.length === 0 ? (
          <div className="dl-plate p-12 text-center bg-[#EDE5D5] dark:bg-[#221F1C] rounded-[2px] border border-dashed border-[#CFC7B2] dark:border-[#38332C] space-y-3">
            <h3 className="font-newsreader italic text-xl text-[#242019] dark:text-[#F0EAE1]">
              No matching decisions found
            </h3>
            <p className="text-xs text-[#524B42] dark:text-[#B5AC9D] max-w-sm mx-auto">
              Adjust your search, domain, or status filters to view other deliberations.
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedDomain("ALL");
                setSelectedStatus("ALL");
                setSearchQuery("");
              }}
              className="text-xs font-bold uppercase tracking-[0.12em] text-[#7A581B] dark:text-[#D4AA50] underline underline-offset-4 cursor-pointer"
            >
              Reset filters
            </button>
          </div>
        ) : layoutMode === "desk3d" ? (
          <ArchivalDesk3D
            decisions={filteredDecisions}
            folderNameById={folderNameById}
            onOpenDecision={(d) => router.push(`/decisions/${d.id}`)}
          />
        ) : layoutMode === "index" ? (
          <div className="dl-plate relative overflow-hidden bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[2px] divide-y divide-[#CFC7B2] dark:divide-[#38332C]">
            <div className="dl-brass-bar h-[2px] w-full" />
            {/* Ledger Header */}
            <div className="hidden md:grid grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_140px_110px_28px] gap-4 px-5 py-3 text-[10px] font-bold uppercase tracking-[0.14em] text-[#6B6256] dark:text-[#A99F90] bg-[#E5DEC9] dark:bg-[#1C1917]">
              <span>Deliberation</span>
              <span>Workspace</span>
              <span>Status</span>
              <span className="text-right">Date</span>
              <span />
            </div>

            {filteredDecisions.map((dec) => {
              const st = getStatusLabel(dec.status);
              const wsName = folderNameById.get(dec.folder_id);
              return (
                <Link
                  key={dec.id}
                  href={`/decisions/${dec.id}`}
                  className="dl-index-row group grid grid-cols-1 md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_140px_110px_28px] gap-2 md:gap-4 items-center px-5 py-4 hover:bg-[#E5DEC9]/70 dark:hover:bg-[#2A2622] transition-colors"
                >
                  <div className="min-w-0">
                    <h3 className="font-newsreader text-lg font-normal text-[#201C16] dark:text-[#F3EDE3] group-hover:text-[#7A581B] dark:group-hover:text-[#D4AA50] transition-colors truncate">
                      {dec.title}
                    </h3>
                    {dec.problem_statement &&
                      dec.problem_statement.trim() !== dec.title.trim() && (
                        <p className="font-ui text-xs text-[#524A3F] dark:text-[#B9B0A0] truncate mt-0.5">
                          {dec.problem_statement}
                        </p>
                      )}
                  </div>

                  <div className="text-[11px] uppercase tracking-[0.08em] text-[#6B6256] dark:text-[#A99F90] truncate">
                    {wsName || dec.domain || "Archive"}
                  </div>

                  <div className={`text-[11px] font-bold uppercase tracking-[0.1em] ${st.cls}`}>
                    {st.label}
                  </div>

                  <div className="text-[11px] uppercase tracking-[0.08em] text-[#6B6256] dark:text-[#A99F90] tabular-nums md:text-right">
                    {new Date(dec.created_at).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </div>

                  <div className="hidden md:flex justify-end text-[#7A581B] dark:text-[#D4AA50]">
                    <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-1" />
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-8 pt-2">
            {filteredDecisions.map((dec) => {
              const st = getStatusLabel(dec.status);
              const wsName = folderNameById.get(dec.folder_id);
              const topBarColor =
                dec.status === "decided"
                  ? "border-t-[#255C41] dark:border-t-[#68B58A]"
                  : dec.status === "draft"
                    ? "border-t-[#8F2D2D] dark:border-t-[#E57373]"
                    : "border-t-[#7A581B] dark:border-t-[#D4AA50]";
              return (
                <DossierTiltCard key={dec.id} maxTiltDeg={3} className="h-full">
                  <Link
                    href={`/decisions/${dec.id}`}
                    className={`group h-full dl-dossier-card dl-folio-stack bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] border-t-2 ${topBarColor} hover:border-[#7A581B] dark:hover:border-[#D4AA50] rounded-[2px] p-5 flex flex-col justify-between gap-4`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-[0.1em]">
                        <span className="text-[#6B6256] dark:text-[#A99F90] truncate">
                          {wsName || dec.domain || "Archive"}
                        </span>
                        <span className={`font-bold shrink-0 ${st.cls}`}>
                          {st.label}
                        </span>
                      </div>

                      <h3 className="font-newsreader text-xl font-normal text-[#242019] dark:text-[#F0EAE1] group-hover:text-[#7A581B] dark:group-hover:text-[#D4AA50] transition-colors leading-snug line-clamp-2">
                        {dec.title}
                      </h3>

                      {dec.problem_statement &&
                        dec.problem_statement.trim() !== dec.title.trim() && (
                          <p className="font-ui text-xs text-[#524A3F] dark:text-[#B9B0A0] line-clamp-2 leading-relaxed">
                            {dec.problem_statement}
                          </p>
                        )}
                    </div>

                    <div className="pt-3 border-t border-[#D6CCB4] dark:border-[#3B352D] flex items-center justify-between text-[11px] uppercase tracking-[0.1em]">
                      <span className="text-[#6B6256] dark:text-[#A99F90] tabular-nums">
                        {new Date(dec.created_at).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </span>
                      <span className="text-[#7A581B] dark:text-[#D4AA50] font-bold inline-flex items-center gap-1">
                        <span>Open</span>
                        <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-1" />
                      </span>
                    </div>
                  </Link>
                </DossierTiltCard>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
