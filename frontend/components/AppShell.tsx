"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Sidebar, { formatDisplayName } from "@/components/Sidebar";
import WorkspaceMembersPill from "@/components/WorkspaceMembersPill";
import ApertureToggle from "@/components/ApertureToggle";
import { useTheme } from "@/context/ThemeContext";

import {
  Menu,
  ChevronRight,
  LogIn,
  Search,
} from "lucide-react";
import {
  getMe,
  User,
} from "@/lib/api";

export interface BreadcrumbItem {
  label: string;
  href?: string;
  icon?: React.ComponentType<{ className?: string }>;
}

interface AppShellProps {
  children: React.ReactNode;
  activeFolderId?: number;
  activeDecisionId?: number;
  breadcrumbs?: BreadcrumbItem[];
  actions?: React.ReactNode;
  onRefresh?: () => void;
  maxWidthClass?: string;
}

export default function AppShell({
  children,
  activeFolderId,
  activeDecisionId,
  breadcrumbs,
  actions,
  onRefresh,
  maxWidthClass = "max-w-[1100px]",
}: AppShellProps) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();

  // Sidebar & Scroll States
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  // User Session State
  const [user, setUser] = useState<User | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Automatically close mobile sidebar on navigation
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Load saved sidebar collapse preference
  useEffect(() => {
    try {
      const saved = localStorage.getItem("decisionlens_sidebar_collapsed");
      if (saved !== null) {
        setCollapsed(saved === "true");
      }
    } catch {
      // Ignore
    }
  }, []);

  const handleToggleCollapse = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem("decisionlens_sidebar_collapsed", String(next));
    } catch {
      // Ignore
    }
  };

  const loadUser = useCallback(async () => {
    try {
      const u = await getMe();
      setUser(u);
    } catch {
      setUser(null);
    } finally {
      setLoadingUser(false);
    }
  }, []);

  useEffect(() => {
    loadUser();
    const handleProfileUpdated = () => {
      loadUser();
    };
    window.addEventListener("dl:profile-updated", handleProfileUpdated);
    return () => {
      window.removeEventListener("dl:profile-updated", handleProfileUpdated);
    };
  }, [loadUser]);

  const handleCloseMobile = useCallback(() => {
    setMobileOpen(false);
  }, []);

  const handleOpenQuickJump = () => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "k",
        metaKey: true,
        ctrlKey: true,
        bubbles: true,
      })
    );
  };

  return (
    <div
      data-theme={theme}
      className="min-h-screen dl-vellum-grain flex flex-col antialiased transition-colors duration-200 bg-[#F2ECE0] text-[#242019] dark:bg-[#181614] dark:text-[#F0EAE1]"
    >
      {/* Sidebar Component */}
      <Sidebar
        activeFolderId={activeFolderId}
        activeDecisionId={activeDecisionId}
        onRefresh={() => {
          loadUser();
          onRefresh?.();
        }}
        collapsed={collapsed}
        onToggleCollapse={handleToggleCollapse}
        mobileOpen={mobileOpen}
        onCloseMobile={handleCloseMobile}
        showMobileHeader={false}
      />

      {/* Main Layout Area */}
      <div
        className={`flex-1 flex flex-col transition-all duration-200 ease-in-out ${
          collapsed ? "lg:pl-14" : "lg:pl-[204px]"
        }`}
      >
        {/* Contextual Archival Topbar */}
        <header
          className={`sticky top-0 z-30 bg-[#F2ECE0]/94 dark:bg-[#181614]/94 backdrop-blur-md border-b border-[#CFC7B2] dark:border-[#38332C] px-4 sm:px-6 h-14 flex items-center justify-between gap-4 transition-all duration-200 ${
            scrolled
              ? "shadow-[0_6px_18px_-10px_rgba(36,32,25,0.18)] dark:shadow-[0_10px_28px_-12px_rgba(0,0,0,0.7)]"
              : ""
          }`}
        >
          {/* Left: Mobile Menu & Breadcrumbs */}
          <div className="flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden w-8 h-8 flex items-center justify-center text-[#242019] dark:text-[#F0EAE1] bg-[#EDE7D6] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] hover:bg-[#E5DEC9] dark:hover:bg-[#2A2622] rounded-[2px] transition-colors shrink-0"
              aria-label="Open navigation sidebar"
            >
              <Menu className="w-4 h-4" />
            </button>

            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-xs font-courier tracking-[0.06em] text-[#524B42] dark:text-[#B5AC9D] overflow-hidden truncate"
            >
              <Link
                href="/dashboard"
                className="hover:text-[#242019] dark:hover:text-[#F0EAE1] transition-colors shrink-0 uppercase tracking-[0.1em]"
              >
                Workspaces
              </Link>

              {breadcrumbs && breadcrumbs.length > 0 ? (
                breadcrumbs.map((crumb, idx) => (
                  <div key={idx} className="flex items-center gap-1.5 shrink-0 max-w-[240px] truncate">
                    <ChevronRight className="w-3.5 h-3.5 text-[#7D7567] shrink-0" />
                    {crumb.href ? (
                      <Link
                        href={crumb.href}
                        className="hover:text-[#7A581B] dark:hover:text-[#D4AA50] truncate transition-colors text-[#242019] dark:text-[#F0EAE1]"
                      >
                        {crumb.label}
                      </Link>
                    ) : (
                      <span className="text-[#242019] dark:text-[#F0EAE1] font-bold truncate">
                        {crumb.label}
                      </span>
                    )}
                  </div>
                ))
              ) : (
                <div className="flex items-center gap-1.5">
                  <ChevronRight className="w-3.5 h-3.5 text-[#7D7567] shrink-0" />
                  <span className="text-[#242019] dark:text-[#F0EAE1] font-bold uppercase tracking-[0.1em]">
                    Overview
                  </span>
                </div>
              )}
            </nav>
          </div>

          {/* Right: Quick Jump + Actions + Workspace Members + Theme Toggle + Account */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {user && (
              <button
                type="button"
                onClick={handleOpenQuickJump}
                className="dl-btn-vellum hidden md:inline-flex items-center gap-2.5 px-3 py-1.5 text-[11px] font-courier tracking-[0.06em] bg-[#EDE7D6] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] text-[#524B42] dark:text-[#B5AC9D] hover:text-[#242019] dark:hover:text-[#F0EAE1] hover:border-[#7A581B] dark:hover:border-[#D4AA50] rounded-[2px] cursor-pointer"
                title="Jump to any workspace or decision (⌘K / Ctrl+K)"
              >
                <Search className="w-3.5 h-3.5 text-[#7A581B] dark:text-[#D4AA50]" />
                <span>Jump to folio...</span>
                <kbd className="px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] bg-[#F4F0E6] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] text-[#7D7567] dark:text-[#B5AC9D] rounded-[2px]">
                  ⌘K
                </kbd>
              </button>
            )}

            {actions}

            {(activeFolderId || activeDecisionId) && (
              <WorkspaceMembersPill
                folderId={activeFolderId}
                decisionId={activeDecisionId}
                currentUserEmail={user?.email}
              />
            )}

            <div className="pl-2.5 sm:pl-3 border-l border-[#CFC7B2] dark:border-[#38332C] flex items-center justify-center">
              <ApertureToggle theme={theme} onToggle={toggleTheme} />
            </div>

            {loadingUser ? (
              <div className="w-7 h-7 rounded-full bg-[#CFC7B2] dark:bg-[#38332C] animate-pulse" />
            ) : user ? (
              <div className="flex items-center gap-2 pl-2.5 sm:pl-3 border-l border-[#CFC7B2] dark:border-[#38332C]">
                <Link
                  href="/profile"
                  className="group flex items-center gap-2 hover:opacity-85 transition-opacity"
                  title={`Signed in as ${formatDisplayName(user.display_name, user.email)} (Profile & settings)`}
                >
                  <div className="w-7 h-7 rounded-full bg-[#242019] dark:bg-[#D4AA50] text-[#F4F0E6] dark:text-[#181614] font-courier font-bold text-xs flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105">
                    {user.avatar_url ? (
                      <img src={user.avatar_url} alt="Avatar" className="w-full h-full rounded-full object-cover" />
                    ) : (
                      (user.display_name || user.email).charAt(0).toUpperCase()
                    )}
                  </div>
                  <span className="hidden sm:inline text-xs font-courier font-bold text-[#242019] dark:text-[#F0EAE1] whitespace-nowrap">
                    {formatDisplayName(user.display_name, user.email)}
                  </span>
                </Link>
              </div>
            ) : (
              <Link
                href="/auth"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-courier font-bold uppercase tracking-[0.1em] text-[#F4F0E6] bg-[#242019] hover:bg-[#383228] dark:bg-[#D4AA50] dark:text-[#181614] dark:hover:bg-[#E5BE64] rounded-[2px] whitespace-nowrap transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign in</span>
              </Link>
            )}
          </div>
        </header>

        {/* Page Content Body */}
        <main className={`flex-1 w-full mx-auto px-5 sm:px-8 lg:px-10 py-8 sm:py-10 ${maxWidthClass}`}>
          {children}
        </main>
      </div>
    </div>
  );
}
