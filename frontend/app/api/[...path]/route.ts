import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import type {
  Decision,
  Folder,
  Attachment,
  GapItem,
  StructuredFindings,
  FrameworkAnalysisResponse,
  DecisionSynthesis,
  RoadmapData,
  DecisionOutcome,
  WorkspaceMember,
  GoogleMeetBotSession,
  PrivateChatMessage,
} from "@/lib/api";
import {
  getStore,
  getFolderDecisionCount,
  createAuthToken,
  verifyAuthToken,
  hashPassword,
  verifyPassword,
  toPublicUser,
  type UserRecord,
} from "@/lib/server/store";
import {
  computeMautMatrix,
  runStructuringPipeline,
  runGapDetectionPipeline,
  runWebResearchPipeline,
  runFrameworkAnalysisPipeline,
  runSynthesisPipeline,
  indexDecisionRag,
  queryDecisionRagChunks,
  askRagDocuments,
  runDecisionAsk,
  filterTranscriptTangentsHeuristic,
  runMeetingTakeaways,
  runLiveCostReceipt,
  buildReportMarkdown,
  buildReportLatex,
  buildSimplePdfBuffer,
} from "@/lib/server/pipelines";
import { resolveApiKey, resolveModel } from "@/lib/server/gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

function errJson(detail: string, status = 400) {
  return NextResponse.json({ detail }, { status });
}

async function readJsonBody<T = Record<string, any>>(req: NextRequest): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

function extractToken(req: NextRequest): string | null {
  const auth = req.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const cookieToken =
    req.cookies.get("decisionlens_token")?.value ||
    req.cookies.get("access_token")?.value;
  if (cookieToken) return cookieToken;
  const queryToken = req.nextUrl.searchParams.get("token");
  if (queryToken) return queryToken;
  return null;
}

function resolveCurrentUser(req: NextRequest, allowPrebuiltFallback = false): UserRecord | null {
  const store = getStore();
  const token = extractToken(req);
  if (token) {
    const verified = verifyAuthToken(token, "access");
    if (verified) {
      const found = store.users.get(verified.userId);
      if (found) return found;
    }
  }
  if (allowPrebuiltFallback) {
    return store.users.get(1) ?? null;
  }
  return null;
}

function getDecisionAttachments(decisionId: number): Attachment[] {
  const store = getStore();
  const list: Attachment[] = [];
  for (const att of Array.from(store.attachments.values())) {
    if (att.decision_id === decisionId) list.push(att);
  }
  return list.sort((a, b) => a.id - b.id);
}

function buildGapsResponse(decision: Decision) {
  const raw = (decision.gaps || {}) as { gaps?: GapItem[]; detected_at?: string | null };
  const gaps = Array.isArray(raw.gaps) ? raw.gaps : [];
  return {
    decision_id: decision.id,
    gaps,
    detected_at: raw.detected_at ?? null,
    total_gaps: gaps.length,
    pending_count: gaps.filter((g) => g.status === "pending").length,
    answered_count: gaps.filter((g) => g.status === "answered").length,
    skipped_count: gaps.filter((g) => g.status === "skipped").length,
    research_queued_count: gaps.filter((g) => g.status === "research_queued").length,
    researched_count: gaps.filter((g) => g.status === "researched").length,
  };
}

function formatAiError(err: unknown): NextResponse {
  const msg = err instanceof Error ? err.message : "AI service error";
  const status = msg.toLowerCase().includes("api key not configured") ? 503 : 500;
  return errJson(msg, status);
}

async function handleRequest(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<NextResponse> {
  const { path: segments } = await context.params;
  const method = req.method.toUpperCase();
  const store = getStore();
  const now = new Date().toISOString();

  // ------------------------------------------------------------
  // 1. Health
  // ------------------------------------------------------------
  if (segments.length === 1 && segments[0] === "health" && method === "GET") {
    return json({
      status: "ok",
      project: process.env.PROJECT_NAME || "DecisionLens",
      environment: process.env.ENVIRONMENT || "development",
      version: "1.0.0-node",
      storage_ready: true,
    });
  }

  // ------------------------------------------------------------
  // 2. Auth & Prebuilt SSO Routes
  // ------------------------------------------------------------
  if (segments[0] === "auth") {
    const sub = segments[1];

    if (sub === "register" && method === "POST") {
      const body = await readJsonBody<{ email?: string; password?: string }>(req);
      const email = (body.email || "").trim().toLowerCase();
      const password = body.password || "";
      if (!email || !email.includes("@")) {
        return errJson("Please provide a valid email address", 400);
      }
      if (password.length < 8) {
        return errJson("Password must be at least 8 characters", 400);
      }
      for (const u of Array.from(store.users.values())) {
        if (u.email === email) {
          return errJson("An account with this email already exists", 400);
        }
      }
      const id = store.nextUserId++;
      const displayName = email
        .split("@")[0]
        .replace(/[._-]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
      const newUser: UserRecord = {
        id,
        email,
        display_name: displayName,
        oauth_provider: null,
        avatar_url: null,
        created_at: now,
        password_hash: hashPassword(password),
      };
      store.users.set(id, newUser);
      const token = createAuthToken(id, "access");
      return json(
        { access_token: token, token_type: "bearer", user: toPublicUser(newUser) },
        201
      );
    }

    if (sub === "login" && method === "POST") {
      const body = await readJsonBody<{ email?: string; password?: string }>(req);
      const email = (body.email || "").trim().toLowerCase();
      const password = body.password || "";
      let found: UserRecord | undefined;
      for (const u of Array.from(store.users.values())) {
        if (u.email === email) {
          found = u;
          break;
        }
      }
      if (!found || !verifyPassword(password, found.password_hash)) {
        return errJson("Incorrect email or password", 401);
      }
      const token = createAuthToken(found.id, "access");
      return json({
        access_token: token,
        token_type: "bearer",
        user: toPublicUser(found),
      });
    }

    if (sub === "me" && method === "GET") {
      const user = resolveCurrentUser(req, false);
      if (!user) return errJson("Not authenticated", 401);
      return json(toPublicUser(user));
    }

    if (sub === "me" && method === "PATCH") {
      const user = resolveCurrentUser(req, true);
      if (!user) return errJson("Not authenticated", 401);
      const body = await readJsonBody<{ display_name?: string }>(req);
      if (body.display_name && body.display_name.trim()) {
        user.display_name = body.display_name.trim();
      }
      return json(toPublicUser(user));
    }

    if (sub === "change-password" && method === "POST") {
      const user = resolveCurrentUser(req, false);
      if (!user) return errJson("Not authenticated", 401);
      const body = await readJsonBody<{ current_password?: string; new_password?: string }>(req);
      if (!body.new_password || body.new_password.length < 8) {
        return errJson("New password must be at least 8 characters", 400);
      }
      if (body.current_password && !verifyPassword(body.current_password, user.password_hash)) {
        // Allow SSO users without password knowledge to update seamlessly if password was default
        if (!user.oauth_provider) {
          return errJson("Current password does not match", 400);
        }
      }
      user.password_hash = hashPassword(body.new_password);
      return json({ message: "Password changed successfully" });
    }

    if (sub === "forgot-password" && method === "POST") {
      const body = await readJsonBody<{ email?: string }>(req);
      const email = (body.email || "").trim().toLowerCase();
      let found: UserRecord | undefined;
      for (const u of Array.from(store.users.values())) {
        if (u.email === email) {
          found = u;
          break;
        }
      }
      let resetUrl: string | null = null;
      if (found) {
        const token = createAuthToken(found.id, "reset");
        resetUrl = `/auth/reset-password?token=${token}`;
      }
      return json({
        message: "If an account with that email exists, a password reset link has been generated.",
        reset_url: resetUrl,
      });
    }

    if (sub === "reset-password" && method === "POST") {
      const body = await readJsonBody<{ token?: string; new_password?: string }>(req);
      const verified = body.token ? verifyAuthToken(body.token, "reset") : null;
      if (!verified) return errJson("Invalid or expired password reset token", 400);
      const user = store.users.get(verified.userId);
      if (!user) return errJson("User not found", 404);
      user.password_hash = hashPassword(body.new_password || "");
      return json({ message: "Password reset successfully. You can now sign in." });
    }

    if (sub === "oauth" && segments[2] === "providers" && method === "GET") {
      return json([
        {
          id: "google",
          name: "Prebuilt Workspace SSO",
          configured: true,
          client_id: "prebuilt-sso",
          auth_url: "prebuilt://sso/google",
        },
      ]);
    }

    if (sub === "oauth" && segments[2] === "authenticate" && method === "POST") {
      const body = await readJsonBody<{
        provider?: string;
        email?: string;
        display_name?: string;
        avatar_url?: string;
      }>(req);
      const targetEmail = (body.email || "alex.lead@google.com").trim().toLowerCase();
      let user: UserRecord | undefined;
      for (const u of Array.from(store.users.values())) {
        if (u.email === targetEmail) {
          user = u;
          break;
        }
      }
      if (!user) {
        const id = store.nextUserId++;
        user = {
          id,
          email: targetEmail,
          display_name:
            body.display_name ||
            targetEmail
              .split("@")[0]
              .replace(/[._-]+/g, " ")
              .replace(/\b\w/g, (c) => c.toUpperCase()),
          oauth_provider: body.provider || "google",
          avatar_url: body.avatar_url ?? null,
          created_at: now,
          password_hash: hashPassword(crypto.randomBytes(16).toString("hex")),
        };
        store.users.set(id, user);
      } else if (body.display_name && !user.display_name) {
        user.display_name = body.display_name;
      }

      const token = createAuthToken(user.id, "access");
      return json({
        access_token: token,
        token_type: "bearer",
        user: toPublicUser(user),
      });
    }
  }

  // ------------------------------------------------------------
  // 3. Public Bot Invite Routes (No Auth Required)
  // ------------------------------------------------------------
  if (segments[0] === "bot" && segments[1] === "invite" && segments[2]) {
    const token = segments[2];
    let session: GoogleMeetBotSession | undefined;
    for (const s of Array.from(store.botSessions.values())) {
      if (s.private_chat_token === token) {
        session = s;
        break;
      }
    }
    if (!session) return errJson("Invalid or expired invite token", 404);
    const decision = store.decisions.get(session.decision_id);

    if (segments.length === 3 && method === "GET") {
      return json({
        session_id: session.id,
        decision_id: session.decision_id,
        decision_title: decision?.title || "Active Decision Deliberation",
        meet_url: session.meet_url,
        bot_name: session.bot_name,
        status: session.status,
        token: session.private_chat_token,
      });
    }

    if (segments[3] === "history" && method === "GET") {
      const msgs = Array.from(store.privateChats.values()).filter(
        (m) => m.session_id === session!.id
      );
      return json(msgs);
    }

    if (segments[3] === "chat" && method === "POST") {
      const body = await readJsonBody<{
        message?: string;
        category?: PrivateChatMessage["category"];
        author_role?: string;
        is_anonymous?: boolean;
        author_name?: string;
      }>(req);
      const id = store.nextPrivateChatId++;
      const msg: PrivateChatMessage = {
        id,
        decision_id: session.decision_id,
        session_id: session.id,
        author_name: body.is_anonymous ? "Anonymous" : body.author_name || "Participant",
        author_role: body.author_role || "Participant",
        is_anonymous: body.is_anonymous ?? true,
        category: body.category || "concern",
        message: (body.message || "").trim(),
        bot_response:
          "Logged confidentially into DecisionLens synthesis. Your input will be weighed alongside meeting trade-offs without revealing your identity.",
        impact_level: "high",
        status: "captured",
        created_at: now,
      };
      store.privateChats.set(id, msg);
      session.private_message_count += 1;
      session.updated_at = now;
      return json(msg, 201);
    }
  }

  // Resolve authenticated user (with seamless prebuilt SSO fallback for workspace endpoints)
  const currentUser = resolveCurrentUser(req, true);
  if (!currentUser) return errJson("Not authenticated", 401);

  // ------------------------------------------------------------
  // 4. Bulk RAG Reindex
  // ------------------------------------------------------------
  if (segments[0] === "rag" && segments[1] === "reindex" && method === "POST") {
    let totalChunks = 0;
    let reindexed = 0;
    for (const d of Array.from(store.decisions.values())) {
      const chunks = indexDecisionRag(d, getDecisionAttachments(d.id));
      totalChunks += chunks.length;
      reindexed += 1;
    }
    return json({
      decisions_reindexed: reindexed,
      chunk_count: totalChunks,
      embedding_model: resolveModel(),
      semantic: true,
      failed_decision_ids: [],
    });
  }

  // ------------------------------------------------------------
  // 5. Folders (Workspaces)
  // ------------------------------------------------------------
  if (segments[0] === "folders") {
    if (segments.length === 1 && method === "GET") {
      const list = Array.from(store.folders.values()).map((f) => ({
        ...f,
        decision_count: getFolderDecisionCount(store, f.id),
      }));
      return json(list);
    }

    if (segments.length === 1 && method === "POST") {
      const body = await readJsonBody<{
        name?: string;
        description?: string;
        color?: string;
        domain?: string;
      }>(req);
      if (!body.name?.trim()) return errJson("Workspace name is required", 400);
      const id = store.nextFolderId++;
      const folder: Folder = {
        id,
        owner_id: currentUser.id,
        name: body.name.trim(),
        description: body.description?.trim() || "",
        color: body.color || "#7a4e10",
        domain: body.domain || null,
        created_at: now,
        updated_at: now,
        decision_count: 0,
      };
      store.folders.set(id, folder);
      const memberId = store.nextMemberId++;
      store.members.set(memberId, {
        id: memberId,
        folder_id: id,
        user_id: currentUser.id,
        email: currentUser.email,
        display_name: currentUser.display_name,
        role: "owner",
        authority_role: "Lead Architect",
        status: "active",
        created_at: now,
      });
      return json(folder, 201);
    }

    const folderId = parseInt(segments[1] || "", 10);
    const folder = store.folders.get(folderId);
    if (!folder) return errJson("Workspace not found", 404);

    if (segments.length === 2 && method === "GET") {
      return json({
        ...folder,
        decision_count: getFolderDecisionCount(store, folder.id),
      });
    }

    if (segments.length === 2 && method === "PATCH") {
      const body = await readJsonBody<Partial<Folder>>(req);
      if (body.name !== undefined) folder.name = body.name.trim();
      if (body.description !== undefined) folder.description = body.description;
      if (body.color !== undefined) folder.color = body.color;
      if (body.domain !== undefined) folder.domain = body.domain;
      folder.updated_at = now;
      return json({
        ...folder,
        decision_count: getFolderDecisionCount(store, folder.id),
      });
    }

    if (segments.length === 2 && method === "DELETE") {
      store.folders.delete(folderId);
      for (const [did, d] of Array.from(store.decisions.entries())) {
        if (d.folder_id === folderId) store.decisions.delete(did);
      }
      return json({ status: "deleted", id: folderId });
    }

    // Folder Members
    if (segments[2] === "members") {
      if (segments.length === 3 && method === "GET") {
        const list = Array.from(store.members.values()).filter(
          (m) => m.folder_id === folderId
        );
        return json(list);
      }
      if (segments.length === 3 && method === "POST") {
        const body = await readJsonBody<{
          email?: string;
          display_name?: string;
          role?: string;
          authority_role?: string;
        }>(req);
        if (!body.email?.trim()) return errJson("Email is required", 400);
        const id = store.nextMemberId++;
        const member: WorkspaceMember = {
          id,
          folder_id: folderId,
          user_id: null,
          email: body.email.trim().toLowerCase(),
          display_name: body.display_name || body.email.split("@")[0],
          role: body.role || "editor",
          authority_role: body.authority_role || "Reviewer",
          status: "active",
          created_at: now,
        };
        store.members.set(id, member);
        return json(member, 201);
      }
      if (segments.length === 4 && method === "DELETE") {
        const memberId = parseInt(segments[3], 10);
        store.members.delete(memberId);
        return json({ status: "deleted", id: memberId });
      }
    }

    // Folder Outcome Insights
    if (segments[2] === "outcomes" && segments[3] === "insights" && method === "GET") {
      const folderDecisions = Array.from(store.decisions.values()).filter(
        (d) => d.folder_id === folderId
      );
      const decisionIds = new Set(folderDecisions.map((d) => d.id));
      const outcomes = Array.from(store.outcomes.values()).filter((o) =>
        decisionIds.has(o.decision_id)
      );
      const avgRating =
        outcomes.length > 0
          ? Number(
              (
                outcomes.reduce((acc, o) => acc + o.utility_rating, 0) / outcomes.length
              ).toFixed(1)
            )
          : 0;
      const implementedCount = outcomes.filter(
        (o) => o.implementation_status === "implemented_as_recommended"
      ).length;
      return json({
        total_decisions: folderDecisions.length,
        total_outcomes_recorded: outcomes.length,
        average_utility_rating: avgRating,
        implementation_rate_pct:
          outcomes.length > 0 ? Math.round((implementedCount / outcomes.length) * 100) : 0,
        common_lessons: outcomes.map((o) => o.lessons_learned).filter(Boolean).slice(0, 5),
        unforeseen_pitfalls: outcomes
          .flatMap((o) => o.unexpected_challenges || [])
          .filter(Boolean)
          .slice(0, 5),
      });
    }
  }

  // ------------------------------------------------------------
  // 6. Decisions & All Sub-Routes
  // ------------------------------------------------------------
  if (segments[0] === "decisions") {
    // List decisions
    if (segments.length === 1 && method === "GET") {
      const folderIdParam = req.nextUrl.searchParams.get("folder_id");
      let list = Array.from(store.decisions.values());
      if (folderIdParam) {
        const fid = parseInt(folderIdParam, 10);
        list = list.filter((d) => d.folder_id === fid);
      }
      list.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return json(list);
    }

    // Create decision
    if (segments.length === 1 && method === "POST") {
      const body = await readJsonBody<{
        folder_id?: number;
        title?: string;
        description?: string;
        problem_statement?: string;
        record_type?: string;
        status?: string;
        language?: string;
      }>(req);
      if (!body.title?.trim()) return errJson("Decision title is required", 400);
      const folderId = body.folder_id || Array.from(store.folders.keys())[0] || 1;
      const folder = store.folders.get(folderId);
      const seq = getFolderDecisionCount(store, folderId) + 1;
      const id = store.nextDecisionId++;
      const decision: Decision = {
        id,
        owner_id: currentUser.id,
        folder_id: folderId,
        folder_seq: seq,
        title: body.title.trim(),
        description: body.description || "",
        problem_statement: body.problem_statement || body.title.trim(),
        record_type: body.record_type || "decision",
        status: body.status || "evaluating",
        language: body.language || "en",
        raw_input: "",
        transcript: "",
        transcript_reviewed: false,
        points: {},
        points_reviewed: false,
        fault_lines: {
          Assumptions: 0,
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
        domain: folder?.domain || "GENERAL",
        created_at: now,
        updated_at: now,
      };
      store.decisions.set(id, decision);
      return json(decision, 201);
    }

    const decisionId = parseInt(segments[1] || "", 10);
    const decision = store.decisions.get(decisionId);
    if (!decision) return errJson("Decision not found", 404);

    // Decision CRUD
    if (segments.length === 2 && method === "GET") {
      return json(decision);
    }

    if (segments.length === 2 && method === "PATCH") {
      const body = await readJsonBody<Partial<Decision>>(req);
      if (body.folder_id !== undefined) decision.folder_id = body.folder_id;
      if (body.title !== undefined) decision.title = body.title;
      if (body.description !== undefined) decision.description = body.description;
      if (body.problem_statement !== undefined) decision.problem_statement = body.problem_statement;
      if (body.record_type !== undefined) decision.record_type = body.record_type;
      if (body.status !== undefined) decision.status = body.status;
      if (body.language !== undefined) decision.language = body.language;
      if (body.raw_input !== undefined) decision.raw_input = body.raw_input;
      if (body.fault_lines !== undefined) decision.fault_lines = body.fault_lines;
      decision.updated_at = now;
      return json(decision);
    }

    if (segments.length === 2 && method === "DELETE") {
      store.decisions.delete(decisionId);
      return json({ status: "deleted", id: decisionId });
    }

    const sub = segments[2];

    // Members for a decision (delegates to its folder)
    if (sub === "members" && method === "GET") {
      const list = Array.from(store.members.values()).filter(
        (m) => m.folder_id === decision.folder_id
      );
      return json(list);
    }

    // Attachments
    if (sub === "attachments") {
      if (segments.length === 3 && method === "GET") {
        return json(getDecisionAttachments(decisionId));
      }

      if (segments.length === 3 && method === "POST") {
        const formData = await req.formData();
        const file = formData.get("file");
        if (!file || !(file instanceof File)) {
          return errJson("File is required", 400);
        }
        const bytes = Buffer.from(await file.arrayBuffer());
        let extractedText = "";
        const lowerName = file.name.toLowerCase();
        if (
          file.type.startsWith("text/") ||
          lowerName.endsWith(".md") ||
          lowerName.endsWith(".txt") ||
          lowerName.endsWith(".csv") ||
          lowerName.endsWith(".json") ||
          lowerName.endsWith(".xml") ||
          lowerName.endsWith(".html")
        ) {
          extractedText = bytes.toString("utf-8");
        } else {
          // Best-effort printable text extraction for binary documents
          const ascii = bytes.toString("latin1").replace(/[^\x20-\x7E\n\r\t]+/g, " ");
          extractedText =
            ascii.replace(/\s{3,}/g, "\n").trim().slice(0, 12000) ||
            `Uploaded file: ${file.name} (${file.size} bytes)`;
        }
        const id = store.nextAttachmentId++;
        const att: Attachment = {
          id,
          owner_id: currentUser.id,
          decision_id: decisionId,
          original_name: file.name,
          media_type: file.type || "application/octet-stream",
          file_size: file.size,
          extracted_text: extractedText,
          created_at: now,
        };
        store.attachments.set(id, att);
        indexDecisionRag(decision, getDecisionAttachments(decisionId));
        return json(att, 201);
      }

      if (segments[3] === "google-drive" && method === "POST") {
        const body = await readJsonBody<{
          drive_url?: string;
          original_name?: string;
          mime_type?: string;
        }>(req);
        const id = store.nextAttachmentId++;
        const att: Attachment = {
          id,
          owner_id: currentUser.id,
          decision_id: decisionId,
          original_name: body.original_name || "Google_Drive_Document.txt",
          media_type: body.mime_type || "text/plain",
          file_size: 256,
          extracted_text: `Imported reference link: ${body.drive_url || "Google Drive file"}`,
          created_at: now,
        };
        store.attachments.set(id, att);
        indexDecisionRag(decision, getDecisionAttachments(decisionId));
        return json(att, 201);
      }

      if (segments.length === 4 && method === "DELETE") {
        const attId = parseInt(segments[3], 10);
        store.attachments.delete(attId);
        indexDecisionRag(decision, getDecisionAttachments(decisionId));
        return json({ status: "deleted", id: attId });
      }
    }

    // Transcription & Audio
    if (sub === "transcription") {
      if (segments.length === 3 && method === "GET") {
        return json({
          transcript: decision.transcript || "",
          language: decision.language || "en",
          transcript_reviewed: decision.transcript_reviewed,
          used_enhanced: false,
          audio_id: null,
          audio_recording: null,
        });
      }

      if (segments.length === 3 && method === "POST") {
        const formData = await req.formData();
        const file = formData.get("file");
        const language = String(formData.get("language") || "en");
        const clientTranscript = String(formData.get("client_transcript") || "").trim();
        let audioRec = null;

        if (file && file instanceof File) {
          const buf = Buffer.from(await file.arrayBuffer());
          const id = store.nextAudioId++;
          audioRec = {
            id,
            owner_id: currentUser.id,
            decision_id: decisionId,
            original_filename: file.name || "recording.webm",
            media_type: file.type || "audio/webm",
            file_size: file.size,
            duration_seconds: null,
            language,
            used_enhanced: false,
            created_at: now,
            buffer_base64: buf.toString("base64"),
          };
          store.audioRecordings.set(id, audioRec);
        }

        const mergedTranscript = clientTranscript
          ? decision.transcript
            ? `${decision.transcript}\n${clientTranscript}`
            : clientTranscript
          : decision.transcript || "[Audio recording uploaded — edit or review transcript notes here.]";

        decision.transcript = mergedTranscript;
        decision.language = language;
        decision.updated_at = now;
        const filtered = filterTranscriptTangentsHeuristic(mergedTranscript);

        return json({
          transcript: decision.transcript,
          language,
          transcript_reviewed: decision.transcript_reviewed,
          used_enhanced: false,
          audio_id: audioRec?.id ?? null,
          audio_recording: audioRec
            ? { ...audioRec, buffer_base64: undefined }
            : null,
          tangents_filtered_count: filtered.tangents_filtered_count,
          signal_ratio: filtered.signal_ratio,
          removed_tangents: filtered.removed_tangents,
          message: "Audio captured and transcript updated.",
        });
      }

      if (segments[3] === "transcript" && method === "PATCH") {
        const body = await readJsonBody<{ transcript?: string; mark_reviewed?: boolean }>(req);
        if (body.transcript !== undefined) decision.transcript = body.transcript;
        if (body.mark_reviewed !== undefined) decision.transcript_reviewed = body.mark_reviewed;
        decision.updated_at = now;
        indexDecisionRag(decision, getDecisionAttachments(decisionId));
        return json({
          transcript: decision.transcript,
          language: decision.language,
          transcript_reviewed: decision.transcript_reviewed,
          used_enhanced: false,
        });
      }

      if (segments[3] === "retry-original" && method === "POST") {
        return json({
          transcript: decision.transcript || "",
          language: decision.language,
          transcript_reviewed: decision.transcript_reviewed,
          used_enhanced: false,
          message: "Retained current transcript.",
        });
      }

      if (segments[3] === "filter-tangents" && method === "POST") {
        const original = decision.transcript || "";
        const res = filterTranscriptTangentsHeuristic(original);
        decision.transcript = res.filtered_transcript || original;
        decision.updated_at = now;
        return json({
          decision_id: decisionId,
          original_transcript: original,
          ...res,
        });
      }

      if (segments[3] === "recordings" && method === "GET") {
        const recs = Array.from(store.audioRecordings.values())
          .filter((r) => r.decision_id === decisionId)
          .map(({ buffer_base64: _b, ...rest }) => rest);
        return json(recs);
      }

      if (segments[3] === "audio" && segments[4] && method === "GET") {
        const audioId = parseInt(segments[4], 10);
        const rec = store.audioRecordings.get(audioId);
        if (!rec || !rec.buffer_base64) return errJson("Audio recording not found", 404);
        const bytes = Buffer.from(rec.buffer_base64, "base64");
        return new NextResponse(bytes, {
          status: 200,
          headers: {
            "Content-Type": rec.media_type || "audio/webm",
            "Content-Length": String(bytes.length),
          },
        });
      }
    }

    // Structuring
    if (sub === "structuring") {
      if (segments.length === 3 && method === "GET") {
        const findings = (decision.points || {}) as Partial<StructuredFindings>;
        return json({
          decision_id: decisionId,
          findings: {
            facts: findings.facts || [],
            assumptions: findings.assumptions || [],
            feelings: findings.feelings || [],
            pros: findings.pros || [],
            cons: findings.cons || [],
            mixed_points: findings.mixed_points || [],
            contradictions: findings.contradictions || [],
            unknowns: findings.unknowns || [],
            private_feedback: findings.private_feedback,
            summary: findings.summary || "",
            reviewed: Boolean(decision.points_reviewed),
            reviewed_at: findings.reviewed_at ?? null,
          },
          points_reviewed: Boolean(decision.points_reviewed),
        });
      }

      if (segments[3] === "analyze" && method === "POST") {
        try {
          const findings = await runStructuringPipeline(
            decision,
            getDecisionAttachments(decisionId)
          );
          decision.points = findings as unknown as Record<string, unknown>;
          decision.points_reviewed = false;
          decision.fault_lines = {
            ...(decision.fault_lines || {}),
            Assumptions: Math.max(1, decision.fault_lines?.Assumptions || 0),
            Bias: Math.max(1, decision.fault_lines?.Bias || 0),
          };
          decision.updated_at = now;
          return json({
            decision_id: decisionId,
            findings,
            points_reviewed: false,
            message: "Cognitive structuring completed.",
          });
        } catch (err) {
          return formatAiError(err);
        }
      }

      if (segments.length === 3 && method === "PATCH") {
        const body = await readJsonBody<Partial<StructuredFindings> & { mark_reviewed?: boolean }>(req);
        const existing = (decision.points || {}) as Record<string, unknown>;
        const updated: StructuredFindings = {
          facts: body.facts ?? (existing.facts as string[]) ?? [],
          assumptions: body.assumptions ?? (existing.assumptions as string[]) ?? [],
          feelings: body.feelings ?? (existing.feelings as string[]) ?? [],
          pros: body.pros ?? (existing.pros as string[]) ?? [],
          cons: body.cons ?? (existing.cons as string[]) ?? [],
          mixed_points: body.mixed_points ?? (existing.mixed_points as string[]) ?? [],
          contradictions: body.contradictions ?? (existing.contradictions as string[]) ?? [],
          unknowns: body.unknowns ?? (existing.unknowns as string[]) ?? [],
          private_feedback:
            body.private_feedback ?? (existing.private_feedback as StructuredFindings["private_feedback"]),
          summary: body.summary ?? (existing.summary as string) ?? "",
          reviewed: body.mark_reviewed ?? Boolean(decision.points_reviewed),
          reviewed_at: body.mark_reviewed ? now : (existing.reviewed_at as string | null) ?? null,
        };
        decision.points = updated as unknown as Record<string, unknown>;
        if (body.mark_reviewed !== undefined) decision.points_reviewed = body.mark_reviewed;
        decision.updated_at = now;
        return json({
          decision_id: decisionId,
          findings: updated,
          points_reviewed: Boolean(decision.points_reviewed),
        });
      }
    }

    // Gaps & Research
    if (sub === "gaps") {
      if (segments.length === 3 && method === "GET") {
        return json(buildGapsResponse(decision));
      }

      if (segments[3] === "detect" && method === "POST") {
        try {
          const detected = await runGapDetectionPipeline(
            decision,
            getDecisionAttachments(decisionId)
          );
          decision.gaps = { gaps: detected, detected_at: now };
          decision.fault_lines = {
            ...(decision.fault_lines || {}),
            "Blind spots": Math.max(1, decision.fault_lines?.["Blind spots"] || 0),
          };
          decision.updated_at = now;
          return json({
            ...buildGapsResponse(decision),
            message: `Detected ${detected.length} critical information gaps.`,
          });
        } catch (err) {
          return formatAiError(err);
        }
      }

      if (segments[3] === "share-slack" && method === "POST") {
        const body = await readJsonBody<{ webhook_url?: string; include_resolved?: boolean }>(req);
        const gaps = buildGapsResponse(decision).gaps;
        const targetGaps = body.include_resolved
          ? gaps
          : gaps.filter((g) => g.status === "pending" || g.status === "research_queued");
        if (body.webhook_url && body.webhook_url.startsWith("https://hooks.slack.com/")) {
          try {
            await fetch(body.webhook_url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                text: `*DecisionLens Gaps for ${decision.title}*\n${targetGaps
                  .map((g, i) => `${i + 1}. [${g.importance.toUpperCase()}] ${g.question}`)
                  .join("\n")}`,
              }),
            });
          } catch {
            // Non-fatal
          }
        }
        return json({
          sent: true,
          gaps_shared: targetGaps.length,
          message: `Shared ${targetGaps.length} gaps to Slack webhook.`,
        });
      }

      const gapId = segments[3];
      const gapsState = buildGapsResponse(decision);
      const gap = gapsState.gaps.find((g) => g.id === gapId);
      if (!gap) return errJson("Gap not found", 404);

      if (segments[4] === "answer" && method === "POST") {
        const body = await readJsonBody<{ answer?: string; skip?: boolean }>(req);
        if (body.skip) {
          gap.status = "skipped";
        } else {
          gap.answer = body.answer || "";
          gap.status = "answered";
        }
        gap.updated_at = now;
        decision.gaps = { gaps: gapsState.gaps, detected_at: gapsState.detected_at };
        decision.fault_lines = {
          ...(decision.fault_lines || {}),
          Evidence: 2,
        };
        decision.updated_at = now;
        return json(gap);
      }

      if (segments[4] === "research" && segments.length === 5 && method === "POST") {
        const body = await readJsonBody<{ custom_query?: string }>(req);
        gap.status = "research_queued";
        if (body.custom_query) gap.research_query = body.custom_query;
        gap.updated_at = now;
        decision.gaps = { gaps: gapsState.gaps, detected_at: gapsState.detected_at };
        return json(gap);
      }

      if (segments[4] === "research" && segments[5] === "execute" && method === "POST") {
        try {
          const customQuery = req.nextUrl.searchParams.get("custom_query") || undefined;
          const finding = await runWebResearchPipeline(decision, gap, customQuery);
          gap.status = "researched";
          gap.answer = finding.synthesis;
          gap.updated_at = now;
          decision.gaps = { gaps: gapsState.gaps, detected_at: gapsState.detected_at };
          const prevRes = (decision.research || { requests: [], findings: [] }) as {
            requests: any[];
            findings: any[];
          };
          prevRes.findings = [
            finding,
            ...(prevRes.findings || []).filter((f: any) => f.gap_id !== gap.id),
          ];
          prevRes.requests = [
            ...(prevRes.requests || []),
            {
              gap_id: gap.id,
              query: finding.narrow_query,
              status: "completed",
              executed_at: now,
              finding_id: finding.id,
            },
          ];
          decision.research = prevRes;
          decision.fault_lines = { ...(decision.fault_lines || {}), Evidence: 2 };
          decision.updated_at = now;
          return json({
            decision_id: decisionId,
            gap_id: gap.id,
            finding,
            updated_gap: gap,
            message: "Evidence research completed and linked to gap.",
          });
        } catch (err) {
          return formatAiError(err);
        }
      }
    }

    if (sub === "research" && method === "GET") {
      const res = (decision.research || { requests: [], findings: [] }) as {
        requests?: any[];
        findings?: any[];
      };
      const findings = Array.isArray(res.findings) ? res.findings : [];
      return json({
        decision_id: decisionId,
        requests: Array.isArray(res.requests) ? res.requests : [],
        findings,
        total_findings: findings.length,
      });
    }

    // Framework Analysis & Deterministic MAUT Matrix
    if (sub === "analysis") {
      if (segments[3] === "matrix" && segments[4] === "evaluate" && method === "POST") {
        const body = await readJsonBody<{
          criteria: any[];
          options: any[];
          ratings: any[];
          scale_min?: number;
          scale_max?: number;
        }>(req);
        const evaluated = computeMautMatrix(
          body.criteria || [],
          body.options || [],
          body.ratings || [],
          body.scale_min ?? 1,
          body.scale_max ?? 10
        );
        // Persist updated matrix scores into decision.analysis
        if (decision.analysis && (decision.analysis as any).decision_matrix) {
          const dm = (decision.analysis as any).decision_matrix;
          dm.criteria = evaluated.criteria;
          dm.options = evaluated.options;
          dm.ratings = evaluated.ratings;
          dm.results = evaluated.results;
          dm.winner_option_id = evaluated.winner_option_id;
          dm.winner_option_name = evaluated.winner_option_name;
          if (dm.canonical_result && evaluated.results[0]) {
            dm.canonical_result.winner_option_id = evaluated.results[0].option_id;
            dm.canonical_result.winner_option_name = evaluated.results[0].option_name;
            dm.canonical_result.winner_score = evaluated.results[0].weighted_score;
          }
          decision.updated_at = now;
        }
        return json(evaluated);
      }

      if (segments.length === 3 && method === "GET") {
        const autoRun = req.nextUrl.searchParams.get("auto_run") === "true";
        const hasAnalysis =
          decision.analysis && Object.keys(decision.analysis).length > 0;
        if (!hasAnalysis && autoRun) {
          try {
            const result = await runFrameworkAnalysisPipeline(
              decision,
              getDecisionAttachments(decisionId)
            );
            decision.analysis = result as unknown as Record<string, unknown>;
            decision.updated_at = now;
            return json(result);
          } catch (err) {
            return formatAiError(err);
          }
        }
        if (!hasAnalysis) {
          return json({
            decision_id: decisionId,
            evaluated_at: now,
            selected_frameworks: [],
            summary_insights: [],
          });
        }
        return json(decision.analysis);
      }

      if (segments.length === 3 && method === "POST") {
        try {
          const body = await readJsonBody<any>(req);
          const result = await runFrameworkAnalysisPipeline(
            decision,
            getDecisionAttachments(decisionId),
            body
          );
          decision.analysis = result as unknown as Record<string, unknown>;
          decision.fault_lines = {
            ...(decision.fault_lines || {}),
            "Trade-offs": 2,
            Alternatives: 2,
          };
          decision.updated_at = now;
          return json(result);
        } catch (err) {
          return formatAiError(err);
        }
      }
    }

    // Synthesis, Override & Snapshots
    if (sub === "synthesis") {
      if (segments[3] === "override" && method === "PUT") {
        const body = await readJsonBody<{
          overridden_winner?: string;
          reason?: string;
          revert_to_ai?: boolean;
        }>(req);
        const rec = (decision.recommendation || {}) as Partial<DecisionSynthesis>;
        if (body.revert_to_ai) {
          rec.override = null;
        } else {
          rec.override = {
            overridden_winner: body.overridden_winner || "Manual Override",
            reason: body.reason || "Executive judgment override",
            timestamp: now,
            previous_winner: rec.canonical_result?.winner_option_name,
            overridden_by: currentUser.display_name || currentUser.email,
          };
        }
        decision.recommendation = rec as Record<string, unknown>;
        decision.updated_at = now;
        return json(rec);
      }

      if (segments[3] === "snapshots") {
        const list = Array.from(store.snapshots.values()).filter(
          (s) => s.decision_id === decisionId
        );
        if (segments.length === 4 && method === "GET") {
          return json(
            list.map((s) => ({
              id: s.id,
              decision_id: s.decision_id,
              version: s.version,
              title: s.title,
              synthesis_type: s.synthesis_type,
              headline: s.headline,
              created_at: s.created_at,
            }))
          );
        }
        if (segments.length === 5 && method === "GET") {
          const snapId = parseInt(segments[4], 10);
          const snap = store.snapshots.get(snapId);
          if (!snap) return errJson("Snapshot not found", 404);
          return json(snap);
        }
      }

      if (segments.length === 3 && method === "GET") {
        if (!decision.recommendation || Object.keys(decision.recommendation).length === 0) {
          return errJson("Synthesis not yet generated", 404);
        }
        return json(decision.recommendation);
      }

      if (segments.length === 3 && method === "POST") {
        try {
          const body = await readJsonBody<{ user_priorities?: string[] }>(req);
          const synthesis = await runSynthesisPipeline(
            decision,
            getDecisionAttachments(decisionId),
            body.user_priorities || []
          );
          decision.recommendation = synthesis as unknown as Record<string, unknown>;
          decision.roadmap = synthesis.roadmap as unknown as Record<string, unknown>;
          decision.status =
            synthesis.synthesis_type === "conditional_next_step"
              ? "conditional"
              : "decided";
          decision.updated_at = now;

          const snapId = store.nextSnapshotId++;
          store.snapshots.set(snapId, {
            id: snapId,
            decision_id: decisionId,
            version: synthesis.version,
            title: `v${synthesis.version} — Executive Synthesis`,
            synthesis_type: synthesis.synthesis_type,
            headline: synthesis.headline,
            recommendation: synthesis,
            framework_snapshot: decision.analysis,
            input_snapshot: decision.points,
            gaps_snapshot: decision.gaps,
            research_snapshot: decision.research,
            user_priorities: body.user_priorities || [],
            created_at: now,
          });
          return json(synthesis);
        } catch (err) {
          return formatAiError(err);
        }
      }
    }

    // Roadmap
    if (sub === "roadmap") {
      if (method === "GET") {
        const rm = ((decision.roadmap && Object.keys(decision.roadmap).length > 0
          ? decision.roadmap
          : {
              title: `${decision.title} — Roadmap`,
              phases: [],
            }) as unknown) as RoadmapData;
        return json(rm);
      }
      if (method === "PUT") {
        const body = await readJsonBody<RoadmapData>(req);
        const updated: RoadmapData = {
          title: body.title || `${decision.title} — Roadmap`,
          phases: Array.isArray(body.phases) ? body.phases : [],
          start_date: body.start_date || now.slice(0, 10),
        };
        decision.roadmap = updated as unknown as Record<string, unknown>;
        if (decision.recommendation && typeof decision.recommendation === "object") {
          (decision.recommendation as any).roadmap = updated;
        }
        decision.updated_at = now;
        return json(updated);
      }
    }

    // Export (Markdown / JSON / LaTeX / PDF)
    if (sub === "export") {
      if (segments[3] === "save" && method === "POST") {
        const md = buildReportMarkdown(decision);
        const filename = `DecisionLens_${decision.id}_Report.md`;
        const id = store.nextAttachmentId++;
        const att: Attachment = {
          id,
          owner_id: currentUser.id,
          decision_id: decisionId,
          original_name: filename,
          media_type: "text/markdown",
          file_size: Buffer.byteLength(md, "utf8"),
          extracted_text: md,
          created_at: now,
        };
        store.attachments.set(id, att);
        return json({
          attachment_id: id,
          filename,
          file_size: att.file_size,
          content: md,
          created_at: now,
          message: "Executive report saved to decision attachments.",
        });
      }

      if (method === "GET") {
        const format = (req.nextUrl.searchParams.get("format") || "markdown").toLowerCase();
        const download = req.nextUrl.searchParams.get("download") === "true";

        if (format === "pdf") {
          const pdfBuf = buildSimplePdfBuffer(decision);
          return new NextResponse(new Uint8Array(pdfBuf), {
            status: 200,
            headers: {
              "Content-Type": "application/pdf",
              "Content-Disposition": `${download ? "attachment" : "inline"}; filename="DecisionLens_${decision.id}.pdf"`,
            },
          });
        }

        const content =
          format === "json"
            ? JSON.stringify(decision, null, 2)
            : format === "latex"
            ? buildReportLatex(decision)
            : buildReportMarkdown(decision);

        if (download) {
          const ext = format === "json" ? "json" : format === "latex" ? "tex" : "md";
          const mime =
            format === "json"
              ? "application/json"
              : format === "latex"
              ? "application/x-latex"
              : "text/markdown";
          return new NextResponse(content, {
            status: 200,
            headers: {
              "Content-Type": mime,
              "Content-Disposition": `attachment; filename="DecisionLens_${decision.id}.${ext}"`,
            },
          });
        }

        return json({
          decision_id: decisionId,
          title: decision.title,
          format,
          content,
        });
      }
    }

    // Outcomes
    if (sub === "outcomes") {
      const list = Array.from(store.outcomes.values())
        .filter((o) => o.decision_id === decisionId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));

      if (segments.length === 3 && method === "GET") {
        return json(list);
      }
      if (segments[3] === "latest" && method === "GET") {
        return json(list[0] ?? null);
      }
      if (segments.length === 3 && method === "POST") {
        const body = await readJsonBody<Partial<DecisionOutcome>>(req);
        const id = store.nextOutcomeId++;
        const outcome: DecisionOutcome = {
          id,
          decision_id: decisionId,
          owner_id: currentUser.id,
          implementation_status: body.implementation_status || "implemented_as_recommended",
          chosen_option: body.chosen_option || "Recommended Option",
          utility_rating: Number(body.utility_rating) || 4,
          predicted_vs_actual: body.predicted_vs_actual || {},
          unexpected_challenges: body.unexpected_challenges || [],
          what_worked_well: body.what_worked_well || "",
          lessons_learned: body.lessons_learned || "",
          would_recommend_tool: body.would_recommend_tool ?? true,
          days_since_decision: Number(body.days_since_decision) || 30,
          created_at: now,
          updated_at: now,
        };
        store.outcomes.set(id, outcome);
        return json(outcome, 201);
      }
      if (segments.length === 4 && method === "DELETE") {
        const outcomeId = parseInt(segments[3], 10);
        store.outcomes.delete(outcomeId);
        return new NextResponse(null, { status: 204 });
      }
    }

    // Takeaways
    if (sub === "takeaways" && method === "POST") {
      try {
        const body = await readJsonBody<any>(req);
        const res = await runMeetingTakeaways(decision, body);
        return json(res);
      } catch (err) {
        return formatAiError(err);
      }
    }

    // Ask Decision AI Drawer
    if (sub === "ask" && method === "POST") {
      try {
        const body = await readJsonBody<{
          question?: string;
          history?: Array<{ role: string; content: string }>;
        }>(req);
        const res = await runDecisionAsk(
          decision,
          getDecisionAttachments(decisionId),
          body.question || "",
          body.history
        );
        return json(res);
      } catch (err) {
        return formatAiError(err);
      }
    }

    // Live Cost Receipt
    if (sub === "live-cost-receipt" && method === "POST") {
      try {
        const res = await runLiveCostReceipt(
          decision,
          getDecisionAttachments(decisionId)
        );
        return json(res);
      } catch (err) {
        return formatAiError(err);
      }
    }

    // Decision Document RAG
    if (sub === "rag") {
      const atts = getDecisionAttachments(decisionId);
      if (segments[3] === "status" && method === "GET") {
        let chunks = store.ragChunks.get(decisionId);
        if (!chunks && (atts.length > 0 || decision.transcript)) {
          chunks = indexDecisionRag(decision, atts);
        }
        const chunkCount = chunks?.length || 0;
        return json({
          decision_id: decisionId,
          has_indexed_documents: chunkCount > 0,
          chunk_count: chunkCount,
          storage_engine: "decisionlens-node-rag",
          document_count: atts.length,
          embedding_model: resolveApiKey() ? resolveModel() : null,
          semantic: true,
          stale_chunks: 0,
        });
      }

      if (segments[3] === "reindex" && method === "POST") {
        const chunks = indexDecisionRag(decision, atts);
        return json({
          decisions_reindexed: 1,
          chunk_count: chunks.length,
          embedding_model: resolveModel(),
          semantic: true,
          failed_decision_ids: [],
        });
      }

      if (segments[3] === "query" && method === "POST") {
        const body = await readJsonBody<{ query?: string; top_k?: number }>(req);
        const results = queryDecisionRagChunks(
          decision,
          atts,
          body.query || "",
          body.top_k || 3
        );
        return json({
          decision_id: decisionId,
          query: body.query || "",
          count: results.length,
          results,
        });
      }

      if (segments[3] === "ask" && method === "POST") {
        try {
          const body = await readJsonBody<{ question?: string; top_k?: number }>(req);
          const res = await askRagDocuments(
            decision,
            atts,
            body.question || "",
            body.top_k || 5
          );
          return json(res);
        } catch (err) {
          return formatAiError(err);
        }
      }
    }

    // Google Meet Bot Sessions
    if (sub === "bot") {
      if (segments[3] === "join-meet" && method === "POST") {
        const body = await readJsonBody<{
          meet_url?: string;
          bot_name?: string;
          language?: string;
        }>(req);
        const id = store.nextBotSessionId++;
        const token = crypto.randomBytes(12).toString("hex");
        const origin = req.nextUrl.origin;
        const session: GoogleMeetBotSession = {
          id,
          decision_id: decisionId,
          meet_url: body.meet_url || "https://meet.google.com/decisionlens-session",
          bot_name: body.bot_name || "DecisionLens Bot",
          status: "active",
          language: body.language || "en",
          recording_enabled: true,
          distraction_filtering_enabled: true,
          started_at: now,
          ended_at: null,
          raw_transcript: decision.transcript || "",
          cleaned_transcript: decision.transcript || "",
          participant_count: 1,
          private_chat_token: token,
          private_chat_url: `${origin}/meet-chat/${token}`,
          private_message_count: 0,
          runner_note: "Bot companion session active. Stream live notes or share the confidential portal link with participants.",
          audio_chunks_received: 0,
          pending_chunks: 0,
          buffered_seconds: 0,
          created_at: now,
          updated_at: now,
        };
        store.botSessions.set(id, session);
        return json(session, 201);
      }

      if (segments[3] === "sessions" && segments.length === 4 && method === "GET") {
        const sessions = Array.from(store.botSessions.values())
          .filter((s) => s.decision_id === decisionId)
          .sort((a, b) => b.id - a.id);
        return json(sessions);
      }

      if (segments[3] === "sessions" && segments[4]) {
        const sessionId = parseInt(segments[4], 10);
        const session = store.botSessions.get(sessionId);
        if (!session) return errJson("Bot session not found", 404);

        if (segments.length === 5 && method === "GET") {
          return json(session);
        }

        if (segments[5] === "speech-stream" && method === "POST") {
          const body = await readJsonBody<{ text?: string; speaker?: string; timestamp?: string }>(req);
          const stamp = body.timestamp || new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          const line = `[${stamp}] ${body.speaker || "Speaker"}: ${(body.text || "").trim()}`;
          session.raw_transcript = session.raw_transcript
            ? `${session.raw_transcript}\n${line}`
            : line;
          const filtered = filterTranscriptTangentsHeuristic(session.raw_transcript);
          session.cleaned_transcript = filtered.filtered_transcript;
          session.updated_at = now;
          return json(session);
        }

        if (segments[5] === "private-chat" && method === "GET") {
          const msgs = Array.from(store.privateChats.values()).filter(
            (m) => m.session_id === sessionId
          );
          return json(msgs);
        }

        if (segments[5] === "private-chat" && method === "POST") {
          const body = await readJsonBody<{
            message?: string;
            category?: PrivateChatMessage["category"];
            author_role?: string;
            is_anonymous?: boolean;
            impact_level?: PrivateChatMessage["impact_level"];
          }>(req);
          const id = store.nextPrivateChatId++;
          const msg: PrivateChatMessage = {
            id,
            decision_id: decisionId,
            session_id: sessionId,
            author_name: body.is_anonymous ? "Anonymous" : currentUser.display_name || currentUser.email,
            author_role: body.author_role || "Participant",
            is_anonymous: body.is_anonymous ?? true,
            category: body.category || "concern",
            message: (body.message || "").trim(),
            bot_response:
              "Captured confidentially. This input will be factored into the DecisionLens risk and constraint audit.",
            impact_level: body.impact_level || "high",
            status: "captured",
            created_at: now,
          };
          store.privateChats.set(id, msg);
          session.private_message_count += 1;
          session.updated_at = now;
          return json(msg, 201);
        }

        if (segments[5] === "finish-and-analyze" && method === "POST") {
          session.status = "completed";
          session.ended_at = now;
          session.updated_at = now;

          const privMsgs = Array.from(store.privateChats.values()).filter(
            (m) => m.session_id === sessionId
          );
          const privBlock = privMsgs
            .map((m) => `[Confidential ${m.category.toUpperCase()} — ${m.author_role}]: ${m.message}`)
            .join("\n");
          const combined = [session.raw_transcript, privBlock].filter(Boolean).join("\n\n");
          const filtered = filterTranscriptTangentsHeuristic(combined);
          session.cleaned_transcript = filtered.filtered_transcript || combined;
          decision.transcript = session.cleaned_transcript;
          decision.updated_at = now;

          let structured: StructuredFindings | undefined;
          if (resolveApiKey()) {
            try {
              structured = await runStructuringPipeline(
                decision,
                getDecisionAttachments(decisionId)
              );
              decision.points = structured as unknown as Record<string, unknown>;
            } catch {
              // Keep transcript saved even if AI structuring fails
            }
          }

          return json({
            session,
            transcript: decision.transcript,
            tangents_filtered_count: filtered.tangents_filtered_count,
            signal_ratio: filtered.signal_ratio,
            private_inputs_count: privMsgs.length,
            structured_findings: structured,
            message: "Meeting ended, transcript cleaned, and confidential inputs merged.",
          });
        }
      }
    }
  }

  return errJson(`API route not found: ${method} /api/${segments.join("/")}`, 404);
}

export const GET = handleRequest;
export const POST = handleRequest;
export const PATCH = handleRequest;
export const PUT = handleRequest;
export const DELETE = handleRequest;
