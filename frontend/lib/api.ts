/**
 * DecisionLens Typed API Client
 */

export const API_BASE_URL =
  typeof window !== "undefined"
    ? ""
    : (process.env.INTERNAL_API_URL || "http://127.0.0.1:3000").replace("localhost", "127.0.0.1");

export interface HealthStatus {
  status: string;
  project: string;
  environment: string;
  version: string;
  storage_ready: boolean;
}

export interface User {
  id: number;
  email: string;
  created_at: string;
  oauth_provider?: string | null;
  avatar_url?: string | null;
  display_name?: string | null;
}

export interface OAuthProviderInfo {
  id: "google" | "github" | "microsoft" | string;
  name: string;
  configured: boolean;
  client_id?: string | null;
  auth_url?: string | null;
}

export interface OAuthLoginPayload {
  provider: "google" | "github" | "microsoft" | string;
  code?: string;
  token?: string;
  redirect_uri?: string;
  email?: string;
  display_name?: string;
  avatar_url?: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface Folder {
  id: number;
  owner_id: number;
  name: string;
  description: string;
  color: string;
  domain?: string | null;
  created_at: string;
  updated_at: string;
  decision_count?: number;
}

export interface Decision {
  id: number;
  owner_id: number;
  folder_id: number;
  folder_seq?: number | null;
  title: string;
  description: string;
  problem_statement: string;
  record_type: "decision" | "meeting" | string;
  status: "draft" | "evaluating" | "conditional" | "decided" | "archived" | string;
  language: string;
  raw_input: string;
  transcript: string;
  transcript_reviewed: boolean;
  points: Record<string, unknown>;
  points_reviewed?: boolean;
  fault_lines?: Record<string, number>;
  gaps: Record<string, unknown>;
  research: Record<string, unknown>;
  analysis: Record<string, unknown>;
  recommendation: Record<string, unknown>;
  roadmap: Record<string, unknown>;
  domain?: string;
  created_at: string;
  updated_at: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public message: string,
    public data?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// Token helpers using localStorage
export const TOKEN_KEY = "decisionlens_token";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  const local = localStorage.getItem(TOKEN_KEY);
  if (local) return local;
  // Fallback to cookie check
  try {
    const match = document.cookie.match(new RegExp(`(^|;\\s*)(${TOKEN_KEY}|access_token)=([^;]*)`));
    return match ? decodeURIComponent(match[3]) : null;
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem("decisionlens_signed_out");
    localStorage.setItem(TOKEN_KEY, token);
    document.cookie = `${TOKEN_KEY}=${encodeURIComponent(token)}; path=/; max-age=2592000; SameSite=Lax`;
    window.dispatchEvent(new Event("decisionlens_auth_change"));
  } catch {
    // Ignore storage errors in restrictive environments
  }
}

export function clearStoredToken(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem("decisionlens_signed_out", "1");
    localStorage.removeItem(TOKEN_KEY);
    document.cookie = `${TOKEN_KEY}=; path=/; max-age=0; SameSite=Lax`;
    document.cookie = `access_token=; path=/; max-age=0; SameSite=Lax`;
    window.dispatchEvent(new Event("decisionlens_auth_change"));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Common fetch helper with auto token injection and standardized error handling
 */
export async function fetchApi<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;
  const token = getStoredToken();

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options?.headers as Record<string, string>),
  };

  // Generous 120s timeout matching Next.js proxyTimeout for complex AI pipelines (Gemini, Web Search, PDF export)
  const controller = new AbortController();
  const timeoutMs = options?.signal ? undefined : 120000;
  const timer = timeoutMs ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await fetch(url, {
      ...options,
      headers,
      signal: options?.signal || controller.signal,
    });

    if (!response.ok) {
      let errorDetail = `Request failed with status ${response.status}`;
      try {
        const errorJson = await response.json();
        if (errorJson.detail) {
          if (typeof errorJson.detail === "string") {
            errorDetail = errorJson.detail;
          } else if (Array.isArray(errorJson.detail)) {
            errorDetail = errorJson.detail
              .map((item: any) => {
                const msg = item.msg || item.message || JSON.stringify(item);
                return msg.replace(/^Value error,\s*/i, "");
              })
              .join(" ");
          } else {
            errorDetail = JSON.stringify(errorJson.detail);
          }
        }
      } catch {
        // Non-JSON response
      }
      throw new ApiError(response.status, errorDetail);
    }

    // Handle empty responses like 204 No Content
    if (response.status === 204) {
      return {} as T;
    }

    return response.json() as Promise<T>;
  } catch (err: unknown) {
    if (err instanceof ApiError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new ApiError(504, "Backend request timed out. Please verify the backend server on port 8000 is active.");
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ==========================================
// API Methods
// ==========================================

export async function getHealthStatus(): Promise<HealthStatus> {
  return fetchApi<HealthStatus>("/api/health");
}

export async function registerUser(email: string, password: string): Promise<TokenResponse> {
  const res = await fetchApi<TokenResponse>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  setStoredToken(res.access_token);
  return res;
}

export async function loginUser(email: string, password: string): Promise<TokenResponse> {
  const res = await fetchApi<TokenResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  setStoredToken(res.access_token);
  return res;
}

export async function getMe(): Promise<User | null> {
  const token = getStoredToken();
  if (!token) {
    // Auto-bootstrap prebuilt SSO unless user explicitly signed out
    const explicitlySignedOut =
      typeof window !== "undefined" &&
      sessionStorage.getItem("decisionlens_signed_out") === "1";
    if (explicitlySignedOut) {
      return null;
    }
    try {
      const sso = await authenticateOAuth({
        provider: "google",
        email: "alex.lead@google.com",
        display_name: "Alex Lead (Lead Architect)",
      });
      return sso.user;
    } catch {
      return null;
    }
  }
  try {
    return await fetchApi<User>("/api/auth/me");
  } catch (err: unknown) {
    if (err instanceof ApiError && err.status === 401) {
      try {
        const sso = await authenticateOAuth({
          provider: "google",
          email: "alex.lead@google.com",
          display_name: "Alex Lead (Lead Architect)",
        });
        return sso.user;
      } catch {
        clearStoredToken();
        return null;
      }
    }
    throw err;
  }
}

export async function updateProfile(payload: { display_name?: string }): Promise<User> {
  return fetchApi<User>("/api/auth/me", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function changePassword(
  current_password: string,
  new_password: string
): Promise<{ message: string }> {
  return fetchApi<{ message: string }>("/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ current_password, new_password }),
  });
}

export async function forgotPassword(
  email: string
): Promise<{ message: string; reset_url?: string | null }> {
  return fetchApi<{ message: string; reset_url?: string | null }>("/api/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export async function resetPassword(
  token: string,
  new_password: string
): Promise<{ message: string }> {
  return fetchApi<{ message: string }>("/api/auth/reset-password", {
    method: "POST",
    body: JSON.stringify({ token, new_password }),
  });
}

export async function getOAuthProviders(): Promise<OAuthProviderInfo[]> {
  return fetchApi<OAuthProviderInfo[]>("/api/auth/oauth/providers");
}

export async function authenticateOAuth(payload: OAuthLoginPayload): Promise<TokenResponse> {
  const res = await fetchApi<TokenResponse>("/api/auth/oauth/authenticate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setStoredToken(res.access_token);
  return res;
}

// Folders
export async function getFolders(): Promise<Folder[]> {
  return fetchApi<Folder[]>("/api/folders");
}

export async function getFolder(folderId: number): Promise<Folder> {
  return fetchApi<Folder>(`/api/folders/${folderId}`);
}

export async function createFolder(data: {
  name: string;
  description?: string;
  color?: string;
  domain?: string;
}): Promise<Folder> {
  return fetchApi<Folder>("/api/folders", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateFolder(
  folderId: number,
  data: { name?: string; description?: string; color?: string; domain?: string }
): Promise<Folder> {
  return fetchApi<Folder>(`/api/folders/${folderId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteFolder(folderId: number): Promise<{ status: string; id: number }> {
  return fetchApi<{ status: string; id: number }>(`/api/folders/${folderId}`, {
    method: "DELETE",
  });
}

// Decisions
export async function getDecisions(folderId?: number): Promise<Decision[]> {
  const query = folderId ? `?folder_id=${folderId}` : "";
  return fetchApi<Decision[]>(`/api/decisions${query}`);
}

export async function getDecision(decisionId: number): Promise<Decision> {
  return fetchApi<Decision>(`/api/decisions/${decisionId}`);
}

export async function createDecision(data: {
  folder_id: number;
  title: string;
  description?: string;
  problem_statement?: string;
  record_type?: string;
  status?: string;
  language?: string;
}): Promise<Decision> {
  return fetchApi<Decision>("/api/decisions", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateDecision(
  decisionId: number,
  data: {
    folder_id?: number;
    title?: string;
    description?: string;
    problem_statement?: string;
    record_type?: string;
    status?: string;
    language?: string;
    raw_input?: string;
    fault_lines?: Record<string, number>;
  }
): Promise<Decision> {
  return fetchApi<Decision>(`/api/decisions/${decisionId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function deleteDecision(decisionId: number): Promise<{ status: string; id: number }> {
  return fetchApi<{ status: string; id: number }>(`/api/decisions/${decisionId}`, {
    method: "DELETE",
  });
}

// ==========================================
// Attachments
// ==========================================

export interface Attachment {
  id: number;
  owner_id: number;
  decision_id: number;
  original_name: string;
  media_type: string;
  file_size: number;
  extracted_text: string;
  created_at: string;
}

export async function getAttachments(decisionId: number): Promise<Attachment[]> {
  return fetchApi<Attachment[]>(`/api/decisions/${decisionId}/attachments`);
}

export async function uploadAttachment(decisionId: number, file: File): Promise<Attachment> {
  const token = getStoredToken();
  const formData = new FormData();
  formData.append("file", file);

  const url = `${API_BASE_URL}/api/decisions/${decisionId}/attachments`;
  const headers: Record<string, string> = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: formData,
  });

  if (!response.ok) {
    let errorDetail = `Upload failed with status ${response.status}`;
    try {
      const errorJson = await response.json();
      if (errorJson.detail) {
        errorDetail = errorJson.detail;
      }
    } catch {
      // Non-JSON response
    }
    throw new ApiError(response.status, errorDetail);
  }

  return response.json() as Promise<Attachment>;
}

export interface GoogleDriveImportPayload {
  drive_url?: string;
  file_id?: string;
  access_token?: string;
  original_name?: string;
  mime_type?: string;
}

export async function importGoogleDriveAttachment(
  decisionId: number,
  payload: GoogleDriveImportPayload
): Promise<Attachment> {
  return fetchApi<Attachment>(`/api/decisions/${decisionId}/attachments/google-drive`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteAttachment(
  decisionId: number,
  attachmentId: number
): Promise<{ status: string; id: number }> {
  return fetchApi<{ status: string; id: number }>(
    `/api/decisions/${decisionId}/attachments/${attachmentId}`,
    {
      method: "DELETE",
    }
  );
}

// ==========================================
// Audio & Transcription API (Phase 5)
// ==========================================

export interface AudioRecording {
  id: number;
  owner_id: number;
  decision_id: number;
  original_filename: string;
  media_type: string;
  file_size: number;
  duration_seconds?: number | null;
  language: string;
  used_enhanced: boolean;
  created_at: string;
}

export interface TranscriptionResponse {
  transcript: string;
  language: string;
  transcript_reviewed: boolean;
  used_enhanced: boolean;
  audio_id?: number | null;
  audio_recording?: AudioRecording | null;
  message?: string;
  tangents_filtered_count?: number;
  signal_ratio?: number;
  removed_tangents?: Array<{ speaker: string; text: string; reason: string; index: number }>;
}

export interface TranscriptFilterResponse {
  decision_id: number;
  original_transcript: string;
  filtered_transcript: string;
  tangents_filtered_count: number;
  signal_ratio: number;
  removed_tangents: Array<{ speaker: string; text: string; reason: string; index: number }>;
}

export async function filterTranscriptTangents(
  decisionId: number,
  forceHeuristics: boolean = false
): Promise<TranscriptFilterResponse> {
  const token = getStoredToken();
  const res = await fetch(
    `${API_BASE_URL}/api/decisions/${decisionId}/transcription/filter-tangents?force_heuristics=${forceHeuristics}`,
    {
      method: "POST",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to filter transcript tangents");
  }
  return res.json();
}

export async function uploadAudio(
  decisionId: number,
  audioBlob: Blob | File,
  options?: {
    language?: string;
    applyEnhancement?: boolean;
    filename?: string;
    clientTranscript?: string;
  }
): Promise<TranscriptionResponse> {
  const token = getStoredToken();
  const formData = new FormData();

  const filename =
    options?.filename ||
    (audioBlob instanceof File ? audioBlob.name : "recorded_audio.webm");

  formData.append("file", audioBlob, filename);
  formData.append("language", options?.language || "en");
  formData.append(
    "apply_enhancement",
    options?.applyEnhancement !== false ? "true" : "false"
  );
  if (options?.clientTranscript) {
    formData.append("client_transcript", options.clientTranscript);
  }

  const url = `${API_BASE_URL}/api/decisions/${decisionId}/transcription`;
  const headers: Record<string, string> = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: formData,
  });

  if (!response.ok) {
    let errorDetail = `Audio upload failed with status ${response.status}`;
    try {
      const errorJson = await response.json();
      if (errorJson.detail) {
        errorDetail = errorJson.detail;
      }
    } catch {
      // Non-JSON response
    }
    throw new ApiError(response.status, errorDetail);
  }

  return response.json() as Promise<TranscriptionResponse>;
}

export async function retryOriginalAudio(
  decisionId: number
): Promise<TranscriptionResponse> {
  return fetchApi<TranscriptionResponse>(
    `/api/decisions/${decisionId}/transcription/retry-original`,
    {
      method: "POST",
    }
  );
}

export async function updateTranscript(
  decisionId: number,
  transcript: string,
  markReviewed: boolean = true
): Promise<TranscriptionResponse> {
  return fetchApi<TranscriptionResponse>(
    `/api/decisions/${decisionId}/transcription/transcript`,
    {
      method: "PATCH",
      body: JSON.stringify({
        transcript,
        mark_reviewed: markReviewed,
      }),
    }
  );
}

export async function getTranscriptionDetails(
  decisionId: number
): Promise<TranscriptionResponse> {
  return fetchApi<TranscriptionResponse>(
    `/api/decisions/${decisionId}/transcription`
  );
}

export async function getAudioRecordings(
  decisionId: number
): Promise<AudioRecording[]> {
  return fetchApi<AudioRecording[]>(
    `/api/decisions/${decisionId}/transcription/recordings`
  );
}

export function getAudioStreamUrl(
  decisionId: number,
  audioId: number,
  useOriginal: boolean = false
): string {
  const token = getStoredToken();
  const base = `${API_BASE_URL}/api/decisions/${decisionId}/transcription/audio/${audioId}`;
  const params = new URLSearchParams();
  if (useOriginal) params.append("use_original", "true");
  if (token) params.append("token", token);
  const q = params.toString();
  return q ? `${base}?${q}` : base;
}

// ==========================================
// Input Structuring API (Phase 6)
// ==========================================

export interface PrivateTranscriptFeedback {
  tone_observations: string;
  potential_biases: string[];
  clarity_rating: string;
  feedback_notes: string;
}

export interface GroundedCognitiveItem {
  id?: string;
  category?: string;
  text?: string;
  statement?: string;
  source_statement?: string;
  source_spans?: string[];
  derivation_type?: string;
  epistemic_status?: string;
  confidence?: number;
  is_direct_extraction?: boolean;
  why_classified?: string;
}

export interface StructuredFindings {
  facts: string[];
  assumptions: string[];
  feelings: string[];
  pros: string[];
  cons: string[];
  mixed_points: string[];
  contradictions: string[];
  unknowns: string[];
  grounded_items?: Record<string, GroundedCognitiveItem[]>;
  private_feedback?: PrivateTranscriptFeedback;
  summary: string;
  reviewed: boolean;
  reviewed_at?: string | null;
}

export interface StructuringResponse {
  decision_id: number;
  findings: StructuredFindings;
  points_reviewed: boolean;
  source_summary?: string | null;
  message?: string | null;
}

export async function analyzeDecisionInputs(
  decisionId: number,
  forceMock: boolean = false
): Promise<StructuringResponse> {
  const query = forceMock ? "?force_mock=true" : "";
  return fetchApi<StructuringResponse>(
    `/api/decisions/${decisionId}/structuring/analyze${query}`,
    {
      method: "POST",
    }
  );
}

export async function getStructuredFindings(
  decisionId: number
): Promise<StructuringResponse> {
  return fetchApi<StructuringResponse>(
    `/api/decisions/${decisionId}/structuring`
  );
}

export async function updateStructuredFindings(
  decisionId: number,
  data: {
    facts?: string[];
    assumptions?: string[];
    feelings?: string[];
    pros?: string[];
    cons?: string[];
    mixed_points?: string[];
    contradictions?: string[];
    unknowns?: string[];
    summary?: string;
    private_feedback?: PrivateTranscriptFeedback;
    mark_reviewed?: boolean;
  }
): Promise<StructuringResponse> {
  return fetchApi<StructuringResponse>(
    `/api/decisions/${decisionId}/structuring`,
    {
      method: "PATCH",
      body: JSON.stringify(data),
    }
  );
}

// ==========================================
// Gap Detection & Resolution API (Phase 7)
// ==========================================

export type GapImportance = "critical" | "high" | "medium" | "low";
export type GapResolutionMethod = "ask_user" | "web_research";
export type GapStatus = "pending" | "answered" | "skipped" | "research_queued" | "researched";

export interface GapItem {
  id: string;
  question: string;
  reason: string;
  importance: GapImportance;
  priority_score: number;
  affected_options: string[];
  recommended_resolution_method: GapResolutionMethod;
  status: GapStatus;
  answer?: string | null;
  research_query?: string | null;
  source_origin?: string | null;
  title?: string | null;
  gap_type?: string | null;
  affected_dimensions?: string[];
  source_spans?: string[];
  derived_from?: string[];
  discovery_reason?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface GapsResponse {
  decision_id: number;
  gaps: GapItem[];
  detected_at?: string | null;
  total_gaps: number;
  pending_count: number;
  answered_count: number;
  skipped_count: number;
  research_queued_count: number;
  researched_count?: number;
  message?: string | null;
}

export async function detectGaps(
  decisionId: number,
  forceMock: boolean = false
): Promise<GapsResponse> {
  const query = forceMock ? "?force_mock=true" : "";
  return fetchApi<GapsResponse>(
    `/api/decisions/${decisionId}/gaps/detect${query}`,
    {
      method: "POST",
    }
  );
}

export async function getGaps(decisionId: number): Promise<GapsResponse> {
  return fetchApi<GapsResponse>(`/api/decisions/${decisionId}/gaps`);
}

export async function answerGap(
  decisionId: number,
  gapId: string,
  answer?: string,
  skip: boolean = false
): Promise<GapItem> {
  return fetchApi<GapItem>(
    `/api/decisions/${decisionId}/gaps/${gapId}/answer`,
    {
      method: "POST",
      body: JSON.stringify({ answer, skip }),
    }
  );
}

export async function queueGapResearch(
  decisionId: number,
  gapId: string,
  customQuery?: string
): Promise<GapItem> {
  return fetchApi<GapItem>(
    `/api/decisions/${decisionId}/gaps/${gapId}/research`,
    {
      method: "POST",
      body: JSON.stringify({
        resolution_method: "web_research",
        custom_query: customQuery,
        execute: false,
      }),
    }
  );
}

// ==========================================
// Web Research & Verification API (Phase 8)
// ==========================================

export type ReliabilityLabel =
  | "primary_source"
  | "secondary_source"
  | "community_opinion"
  | "low_confidence";

export type EvidenceConsensus =
  | "corroborated"
  | "single_source"
  | "conflicting_evidence"
  | "unsupported";

export interface ResearchSourceItem {
  source_title: string;
  url: string;
  retrieval_timestamp: string;
  relevant_claims: string[];
  reliability_label: ReliabilityLabel;
}

export interface ResearchClaimItem {
  claim: string;
  sources_count: number;
  evidence_type: string;
  consensus: EvidenceConsensus;
  is_verified: boolean;
}

export interface ResearchFindingItem {
  id: string;
  gap_id: string;
  question: string;
  narrow_query: string;
  synthesis: string;
  consensus: EvidenceConsensus;
  is_verified: boolean;
  sources: ResearchSourceItem[];
  claims: ResearchClaimItem[];
  created_at: string;
}

export interface ResearchExecuteResponse {
  decision_id: number;
  gap_id: string;
  finding: ResearchFindingItem;
  updated_gap: GapItem;
  message?: string | null;
}

export interface DecisionResearchResponse {
  decision_id: number;
  requests: Array<{
    gap_id: string;
    query: string;
    status: string;
    queued_at?: string;
    executed_at?: string;
    finding_id?: string;
  }>;
  findings: ResearchFindingItem[];
  total_findings: number;
}

export async function executeGapResearch(
  decisionId: number,
  gapId: string,
  customQuery?: string,
  forceMock: boolean = false
): Promise<ResearchExecuteResponse> {
  const params = new URLSearchParams();
  if (customQuery) params.append("custom_query", customQuery);
  if (forceMock) params.append("force_mock", "true");
  const q = params.toString() ? `?${params.toString()}` : "";

  return fetchApi<ResearchExecuteResponse>(
    `/api/decisions/${decisionId}/gaps/${gapId}/research/execute${q}`,
    {
      method: "POST",
    }
  );
}

export async function getDecisionResearch(
  decisionId: number
): Promise<DecisionResearchResponse> {
  return fetchApi<DecisionResearchResponse>(
    `/api/decisions/${decisionId}/research`
  );
}

// ==========================================
// Thinking Frameworks (Phase 9)
// ==========================================

export interface HatPerspective {
  hat: string;
  name: string;
  color: string;
  focus: string;
  points: string[];
  key_takeaway?: string | null;
}

export interface SixHatsAnalysis {
  applicable: boolean;
  inapplicability_reason?: string | null;
  hats: Record<string, HatPerspective>;
  synthesis?: string | null;
}

export interface SWOTItem {
  id: string;
  text: string;
  impact: "high" | "medium" | "low";
  source_reference?: string | null;
}

export interface SWOTAnalysis {
  applicable: boolean;
  inapplicability_reason?: string | null;
  strengths: SWOTItem[];
  weaknesses: SWOTItem[];
  opportunities: SWOTItem[];
  threats: SWOTItem[];
  strategic_implications: string[];
}

export interface CanonicalDecisionResult {
  winner_option_id: string;
  winner_option_name: string;
  winner_score: number;
  winner_rank: number;
  total_options_evaluated: number;
  domain: string;
  margin_over_runner_up?: number | null;
  unresolved_gaps_count: number;
  critical_unresolved_gaps: string[];
  decision_status: "READY" | "CONDITIONAL" | string;
  conditions_precedent: string[];
  calculated_at?: string;
  is_stale?: boolean;
}

export interface MatrixCriterion {
  id: string;
  name: string;
  weight: number;
  description?: string;
}

export interface MatrixOption {
  id: string;
  name: string;
  description?: string;
  origin?: "original" | "derived" | "imported" | string;
  derived_from?: string[];
  derivation_reason?: string | null;
}

export interface MatrixScoreItem {
  option_id: string;
  criterion_id: string;
  rating: number;
  notes?: string | null;
  reason?: string | null;
  supporting_finding_ids?: string[];
  supporting_gap_ids?: string[];
  supporting_evidence_ids?: string[];
  status?: string;
}

export interface MatrixResultOption {
  option_id: string;
  option_name: string;
  weighted_score: number;
  normalized_score: number;
  rank: number;
  criteria_scores: Record<string, number>;
  criteria_weighted_scores: Record<string, number>;
}

export interface DecisionMatrixAnalysis {
  applicable: boolean;
  inapplicability_reason?: string | null;
  scale_min: number;
  scale_max: number;
  criteria: MatrixCriterion[];
  options: MatrixOption[];
  ratings: MatrixScoreItem[];
  results: MatrixResultOption[];
  winner_option_id?: string | null;
  winner_option_name?: string | null;
  sensitivity_notes?: string | null;
  canonical_result?: CanonicalDecisionResult | null;
  domain?: string;
  is_stale?: boolean;
  override?: {
    overridden_winner: string;
    reason: string;
    timestamp: string;
    previous_winner?: string;
    overridden_by?: string;
  } | null;
}

export interface MatrixEvaluationRequest {
  criteria: MatrixCriterion[];
  options: MatrixOption[];
  ratings: MatrixScoreItem[];
  scale_min?: number;
  scale_max?: number;
}

export interface MatrixEvaluationResponse {
  valid: boolean;
  scale_min: number;
  scale_max: number;
  total_weight: number;
  criteria: MatrixCriterion[];
  options: MatrixOption[];
  ratings: MatrixScoreItem[];
  results: MatrixResultOption[];
  winner_option_id?: string | null;
  winner_option_name?: string | null;
}

export interface WhyStep {
  step_number: number;
  why_question: string;
  answer: string;
  is_known_fact: boolean;
  evidence_reference?: string | null;
}

export interface FiveWhysAnalysis {
  applicable: boolean;
  inapplicability_reason?: string | null;
  problem_statement: string;
  steps: WhyStep[];
  root_cause?: string | null;
  is_root_cause_verified: boolean;
  countermeasures: string[];
}

export interface DecisionTreeBranch {
  branch_id: string;
  label: string;
  probability?: number | null;
  is_probability_estimated: boolean;
  payoff?: number | null;
  payoff_unit?: string | null;
  outcome_description: string;
  sub_branches?: DecisionTreeBranch[];
}

export interface DecisionTreeNode {
  node_id: string;
  node_type: "decision" | "chance" | "terminal";
  label: string;
  description?: string;
  branches: DecisionTreeBranch[];
  expected_value?: number | null;
}

export interface DecisionTreeAnalysis {
  applicable: boolean;
  inapplicability_reason?: string | null;
  root_question: string;
  nodes: DecisionTreeNode[];
  has_deterministic_probabilities: boolean;
  expected_values_by_option: Record<string, number>;
  probabilities_note: string;
  best_expected_value_option?: string | null;
}

export interface FrameworkAnalysisRequest {
  selected_frameworks?: string[];
  matrix_custom_criteria?: MatrixCriterion[];
  matrix_custom_options?: MatrixOption[];
  matrix_custom_ratings?: MatrixScoreItem[];
  force_mock?: boolean;
}

export interface RecommendedTechnique {
  framework_id: string;
  role: string;
  role_label: string;
  validation_reason: string;
  priority: number;
}

export interface FrameworkAnalysisResponse {
  decision_id: number;
  evaluated_at: string;
  selected_frameworks: string[];
  recommended_framework?: string | null;
  recommended_techniques?: RecommendedTechnique[];
  methodology_rationale?: string | null;
  six_hats?: SixHatsAnalysis | null;
  swot?: SWOTAnalysis | null;
  decision_matrix?: DecisionMatrixAnalysis | null;
  five_whys?: FiveWhysAnalysis | null;
  decision_tree?: DecisionTreeAnalysis | null;
  summary_insights: string[];
  canonical_result?: CanonicalDecisionResult | null;
  domain?: string;
  is_stale?: boolean;
  message?: string | null;
}

export async function evaluateFrameworks(
  decisionId: number,
  request?: FrameworkAnalysisRequest
): Promise<FrameworkAnalysisResponse> {
  return fetchApi<FrameworkAnalysisResponse>(
    `/api/decisions/${decisionId}/analysis`,
    {
      method: "POST",
      body: JSON.stringify(request || {}),
    }
  );
}

export async function getFrameworkAnalysis(
  decisionId: number,
  autoRun: boolean = false,
  forceMock: boolean = false
): Promise<FrameworkAnalysisResponse> {
  const params = new URLSearchParams();
  if (autoRun) params.append("auto_run", "true");
  if (forceMock) params.append("force_mock", "true");
  const q = params.toString() ? `?${params.toString()}` : "";

  return fetchApi<FrameworkAnalysisResponse>(
    `/api/decisions/${decisionId}/analysis${q}`
  );
}

export async function evaluateMatrixScores(
  decisionId: number,
  request: MatrixEvaluationRequest
): Promise<MatrixEvaluationResponse> {
  return fetchApi<MatrixEvaluationResponse>(
    `/api/decisions/${decisionId}/analysis/matrix/evaluate`,
    {
      method: "POST",
      body: JSON.stringify(request),
    }
  );
}

// ==========================================
// Phase 10: Decision Synthesis & Roadmap Types
// ==========================================

export interface AlternativeOption {
  name: string;
  description: string;
  pros: string[];
  cons: string[];
  tradeoffs: string;
  is_recommended: boolean;
  why_not_recommended?: string | null;
}

export interface SupportingEvidenceItem {
  claim: string;
  source_title?: string | null;
  source_url?: string | null;
  evidence_type: "user_fact" | "research_claim" | "framework_metric" | string;
  reliability?: "high" | "medium" | "low" | string | null;
}

export interface AssumptionItem {
  assumption: string;
  is_verified: boolean;
  impact_if_false: string;
}

export interface RiskMitigationItem {
  risk: string;
  severity: "low" | "medium" | "high" | "critical" | string;
  mitigation: string;
  contingency_plan: string;
}

export interface CounterargumentItem {
  argument: string;
  rebuttal_or_concession: string;
}

export interface ConfidenceAssessment {
  level: "high" | "medium" | "low" | string;
  score: number;
  rationale: string;
  limitations: string[];
  status?: "READY" | "CONDITIONAL" | string;
  conditions_precedent?: string[];
}

export interface RoadmapTask {
  task_id: string;
  title: string;
  description?: string;
  owner_role?: string;
  timeline?: string;
  dependencies?: string[];
  success_criteria?: string;
  is_completed?: boolean;
  source_type?: string;
  source_ids?: string[];
  depends_on_gap_ids?: string[];
  depends_on_risk_ids?: string[];
  depends_on_condition_ids?: string[];
  reason?: string;
}

export interface RoadmapPhase {
  phase_id: string;
  title: string;
  timeline: string;
  description?: string;
  tasks: RoadmapTask[];
}

export interface RoadmapData {
  title: string;
  phases: RoadmapPhase[];
  start_date?: string;
  kickoff_date?: string;
}

export interface ReceiptLineItem {
  item_name: string;
  category: string;
  unit_basis: string;
  amount_inr: string;
  rationale: string;
}

export interface BlunderReceipt {
  receipt_id: string;
  decision_type: string;
  total_capital_at_risk: string;
  line_items: ReceiptLineItem[];
  currency?: string;
  audit_standard?: string;
}

export interface BlunderShield {
  capital_at_risk_saved: string;
  developer_sprints_saved: string;
  prevented_fatal_trap: string;
  risk_reduction_rationale: string;
  receipt?: BlunderReceipt | null;
}

export interface DecisionSynthesis {
  decision_id: number;
  synthesis_type: "recommendation" | "conditional_next_step" | string;
  headline: string;
  recommendation_text: string;
  conditional_triggers: string[];
  alternatives_considered: AlternativeOption[];
  supporting_evidence: SupportingEvidenceItem[];
  assumptions: AssumptionItem[];
  risks_and_mitigations: RiskMitigationItem[];
  counterarguments: CounterargumentItem[];
  confidence_assessment: ConfidenceAssessment;
  roadmap: RoadmapData;
  created_at: string;
  version: number;
  canonical_result?: CanonicalDecisionResult | null;
  domain?: string;
  is_stale?: boolean;
  blunder_shield?: BlunderShield | null;
  override?: {
    overridden_winner: string;
    reason: string;
    timestamp: string;
    previous_winner?: string;
    overridden_by?: string;
  } | null;
}

export interface SynthesisRequest {
  user_priorities?: string[];
  force_mock?: boolean;
}

export interface RoadmapUpdateRequest {
  title?: string;
  phases: RoadmapPhase[];
}

export interface SnapshotSummary {
  id: number;
  decision_id: number;
  version: number;
  title: string;
  synthesis_type: string;
  headline: string;
  created_at: string;
}

export interface SnapshotDetail {
  id: number;
  decision_id: number;
  version: number;
  title: string;
  synthesis_type: string;
  headline: string;
  recommendation: DecisionSynthesis;
  framework_snapshot: Record<string, unknown>;
  input_snapshot: Record<string, unknown>;
  gaps_snapshot: Record<string, unknown>;
  research_snapshot: Record<string, unknown>;
  user_priorities: string[];
  created_at: string;
}

export async function synthesizeDecision(
  decisionId: number,
  request?: SynthesisRequest
): Promise<DecisionSynthesis> {
  return fetchApi<DecisionSynthesis>(
    `/api/decisions/${decisionId}/synthesis`,
    {
      method: "POST",
      body: JSON.stringify(request || {}),
    }
  );
}

export async function getDecisionSynthesis(
  decisionId: number
): Promise<DecisionSynthesis> {
  return fetchApi<DecisionSynthesis>(
    `/api/decisions/${decisionId}/synthesis`
  );
}

export async function recordDecisionOverride(
  decisionId: number,
  payload: {
    overridden_winner?: string;
    reason?: string;
    revert_to_ai?: boolean;
  }
): Promise<DecisionSynthesis> {
  return fetchApi<DecisionSynthesis>(
    `/api/decisions/${decisionId}/synthesis/override`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    }
  );
}

export async function getAnalysisSnapshots(
  decisionId: number
): Promise<SnapshotSummary[]> {
  return fetchApi<SnapshotSummary[]>(
    `/api/decisions/${decisionId}/synthesis/snapshots`
  );
}

export async function getAnalysisSnapshotDetail(
  decisionId: number,
  snapshotId: number
): Promise<SnapshotDetail> {
  return fetchApi<SnapshotDetail>(
    `/api/decisions/${decisionId}/synthesis/snapshots/${snapshotId}`
  );
}

export async function getActiveRoadmap(
  decisionId: number
): Promise<RoadmapData> {
  return fetchApi<RoadmapData>(
    `/api/decisions/${decisionId}/roadmap`
  );
}

export async function updateActiveRoadmap(
  decisionId: number,
  request: RoadmapUpdateRequest
): Promise<RoadmapData> {
  return fetchApi<RoadmapData>(
    `/api/decisions/${decisionId}/roadmap`,
    {
      method: "PUT",
      body: JSON.stringify(request),
    }
  );
}

export interface ReportExportResponse {
  decision_id: number;
  title: string;
  format: string;
  content: string;
}

export interface SaveReportResponse {
  attachment_id: number;
  filename: string;
  pdf_filename?: string;
  latex_filename?: string;
  file_size: number;
  content: string;
  created_at: string;
  message: string;
}

export async function exportDecisionReport(
  decisionId: number,
  format: "markdown" | "json" | "latex" = "markdown"
): Promise<ReportExportResponse> {
  return fetchApi<ReportExportResponse>(
    `/api/decisions/${decisionId}/export?format=${format}`
  );
}

export async function downloadDecisionExportBlob(
  decisionId: number,
  format: "pdf" | "latex" | "markdown" | "json"
): Promise<Blob> {
  const token = getStoredToken();
  const url = `${API_BASE_URL}/api/decisions/${decisionId}/export?format=${format}&download=true`;
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    throw new Error(`Download failed with status ${response.status}`);
  }
  return response.blob();
}

export async function saveDecisionReportExport(
  decisionId: number
): Promise<SaveReportResponse> {
  return fetchApi<SaveReportResponse>(
    `/api/decisions/${decisionId}/export/save`,
    {
      method: "POST",
    }
  );
}

// ==========================================
// Post-Decision Follow-up & Outcomes API
// ==========================================

export interface DecisionOutcome {
  id: number;
  decision_id: number;
  owner_id: number;
  implementation_status: "implemented_as_recommended" | "pivoted_to_alternative" | "delayed" | "abandoned" | string;
  chosen_option: string;
  utility_rating: number;
  predicted_vs_actual: Record<string, any>;
  unexpected_challenges: string[];
  what_worked_well: string;
  lessons_learned: string;
  would_recommend_tool: boolean;
  days_since_decision: number;
  created_at: string;
  updated_at: string;
}

export interface DecisionOutcomeCreate {
  implementation_status?: string;
  chosen_option?: string;
  utility_rating: number;
  predicted_vs_actual?: Record<string, any>;
  unexpected_challenges?: string[];
  what_worked_well?: string;
  lessons_learned?: string;
  would_recommend_tool?: boolean;
  days_since_decision?: number;
}

export interface FolderOutcomesInsights {
  total_decisions: number;
  total_outcomes_recorded: number;
  average_utility_rating: number;
  implementation_rate_pct: number;
  common_lessons: string[];
  unforeseen_pitfalls: string[];
}

export async function getDecisionOutcomes(decisionId: number): Promise<DecisionOutcome[]> {
  return fetchApi<DecisionOutcome[]>(`/api/decisions/${decisionId}/outcomes`);
}

export async function getLatestDecisionOutcome(decisionId: number): Promise<DecisionOutcome | null> {
  return fetchApi<DecisionOutcome | null>(`/api/decisions/${decisionId}/outcomes/latest`);
}

export async function createDecisionOutcome(
  decisionId: number,
  data: DecisionOutcomeCreate
): Promise<DecisionOutcome> {
  return fetchApi<DecisionOutcome>(`/api/decisions/${decisionId}/outcomes`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function deleteDecisionOutcome(
  decisionId: number,
  outcomeId: number
): Promise<void> {
  return fetchApi<void>(`/api/decisions/${decisionId}/outcomes/${outcomeId}`, {
    method: "DELETE",
  });
}

export async function getFolderOutcomesInsights(
  folderId: number
): Promise<FolderOutcomesInsights> {
  return fetchApi<FolderOutcomesInsights>(`/api/folders/${folderId}/outcomes/insights`);
}


// --- Workspace & Folder Collaborators ---
export interface WorkspaceMember {
  id: number;
  folder_id: number;
  user_id?: number | null;
  email: string;
  display_name?: string | null;
  role: string;
  authority_role: string;
  status: string;
  created_at: string;
}

export async function getFolderMembers(folderId: number): Promise<WorkspaceMember[]> {
  return fetchApi<WorkspaceMember[]>(`/api/folders/${folderId}/members`);
}

export async function addFolderMember(
  folderId: number,
  data: {
    email: string;
    display_name?: string;
    role?: string;
    authority_role?: string;
  }
): Promise<WorkspaceMember> {
  return fetchApi<WorkspaceMember>(`/api/folders/${folderId}/members`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function removeFolderMember(
  folderId: number,
  memberId: number
): Promise<{ status: string; id: number }> {
  return fetchApi<{ status: string; id: number }>(
    `/api/folders/${folderId}/members/${memberId}`,
    {
      method: "DELETE",
    }
  );
}

export async function getDecisionMembers(decisionId: number): Promise<WorkspaceMember[]> {
  return fetchApi<WorkspaceMember[]>(`/api/decisions/${decisionId}/members`);
}


// --- Meeting Takeaways & Executive Minutes API ---
export interface ActionItem {
  task: string;
  owner: string;
  priority: "low" | "medium" | "high" | "critical";
  deadline: string;
}

export interface SilentRiskItem {
  role: string;
  category: string;
  note: string;
  severity: "low" | "medium" | "high" | "critical";
}

export interface MeetingTakeawaysResponse {
  decision_id: number;
  meeting_title: string;
  executive_summary: string;
  decisions_made: string[];
  hidden_risks: SilentRiskItem[];
  action_items: ActionItem[];
  unresolved_questions: string[];
  slack_markdown: string;
  email_body: string;
}

export async function getMeetingTakeaways(
  decisionId: number,
  payload?: {
    notes?: any[];
    transcript?: string;
    agenda?: string;
    force_mock?: boolean;
  }
): Promise<MeetingTakeawaysResponse> {
  return fetchApi<MeetingTakeawaysResponse>(`/api/decisions/${decisionId}/takeaways`, {
    method: "POST",
    body: JSON.stringify(payload || {}),
  });
}

export interface RagSearchResultItem {
  id: string;
  content: string;
  score: number;
  document_name?: string;
  metadata?: Record<string, any>;
}

export interface RagQueryResponse {
  decision_id: number;
  query: string;
  count: number;
  results: RagSearchResultItem[];
}

export interface RagStatusResponse {
  decision_id: number;
  has_indexed_documents: boolean;
  chunk_count: number;
  storage_engine: string;
  document_count?: number;
  embedding_model?: string | null;
  semantic?: boolean;
  stale_chunks?: number;
}

export interface RagCitation {
  index: number;
  chunk_id: string;
  document_name: string;
  attachment_id?: number | null;
  content: string;
  score: number;
}

export interface RagAskResponse {
  decision_id: number;
  question: string;
  answer: string;
  covered: boolean;
  citations: RagCitation[];
  documents_used: number;
  documents_indexed: number;
  engine: string;
  embedding_model?: string | null;
  semantic: boolean;
}

export interface RagReindexResponse {
  decisions_reindexed: number;
  chunk_count: number;
  embedding_model?: string | null;
  semantic: boolean;
  failed_decision_ids: number[];
}

/** Ask a question; the answer is built only from this decision's uploaded documents, with numbered citations. */
export interface DecisionAskResponse {
  question: string;
  answer: string;
  grounded_sources: string[];
  provider: string;
}

/** Ask a follow-up or what-if question grounded in the full decision record. */
export async function askDecisionQuestion(
  decisionId: number,
  question: string,
  history?: Array<{ role: string; content: string }>
): Promise<DecisionAskResponse> {
  return fetchApi<DecisionAskResponse>(`/api/decisions/${decisionId}/ask`, {
    method: "POST",
    body: JSON.stringify({ question, history }),
  });
}

export async function askDecisionDocuments(
  decisionId: number,
  question: string,
  topK: number = 5
): Promise<RagAskResponse> {
  return fetchApi<RagAskResponse>(`/api/decisions/${decisionId}/rag/ask`, {
    method: "POST",
    body: JSON.stringify({ question, top_k: topK }),
  });
}

/** Rebuild the document index for one decision. */
export async function reindexDecisionRag(decisionId: number): Promise<RagReindexResponse> {
  return fetchApi<RagReindexResponse>(`/api/decisions/${decisionId}/rag/reindex`, {
    method: "POST",
  });
}

/** Rebuild the document index for all of the signed-in user's decisions (run once after enabling embeddings). */
export async function reindexAllRag(): Promise<RagReindexResponse> {
  return fetchApi<RagReindexResponse>(`/api/rag/reindex`, {
    method: "POST",
  });
}

export async function queryDecisionRag(
  decisionId: number,
  query: string,
  topK: number = 3
): Promise<RagQueryResponse> {
  return fetchApi<RagQueryResponse>(`/api/decisions/${decisionId}/rag/query`, {
    method: "POST",
    body: JSON.stringify({ query, top_k: topK }),
  });
}

export async function getDecisionRagStatus(
  decisionId: number
): Promise<RagStatusResponse> {
  return fetchApi<RagStatusResponse>(`/api/decisions/${decisionId}/rag/status`, {
    method: "GET",
  });
}

// ==========================================
// Google Meet Bot & Private Chat Types & API
// ==========================================

export interface GoogleMeetBotSession {
  id: number;
  decision_id: number;
  meet_url: string;
  bot_name: string;
  status: "connecting" | "active" | "transcribing" | "completed" | "failed";
  language: string;
  recording_enabled: boolean;
  distraction_filtering_enabled: boolean;
  started_at: string;
  ended_at?: string | null;
  raw_transcript: string;
  cleaned_transcript: string;
  participant_count: number;
  private_chat_token: string;
  private_chat_url?: string | null;
  private_message_count: number;
  runner_note?: string | null;
  audio_chunks_received?: number;
  pending_chunks?: number;
  buffered_seconds?: number;
  created_at: string;
  updated_at: string;
}

export interface PrivateChatMessage {
  id: number;
  decision_id: number;
  session_id?: number | null;
  author_name: string;
  author_role: string;
  is_anonymous: boolean;
  category: "concern" | "fact" | "opinion" | "alternative" | "constraint";
  message: string;
  bot_response: string;
  impact_level: "critical" | "high" | "medium" | "low";
  status: string;
  created_at: string;
}

export interface BotFinishAndAnalyzeResponse {
  session: GoogleMeetBotSession;
  transcript: string;
  tangents_filtered_count: number;
  signal_ratio: number;
  private_inputs_count: number;
  structured_findings?: any;
  message: string;
}

export interface PublicBotInviteInfo {
  session_id: number;
  decision_id: number;
  decision_title: string;
  meet_url: string;
  bot_name: string;
  status: string;
  token: string;
}

/** Dispatch DecisionLens Bot to join a Google Meet call */
export async function joinGoogleMeetBot(
  decisionId: number,
  meetUrl: string,
  botName: string = "DecisionLens Bot",
  language: string = "en",
  forceNew: boolean = true
): Promise<GoogleMeetBotSession> {
  return fetchApi<GoogleMeetBotSession>(`/api/decisions/${decisionId}/bot/join-meet`, {
    method: "POST",
    body: JSON.stringify({
      meet_url: meetUrl,
      bot_name: botName,
      language: language,
      force_new: forceNew,
    }),
  });
}

/** Get all Google Meet bot sessions for a decision */
export async function getBotSessions(decisionId: number): Promise<GoogleMeetBotSession[]> {
  return fetchApi<GoogleMeetBotSession[]>(`/api/decisions/${decisionId}/bot/sessions`);
}

/** Get a specific bot session */
export async function getBotSession(decisionId: number, sessionId: number): Promise<GoogleMeetBotSession> {
  return fetchApi<GoogleMeetBotSession>(`/api/decisions/${decisionId}/bot/sessions/${sessionId}`);
}

/** Stream speech transcript chunk into the bot session */
export async function sendBotSpeechStream(
  decisionId: number,
  sessionId: number,
  text: string,
  speaker: string = "Speaker",
  timestamp?: string
): Promise<GoogleMeetBotSession> {
  return fetchApi<GoogleMeetBotSession>(`/api/decisions/${decisionId}/bot/sessions/${sessionId}/speech-stream`, {
    method: "POST",
    body: JSON.stringify({ text, speaker, timestamp }),
  });
}

/** Send private message to the bot as an authenticated participant */
export async function sendPrivateChatMessage(
  decisionId: number,
  sessionId: number,
  message: string,
  category: "concern" | "fact" | "opinion" | "alternative" | "constraint" = "concern",
  authorRole: string = "Participant",
  isAnonymous: boolean = true,
  impactLevel: "critical" | "high" | "medium" | "low" = "high"
): Promise<PrivateChatMessage> {
  return fetchApi<PrivateChatMessage>(`/api/decisions/${decisionId}/bot/sessions/${sessionId}/private-chat`, {
    method: "POST",
    body: JSON.stringify({
      message,
      category,
      author_role: authorRole,
      is_anonymous: isAnonymous,
      impact_level: impactLevel,
    }),
  });
}

/** Get private chat messages for a decision session */
export async function getPrivateChatMessages(
  decisionId: number,
  sessionId: number
): Promise<PrivateChatMessage[]> {
  return fetchApi<PrivateChatMessage[]>(`/api/decisions/${decisionId}/bot/sessions/${sessionId}/private-chat`);
}

/** Finish Google Meet call, filter distractions, and execute DecisionLens analysis */
export async function finishBotMeetingAndAnalyze(
  decisionId: number,
  sessionId: number
): Promise<BotFinishAndAnalyzeResponse> {
  return fetchApi<BotFinishAndAnalyzeResponse>(
    `/api/decisions/${decisionId}/bot/sessions/${sessionId}/finish-and-analyze`,
    {
      method: "POST",
    }
  );
}

/** Lookup public meeting context for invite link (token-based, no auth) */
export async function getPublicBotInviteInfo(token: string): Promise<PublicBotInviteInfo> {
  return fetchApi<PublicBotInviteInfo>(`/api/bot/invite/${token}`);
}

/** Send confidential message to bot using token (no auth required) */
export async function sendPublicPrivateChatMessage(
  token: string,
  message: string,
  category: "concern" | "fact" | "opinion" | "alternative" | "constraint" = "concern",
  authorRole: string = "Participant",
  isAnonymous: boolean = true,
  authorName: string = "Anonymous"
): Promise<PrivateChatMessage> {
  return fetchApi<PrivateChatMessage>(`/api/bot/invite/${token}/chat`, {
    method: "POST",
    body: JSON.stringify({
      message,
      category,
      author_role: authorRole,
      is_anonymous: isAnonymous,
      author_name: authorName,
    }),
  });
}

/** Get participant token-based chat history */
export async function getPublicChatHistory(token: string): Promise<PrivateChatMessage[]> {
  return fetchApi<PrivateChatMessage[]>(`/api/bot/invite/${token}/history`);
}

/** Share missing information gaps to a Slack Incoming Webhook */
export async function shareGapsToSlack(
  decisionId: number,
  webhookUrl: string,
  includeResolved = false
): Promise<{ sent: boolean; gaps_shared: number; message: string }> {
  return fetchApi<{ sent: boolean; gaps_shared: number; message: string }>(
    `/api/decisions/${decisionId}/gaps/share-slack`,
    {
      method: "POST",
      body: JSON.stringify({
        webhook_url: webhookUrl,
        include_resolved: includeResolved,
      }),
    }
  );
}

export interface LiveCostReceiptItem {
  item_name: string;
  category: string;
  value_display: string;
  status: "verified" | "gap_pending" | "context";
  source_stage: string;
}

export interface SmartCalibratorControl {
  key: string;
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step: number;
}

export interface LiveCostReceiptResponse {
  as_of_date: string;
  pricing_source: string;
  ledger_title: string;
  decision_archetype: string;
  is_financial: boolean;
  currency: string;
  summary_label: string;
  summary_value: string;
  recommended_option: string;
  stage_connection: {
    stage1_sources: string[];
    stage2_facts_count: number;
    stage2_resolved_gaps: number;
    stage2_open_gaps: number;
    stage3_winner: string;
    stage3_score: number | null;
  };
  items: LiveCostReceiptItem[];
  calibrator_controls: SmartCalibratorControl[];
  sources: string[];
}

/** Fetch today's live market pricing receipt for a decision */
export async function fetchLiveCostReceipt(decisionId: number): Promise<LiveCostReceiptResponse> {
  return fetchApi<LiveCostReceiptResponse>(`/api/decisions/${decisionId}/live-cost-receipt`, {
    method: "POST",
  });
}


