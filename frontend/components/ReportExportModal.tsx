"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  X,
  Download,
  ExternalLink,
  Check,
  Loader2,
  BookmarkCheck,
  RotateCw,
  AlertCircle,
  FileText,
} from "lucide-react";
import {
  API_BASE_URL,
  downloadDecisionExportBlob,
  getStoredToken,
  saveDecisionReportExport,
  SaveReportResponse,
} from "@/lib/api";

interface ReportExportModalProps {
  decisionId: number;
  decisionTitle: string;
  isOpen: boolean;
  onClose: () => void;
  onReportSaved?: () => void;
}

export default function ReportExportModal({
  decisionId,
  decisionTitle,
  isOpen,
  onClose,
  onReportSaved,
}: ReportExportModalProps) {
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [savedInfo, setSavedInfo] = useState<SaveReportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const blobUrlRef = useRef<string | null>(null);
  const pdfBlobRef = useRef<Blob | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const revokeCurrentBlob = useCallback(() => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    pdfBlobRef.current = null;
    setPdfBlobUrl(null);
  }, []);

  const loadPdfDossier = useCallback(async () => {
    if (!decisionId) return;

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    revokeCurrentBlob();

    try {
      const token = getStoredToken();
      const response = await fetch(
        `${API_BASE_URL}/api/decisions/${decisionId}/export?format=pdf`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: controller.signal,
        }
      );

      if (!response.ok) {
        throw new Error(`PDF compilation returned status ${response.status}`);
      }

      const blob = await response.blob();
      if (controller.signal.aborted) return;

      const url = URL.createObjectURL(blob);
      blobUrlRef.current = url;
      pdfBlobRef.current = blob;
      setPdfBlobUrl(url);
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "AbortError") return;
      setError(
        err instanceof Error
          ? err.message
          : "Unable to compile LaTeX PDF dossier."
      );
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [decisionId, revokeCurrentBlob]);

  useEffect(() => {
    if (!isOpen) {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      revokeCurrentBlob();
      setSavedInfo(null);
      setError(null);
      return;
    }

    loadPdfDossier();

    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      revokeCurrentBlob();
    };
  }, [isOpen, decisionId, loadPdfDossier, revokeCurrentBlob]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const slugTitle =
    decisionTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || `decision_${decisionId}`;
  const downloadFilename = `${slugTitle}_executive_dossier.pdf`;
  const recordTag = `DEC-${String(decisionId).padStart(4, "0")}`;

  async function handleDownloadPdf() {
    setDownloading(true);
    setError(null);
    try {
      const blob =
        pdfBlobRef.current ||
        (await downloadDecisionExportBlob(decisionId, "pdf"));
      const tempUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = tempUrl;
      a.download = downloadFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(tempUrl), 1000);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to download PDF dossier."
      );
    } finally {
      setDownloading(false);
    }
  }

  async function handleSaveToLibrary() {
    setSaving(true);
    setError(null);
    try {
      const res = await saveDecisionReportExport(decisionId);
      setSavedInfo(res);
      onReportSaved?.();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to save PDF dossier to Document Library."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181614]/75 backdrop-blur-xs p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-pdf-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-5xl h-[90vh] flex flex-col bg-[#F2ECE0] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] rounded-[4px] shadow-[0_28px_70px_rgba(12,10,8,0.45)] overflow-hidden">
        {/* Top Archival Modal Header */}
        <div className="flex items-start sm:items-center justify-between gap-4 px-5 sm:px-6 py-4 bg-[#FAF6EC] dark:bg-[#1C1917] border-b border-[#CFC7B2] dark:border-[#38332C] shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.14em] text-[#75581F] dark:text-[#D4AA50]">
              <span>Executive PDF Dossier</span>
              <span className="opacity-50">&middot;</span>
              <span>LaTeX Typeset</span>
              <span className="opacity-50">&middot;</span>
              <span>{recordTag}</span>
            </div>
            <h2
              id="export-pdf-modal-title"
              className="mt-1 font-serif text-lg sm:text-xl font-medium text-[#181614] dark:text-[#FAF6EC] truncate"
              title={decisionTitle}
            >
              {decisionTitle}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadPdfDossier}
              disabled={loading}
              title="Recompile PDF preview"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#6E655A] hover:text-[#181614] dark:text-[#A89F91] dark:hover:text-[#FAF6EC] bg-[#EDE5D5]/70 hover:bg-[#E5DEC9] dark:bg-[#221F1C] dark:hover:bg-[#2E2924] border border-[#CFC7B2] dark:border-[#38332C] rounded-[3px] transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RotateCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Recompile</span>
            </button>

            {pdfBlobUrl && (
              <a
                href={pdfBlobUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#75581F] dark:text-[#D4AA50] bg-[#EDE5D5]/70 hover:bg-[#E5DEC9] dark:bg-[#221F1C] dark:hover:bg-[#2E2924] border border-[#CFC7B2] dark:border-[#38332C] rounded-[3px] transition-colors"
                title="Open PDF in new tab"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Fullscreen</span>
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close export modal"
              className="p-1.5 text-[#6E655A] hover:text-[#181614] dark:text-[#A89F91] dark:hover:text-[#FAF6EC] hover:bg-[#E5DEC9] dark:hover:bg-[#2E2924] border border-transparent hover:border-[#CFC7B2] dark:hover:border-[#38332C] rounded-[3px] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Full-Bleed Paper Preview Stage */}
        <div className="flex-1 min-h-0 bg-[#E5DEC9] dark:bg-[#12100E] p-3 sm:p-5 flex flex-col">
          {loading ? (
            <div className="flex-1 flex flex-col items-center justify-center bg-[#FAF6EC] dark:bg-[#1C1917] border border-[#CFC7B2] dark:border-[#38332C] rounded-[3px] px-6 text-center">
              <div className="w-11 h-11 rounded-[3px] border border-[#8F6E2A]/40 dark:border-[#D4AA50]/40 bg-[#F2ECE0] dark:bg-[#221F1C] flex items-center justify-center mb-4">
                <Loader2 className="w-5 h-5 animate-spin text-[#8F6E2A] dark:text-[#D4AA50]" />
              </div>
              <p className="font-serif text-lg font-medium text-[#181614] dark:text-[#FAF6EC]">
                Compiling LaTeX PDF Dossier
              </p>
              <p className="mt-1.5 text-xs text-[#6E655A] dark:text-[#A89F91] max-w-md">
                Typesetting A4 archival brief with executive synthesis, Blunder Shield receipt, decision matrix, and grounded citations.
              </p>
            </div>
          ) : error ? (
            <div className="flex-1 flex flex-col items-center justify-center bg-[#FAF6EC] dark:bg-[#1C1917] border border-[#991B1B]/40 rounded-[3px] px-6 text-center">
              <AlertCircle className="w-7 h-7 text-[#991B1B] dark:text-[#F87171] mb-3" />
              <p className="font-serif text-base font-medium text-[#181614] dark:text-[#FAF6EC]">
                PDF Compilation Error
              </p>
              <p className="mt-1 text-xs text-[#6E655A] dark:text-[#A89F91] max-w-md">
                {error}
              </p>
              <button
                type="button"
                onClick={loadPdfDossier}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#181614] text-[#FAF6EC] dark:bg-[#D4AA50] dark:text-[#181614] rounded-[3px] cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Retry PDF Build</span>
              </button>
            </div>
          ) : pdfBlobUrl ? (
            <div className="flex-1 min-h-0 bg-[#FAF6EC] dark:bg-[#1C1917] border border-[#BFB6A0] dark:border-[#38332C] rounded-[2px] shadow-[0_14px_38px_rgba(24,22,20,0.18)] overflow-hidden">
              <iframe
                src={`${pdfBlobUrl}#toolbar=1&navpanes=0&view=FitH`}
                title={`${decisionTitle} — Executive PDF Dossier`}
                className="w-full h-full border-0 bg-[#FAF6EC]"
              />
            </div>
          ) : null}
        </div>

        {/* Unified Bottom Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 sm:px-6 py-3.5 bg-[#FAF6EC] dark:bg-[#1C1917] border-t border-[#CFC7B2] dark:border-[#38332C] shrink-0">
          <div className="flex items-center gap-2 text-xs min-w-0">
            {savedInfo ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-[#166534] dark:text-[#6EE7B7] truncate">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Saved to Document Library ({savedInfo.pdf_filename || savedInfo.filename})
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[#6E655A] dark:text-[#A89F91] truncate">
                <FileText className="w-3.5 h-3.5 text-[#8F6E2A] dark:text-[#D4AA50] shrink-0" />
                <span className="truncate">
                  A4 Publication Dossier &middot; Bookmarks &amp; Grounded Footnotes
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleSaveToLibrary}
              disabled={saving || loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#26211B] dark:text-[#F0EAE1] bg-[#EDE5D5] hover:bg-[#E5DEC9] dark:bg-[#221F1C] dark:hover:bg-[#2E2924] border border-[#CFC7B2] dark:border-[#38332C] rounded-[3px] transition-colors disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : savedInfo ? (
                <Check className="w-3.5 h-3.5 text-[#166534] dark:text-[#6EE7B7]" />
              ) : (
                <BookmarkCheck className="w-3.5 h-3.5 text-[#75581F] dark:text-[#D4AA50]" />
              )}
              <span>{saving ? "Saving..." : savedInfo ? "Saved" : "Save to Library"}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloading || loading || !pdfBlobUrl}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#FAF6EC] dark:text-[#181614] bg-[#181614] hover:bg-[#2E2924] dark:bg-[#D4AA50] dark:hover:bg-[#E5BE64] border border-[#181614] dark:border-[#D4AA50] rounded-[3px] transition-colors disabled:opacity-50 cursor-pointer shadow-2xs"
            >
              {downloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{downloading ? "Preparing..." : "Download .pdf"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
