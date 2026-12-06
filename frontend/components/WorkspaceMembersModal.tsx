"use client";

import ModalPortal from "@/components/ModalPortal";
import React, { useCallback, useEffect, useState } from "react";
import {
  X,
  UserPlus,
  ShieldCheck,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Users,
} from "lucide-react";
import {
  WorkspaceMember,
  getFolderMembers,
  addFolderMember,
  removeFolderMember,
  getDecisionMembers,
} from "@/lib/api";

interface WorkspaceMembersModalProps {
  folderId?: number;
  decisionId?: number;
  isOpen: boolean;
  onClose: () => void;
  currentUserEmail?: string;
  onMembersChanged?: () => void;
}

const AUTHORITY_STYLES: Record<string, string> = {
  "DevOps / SRE":
    "bg-[#8F6E2A]/12 text-[#75581F] border-[#8F6E2A]/35 dark:bg-[#D4AA50]/15 dark:text-[#D4AA50] dark:border-[#D4AA50]/35",
  "Lead Architect":
    "bg-[#181614] text-[#FAF6EC] border-[#181614] dark:bg-[#F0EAE1] dark:text-[#181614] dark:border-[#F0EAE1]",
  "Security & Compliance":
    "bg-[#991B1B]/10 text-[#991B1B] border-[#991B1B]/30 dark:bg-[#F87171]/15 dark:text-[#FCA5A5] dark:border-[#F87171]/35",
  "Product Manager":
    "bg-[#166534]/10 text-[#166534] border-[#166534]/30 dark:bg-[#34D399]/15 dark:text-[#6EE7B7] dark:border-[#34D399]/35",
};

function getAuthorityBadgeClass(role: string): string {
  return (
    AUTHORITY_STYLES[role] ||
    "bg-[#EDE5D5] text-[#524B42] border-[#CFC7B2] dark:bg-[#2A2622] dark:text-[#A89F91] dark:border-[#38332C]"
  );
}

export default function WorkspaceMembersModal({
  folderId,
  decisionId,
  isOpen,
  onClose,
  currentUserEmail,
  onMembersChanged,
}: WorkspaceMembersModalProps) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Form state
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [authorityRole, setAuthorityRole] = useState("DevOps / SRE");
  const [accessRole, setAccessRole] = useState("editor");

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let data: WorkspaceMember[] = [];
      if (folderId) {
        data = await getFolderMembers(folderId);
      } else if (decisionId) {
        data = await getDecisionMembers(decisionId);
      }
      setMembers(data);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load workspace collaborators."
      );
    } finally {
      setLoading(false);
    }
  }, [folderId, decisionId]);

  useEffect(() => {
    if (isOpen && (folderId || decisionId)) {
      setConfirmRevokeId(null);
      setError(null);
      setSuccessMsg(null);
      loadMembers();
    }
  }, [isOpen, folderId, decisionId, loadMembers]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const ownerMember = members.find((m) => m.role === "owner");
  const currentEmailNorm = currentUserEmail?.trim().toLowerCase();
  const canRevokeMembers = Boolean(
    !currentEmailNorm ||
      !ownerMember ||
      ownerMember.email.toLowerCase() === currentEmailNorm
  );
  const currentMemberRecord = currentEmailNorm
    ? members.find((m) => m.email.toLowerCase() === currentEmailNorm)
    : undefined;
  const canInviteMembers = Boolean(
    !currentMemberRecord ||
      currentMemberRecord.role === "owner" ||
      currentMemberRecord.role === "editor"
  );

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || (!folderId && !decisionId)) return;

    setAdding(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const targetFolderId = folderId || members[0]?.folder_id;
      if (!targetFolderId) {
        throw new Error("Target workspace folder could not be determined.");
      }

      const cleanEmail = email.trim().toLowerCase();
      await addFolderMember(targetFolderId, {
        email: cleanEmail,
        display_name: displayName.trim() || undefined,
        role: accessRole,
        authority_role: authorityRole,
      });

      setEmail("");
      setDisplayName("");
      setSuccessMsg(`Access granted to ${cleanEmail}`);
      await loadMembers();
      onMembersChanged?.();
      setTimeout(() => setSuccessMsg(null), 3500);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to grant workspace access."
      );
    } finally {
      setAdding(false);
    }
  }

  async function handleConfirmRevoke(member: WorkspaceMember) {
    if (member.role === "owner") return;

    setRemovingId(member.id);
    setError(null);
    try {
      const targetFolderId = folderId || member.folder_id;
      await removeFolderMember(targetFolderId, member.id);
      setConfirmRevokeId(null);
      await loadMembers();
      onMembersChanged?.();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to revoke workspace access."
      );
    } finally {
      setRemovingId(null);
    }
  }

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-[#181614]/75 backdrop-blur-xs animate-in fade-in duration-150"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-members-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          className="w-full max-w-4xl bg-[#F2ECE0] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] rounded-[4px] shadow-[0_28px_70px_rgba(12,10,8,0.45)] overflow-hidden flex flex-col max-h-[90vh]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Top Archival Modal Header */}
          <div className="px-5 sm:px-6 py-4 bg-[#FAF6EC] dark:bg-[#1C1917] border-b border-[#CFC7B2] dark:border-[#38332C] flex items-start sm:items-center justify-between gap-4 shrink-0">
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-[3px] bg-[#EDE5D5] dark:bg-[#221F1C] border border-[#8F6E2A]/45 dark:border-[#D4AA50]/45 text-[#75581F] dark:text-[#D4AA50] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-[#75581F] dark:text-[#D4AA50]">
                  <span>Workspace Governance</span>
                  <span className="opacity-40">&middot;</span>
                  <span>{members.length} Allowed</span>
                </div>
                <h2
                  id="workspace-members-modal-title"
                  className="mt-0.5 font-serif text-lg sm:text-xl font-medium text-[#181614] dark:text-[#FAF6EC]"
                >
                  Allowed Collaborators &amp; Workspace Access
                </h2>
                <p className="text-xs text-[#6E655A] dark:text-[#A89F91] mt-0.5">
                  Stakeholders authorized to inspect constraints, submit evidence, and vote on workspace decisions.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close collaborators modal"
              className="p-1.5 text-[#6E655A] hover:text-[#181614] dark:text-[#A89F91] dark:hover:text-[#FAF6EC] hover:bg-[#E5DEC9] dark:hover:bg-[#2E2924] border border-transparent hover:border-[#CFC7B2] dark:hover:border-[#38332C] rounded-[3px] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Two-Column Governance Workbench */}
          <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 md:grid-cols-[1.25fr_0.95fr]">
            {/* Left Ledger: Active Allowed Members */}
            <div className="p-5 sm:p-6 space-y-4 border-b md:border-b-0 md:border-r border-[#CFC7B2] dark:border-[#38332C] bg-[#F2ECE0] dark:bg-[#181614]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-[#6E655A] dark:text-[#A89F91]">
                  <Users className="w-3.5 h-3.5 text-[#8F6E2A] dark:text-[#D4AA50]" />
                  <span>Active Allowed Members ({members.length})</span>
                </span>
                <span className="text-[10px] font-mono uppercase tracking-[0.1em] text-[#6E655A] dark:text-[#A89F91]">
                  {canRevokeMembers ? "Owner Controls" : "Read-Only Roster"}
                </span>
              </div>

              {error && (
                <div className="p-3 bg-[#991B1B]/10 dark:bg-[#991B1B]/20 border border-[#991B1B]/35 rounded-[3px] text-xs text-[#991B1B] dark:text-[#FCA5A5] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {successMsg && (
                <div className="p-3 bg-[#166534]/10 dark:bg-[#166534]/25 border border-[#166534]/35 rounded-[3px] text-xs text-[#166534] dark:text-[#6EE7B7] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              {loading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-xs text-[#6E655A] dark:text-[#A89F91] border border-dashed border-[#CFC7B2] dark:border-[#38332C] rounded-[3px] bg-[#FAF6EC]/60 dark:bg-[#1C1917]/60">
                  <Loader2 className="w-4 h-4 animate-spin text-[#8F6E2A] dark:text-[#D4AA50]" />
                  <span>Loading authorized collaborators...</span>
                </div>
              ) : members.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-[#6E655A] dark:text-[#A89F91] border border-dashed border-[#CFC7B2] dark:border-[#38332C] rounded-[3px] bg-[#FAF6EC]/60 dark:bg-[#1C1917]/60">
                  No collaborators registered for this workspace yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {members.map((m) => {
                    const isCurrent = Boolean(
                      currentEmailNorm &&
                        m.email.toLowerCase() === currentEmailNorm
                    );
                    const label = m.display_name || m.email.split("@")[0];
                    const initials = label.slice(0, 2).toUpperCase();
                    const isActive = m.status === "active";
                    const isConfirmingRevoke = confirmRevokeId === m.id;

                    return (
                      <div
                        key={m.id || m.email}
                        className="p-3.5 bg-[#FAF6EC] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[3px] transition-colors flex flex-col gap-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            {/* Monogram Avatar with Archival Status Dot */}
                            <div className="relative shrink-0">
                              <div className="w-9 h-9 rounded-full bg-[#181614] dark:bg-[#141210] border border-[#8F6E2A]/60 dark:border-[#D4AA50]/60 text-[#FAF6EC] dark:text-[#D4AA50] font-mono font-bold text-xs flex items-center justify-center">
                                {initials}
                              </div>
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#FAF6EC] dark:border-[#221F1C] ${
                                  isActive
                                    ? "bg-[#166534] dark:bg-[#34D399]"
                                    : "bg-[#8F6E2A] dark:bg-[#D4AA50]"
                                }`}
                                title={isActive ? "Active Member" : "Invited (Pending Sign-In)"}
                              />
                            </div>

                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-[#181614] dark:text-[#FAF6EC] truncate">
                                  {label}
                                </span>
                                {isCurrent && (
                                  <span className="text-[10px] font-mono font-bold uppercase tracking-[0.08em] px-1.5 py-0.5 rounded-[2px] bg-[#8F6E2A]/15 text-[#75581F] dark:bg-[#D4AA50]/20 dark:text-[#D4AA50] border border-[#8F6E2A]/35 dark:border-[#D4AA50]/40">
                                    You
                                  </span>
                                )}
                              </div>
                              <span className="text-xs text-[#6E655A] dark:text-[#A89F91] truncate block">
                                {m.email}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[10px] font-mono font-bold uppercase tracking-[0.1em] px-2 py-0.5 rounded-[2px] bg-[#EDE5D5] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] text-[#26211B] dark:text-[#F0EAE1]">
                              {m.role}
                            </span>

                            {m.role !== "owner" &&
                              canRevokeMembers &&
                              !isConfirmingRevoke && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmRevokeId(m.id)}
                                  disabled={removingId === m.id}
                                  title={`Revoke access for ${label}`}
                                  aria-label={`Revoke access for ${label}`}
                                  className="p-1.5 text-[#6E655A] hover:text-[#991B1B] dark:text-[#A89F91] dark:hover:text-[#FCA5A5] hover:bg-[#991B1B]/10 dark:hover:bg-[#991B1B]/20 rounded-[2px] transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                          </div>
                        </div>

                        {/* Metadata Strip & Inline Revoke Confirmation */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#CFC7B2]/60 dark:border-[#38332C]/80">
                          <span
                            className={`text-[10px] font-mono font-bold uppercase tracking-[0.06em] px-2 py-0.5 rounded-[2px] border ${getAuthorityBadgeClass(
                              m.authority_role
                            )}`}
                          >
                            {m.authority_role}
                          </span>

                          {isConfirmingRevoke ? (
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-mono text-[#991B1B] dark:text-[#FCA5A5] mr-1">
                                Revoke access?
                              </span>
                              <button
                                type="button"
                                onClick={() => setConfirmRevokeId(null)}
                                disabled={removingId === m.id}
                                className="px-2 py-0.5 text-[10px] font-mono font-bold uppercase border border-[#CFC7B2] dark:border-[#38332C] text-[#524B42] dark:text-[#A89F91] rounded-[2px] hover:bg-[#EDE5D5] dark:hover:bg-[#2E2924] cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleConfirmRevoke(m)}
                                disabled={removingId === m.id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-bold uppercase bg-[#991B1B] hover:bg-[#7F1D1D] text-[#FAF6EC] rounded-[2px] cursor-pointer disabled:opacity-60"
                              >
                                {removingId === m.id && (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                )}
                                <span>Confirm</span>
                              </button>
                            </div>
                          ) : (
                            <span className="text-[10px] font-mono uppercase tracking-[0.08em] text-[#6E655A] dark:text-[#A89F91]">
                              {isActive ? "Active Session Eligible" : "Invited · Pending Login"}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Panel: Grant Workspace Access Form */}
            <div className="p-5 sm:p-6 bg-[#FAF6EC] dark:bg-[#1C1917] flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-[#75581F] dark:text-[#D4AA50]">
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add Stakeholder / Teammate</span>
                  </span>
                  <p className="text-xs text-[#6E655A] dark:text-[#A89F91] mt-1">
                    Invite a reviewer or domain lead by email. Access activates immediately on sign-in.
                  </p>
                </div>

                {!canInviteMembers ? (
                  <div className="p-3.5 bg-[#F2ECE0] dark:bg-[#221F1C] border border-[#CFC7B2] dark:border-[#38332C] rounded-[3px] text-xs text-[#6E655A] dark:text-[#A89F91]">
                    Only workspace Owners or Editors can invite new collaborators. Contact{" "}
                    <strong className="text-[#181614] dark:text-[#FAF6EC]">
                      {ownerMember?.display_name || ownerMember?.email || "the workspace owner"}
                    </strong>{" "}
                    to add members.
                  </div>
                ) : (
                  <form onSubmit={handleAddMember} className="space-y-3.5">
                    <div>
                      <label
                        htmlFor="collab-work-email"
                        className="block text-[10px] font-mono font-bold uppercase tracking-[0.12em] text-[#524B42] dark:text-[#A89F91] mb-1.5"
                      >
                        Work Email *
                      </label>
                      <input
                        id="collab-work-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="colleague@company.com"
                        className="w-full bg-[#F2ECE0]/70 dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] focus:border-[#8F6E2A] dark:focus:border-[#D4AA50] rounded-[3px] px-3 py-2 text-xs text-[#181614] dark:text-[#FAF6EC] placeholder:text-[#97907E] focus:outline-none transition-colors"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="collab-display-name"
                        className="block text-[10px] font-mono font-bold uppercase tracking-[0.12em] text-[#524B42] dark:text-[#A89F91] mb-1.5"
                      >
                        Display Name
                      </label>
                      <input
                        id="collab-display-name"
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="e.g. Sneha Patel"
                        className="w-full bg-[#F2ECE0]/70 dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] focus:border-[#8F6E2A] dark:focus:border-[#D4AA50] rounded-[3px] px-3 py-2 text-xs text-[#181614] dark:text-[#FAF6EC] placeholder:text-[#97907E] focus:outline-none transition-colors"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="collab-authority-role"
                        className="block text-[10px] font-mono font-bold uppercase tracking-[0.12em] text-[#524B42] dark:text-[#A89F91] mb-1.5"
                      >
                        Stakeholder Authority Role
                      </label>
                      <select
                        id="collab-authority-role"
                        value={authorityRole}
                        onChange={(e) => setAuthorityRole(e.target.value)}
                        className="w-full bg-[#F2ECE0]/70 dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] focus:border-[#8F6E2A] dark:focus:border-[#D4AA50] rounded-[3px] px-3 py-2 text-xs font-medium text-[#181614] dark:text-[#FAF6EC] focus:outline-none transition-colors cursor-pointer"
                      >
                        <option value="DevOps / SRE">DevOps / SRE</option>
                        <option value="Lead Architect">Lead Architect</option>
                        <option value="Security & Compliance">Security &amp; Compliance</option>
                        <option value="Product Manager">Product Manager</option>
                        <option value="General / Team">General / Team Member</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="collab-access-role"
                        className="block text-[10px] font-mono font-bold uppercase tracking-[0.12em] text-[#524B42] dark:text-[#A89F91] mb-1.5"
                      >
                        Access Permission
                      </label>
                      <select
                        id="collab-access-role"
                        value={accessRole}
                        onChange={(e) => setAccessRole(e.target.value)}
                        className="w-full bg-[#F2ECE0]/70 dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] focus:border-[#8F6E2A] dark:focus:border-[#D4AA50] rounded-[3px] px-3 py-2 text-xs font-medium text-[#181614] dark:text-[#FAF6EC] focus:outline-none transition-colors cursor-pointer"
                      >
                        <option value="editor">Editor (Submit notes &amp; vote)</option>
                        <option value="reviewer">Reviewer (Comment &amp; review)</option>
                        <option value="viewer">Viewer (Read-only)</option>
                      </select>
                    </div>

                    <button
                      type="submit"
                      disabled={adding || !email.trim()}
                      className="w-full mt-2 px-4 py-2.5 rounded-[3px] text-xs font-semibold text-[#FAF6EC] dark:text-[#181614] bg-[#181614] hover:bg-[#2E2924] dark:bg-[#D4AA50] dark:hover:bg-[#E5BE64] border border-[#181614] dark:border-[#D4AA50] transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {adding ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserPlus className="w-3.5 h-3.5" />
                      )}
                      <span>Grant Workspace Access</span>
                    </button>
                  </form>
                )}
              </div>

              <div className="pt-4 border-t border-[#CFC7B2] dark:border-[#38332C] text-[10px] font-mono text-[#6E655A] dark:text-[#A89F91] leading-relaxed">
                Workspace permissions apply across all decisions and meeting records inside this folder.
              </div>
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
