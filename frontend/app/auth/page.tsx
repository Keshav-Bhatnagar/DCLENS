"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  GitBranch,
  ChevronDown,
  BookOpenCheck,
} from "lucide-react";
import {
  loginUser,
  registerUser,
  getMe,
  clearStoredToken,
  authenticateOAuth,
  getOAuthProviders,
  forgotPassword,
  OAuthProviderInfo,
  User,
} from "@/lib/api";
import AmbientWaveCanvas from "@/components/AmbientWaveCanvas";
import BrandLogo from "@/components/BrandLogo";
import ApertureToggle from "@/components/ApertureToggle";
import { useTheme } from "@/context/ThemeContext";

export default function AuthPage() {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();

  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [devResetUrl, setDevResetUrl] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // OAuth Provider State (Google)
  const [oauthProviders, setOauthProviders] = useState<OAuthProviderInfo[]>([]);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [showDemoOptions, setShowDemoOptions] = useState(false);

  // Destination URL from query parameter
  const getDestinationUrl = () => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const redir = params.get("redirect");
      if (redir && redir.startsWith("/") && !redir.startsWith("//")) return redir;
    }
    return "/dashboard";
  };

  // Check if user is already authenticated and load OAuth providers
  useEffect(() => {
    async function initAuth() {
      try {
        const timeoutPromise = new Promise((resolve) => setTimeout(resolve, 2500));
        const authPromise = Promise.all([
          getMe().catch(() => null),
          getOAuthProviders().catch(() => []),
        ]);
        const res = (await Promise.race([
          authPromise,
          timeoutPromise.then(() => [null, []]),
        ])) as [User | null, OAuthProviderInfo[]];
        const [u, providers] = res || [null, []];
        if (u) {
          window.location.href = getDestinationUrl();
          return;
        }
        setCurrentUser(u);
        if (providers && providers.length > 0) {
          setOauthProviders(providers);
        }
      } catch {
        setCurrentUser(null);
      } finally {
        setCheckingAuth(false);
      }
    }
    initAuth();
  }, []);

  // Check mode from URL query parameters (e.g. /auth?mode=signup)
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const urlMode = params.get("mode");
      if (urlMode === "signup" || urlMode === "signin") {
        setMode(urlMode);
      }
    }
  }, []);

  // Live password validation checklist for Registration
  const passwordChecks = useMemo(() => {
    return {
      minLength: password.length >= 8,
      hasUpper: /[A-Z]/.test(password),
      hasLower: /[a-z]/.test(password),
      hasDigit: /\d/.test(password),
      hasSpecial: /[!@#$%^&*(),.?":{}|<>\-_=+[\]/\\`~]/.test(password),
    };
  }, [password]);

  const isPasswordValid =
    passwordChecks.minLength &&
    passwordChecks.hasUpper &&
    passwordChecks.hasLower &&
    passwordChecks.hasDigit &&
    passwordChecks.hasSpecial;

  // Handle Form Submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setDevResetUrl(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Please provide a valid email address.");
      return;
    }

    if (mode === "forgot") {
      setLoading(true);
      try {
        const res = await forgotPassword(cleanEmail);
        setSuccessMsg(res.message);
        if (res.reset_url) {
          setDevResetUrl(res.reset_url);
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to generate reset link.");
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === "signup" && !isPasswordValid) {
      const missing = [];
      if (!passwordChecks.minLength) missing.push("at least 8 characters");
      if (!passwordChecks.hasUpper) missing.push("an uppercase letter");
      if (!passwordChecks.hasLower) missing.push("a lowercase letter");
      if (!passwordChecks.hasDigit) missing.push("a digit");
      if (!passwordChecks.hasSpecial) missing.push("a special character (!@#$...)");
      setError(`Password must include: ${missing.join(", ")}.`);
      return;
    }

    setLoading(true);
    try {
      if (mode === "signup") {
        await registerUser(cleanEmail, password);
        setSuccessMsg("Account created successfully! Loading your workspace...");
      } else {
        await loginUser(cleanEmail, password);
        setSuccessMsg("Signed in successfully! Loading your workspace...");
      }

      // Hard navigation to bootstrap clean session & reload all components
      setTimeout(() => {
        window.location.href = getDestinationUrl();
      }, 500);
    } catch (err: unknown) {
      const rawMsg = err instanceof Error ? err.message : "Authentication failed.";
      if (rawMsg.includes("already exists")) {
        setError("An account with this email already exists. Switch to Sign In above to access it.");
      } else if (rawMsg.includes("Incorrect email or password")) {
        setError("Incorrect email or password. Please recheck your credentials or use the 1-click Demo Login below.");
      } else {
        setError(rawMsg);
      }
    } finally {
      setLoading(false);
    }
  };

  // Execute 1-click OAuth authentication or simulation
  const handleExecuteOAuth = async (selectedEmail: string, displayName?: string) => {
    setOauthLoading(true);
    setError(null);
    try {
      await authenticateOAuth({
        provider: "google",
        email: selectedEmail,
        display_name: displayName,
      });
      setSuccessMsg(`Authenticated as ${selectedEmail}! Loading workspace...`);
      setTimeout(() => {
        window.location.href = getDestinationUrl();
      }, 500);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "OAuth authentication failed.");
    } finally {
      setOauthLoading(false);
    }
  };

  // Redirect to Google OAuth
  const googleProvider = useMemo(
    () => oauthProviders.find((p) => p.id === "google"),
    [oauthProviders]
  );

  const handleGoogleSignIn = () => {
    setError(null);
    if (!googleProvider?.auth_url || googleProvider.auth_url.startsWith("prebuilt://")) {
      // Bypass external OAuth redirect using Prebuilt Workspace SSO
      handleExecuteOAuth("alex.lead@google.com", "Alex Lead (Lead Architect)");
      return;
    }
    setOauthLoading(true);
    if (typeof window !== "undefined") {
      sessionStorage.setItem("oauth_provider", "google");
    }
    window.location.href = googleProvider.auth_url;
  };

  return (
    <div
      data-theme={theme}
      className={`min-h-screen font-sans flex flex-col relative overflow-x-hidden transition-colors duration-300 ${
        theme === "dark"
          ? "dark bg-[#181614] text-[#F0EAE1]"
          : "bg-[#F2ECE0] text-[#26211B]"
      }`}
      style={{
        backgroundImage:
          theme === "dark"
            ? "radial-gradient(760px 520px at 30% 45%, rgba(212, 170, 80, 0.08), transparent 70%)"
            : "radial-gradient(760px 520px at 32% 48%, rgba(250, 246, 236, 0.92), rgba(242, 236, 224, 0.4) 72%)",
      }}
    >
      <AmbientWaveCanvas />

      {/* Top Navigation Bar */}
      <header className="w-full max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 pt-5 pb-2 flex items-center justify-between relative z-20">
        <BrandLogo href="/" theme={theme} />
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="hidden sm:inline-block font-courier text-xs font-semibold uppercase tracking-wider text-[#524B42] dark:text-[#B5AC9D] hover:text-[#26211B] dark:hover:text-[#F0EAE1] transition-colors"
          >
            Overview
          </Link>
          <div className="rounded-full border border-[#CFC7B2] dark:border-[#38332C] bg-[#FAF6EC]/80 dark:bg-[#221F1C]/80 px-1 py-0.5 backdrop-blur-xs">
            <ApertureToggle theme={theme} onToggle={toggleTheme} />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 lg:px-10 py-6 lg:py-10 flex items-center relative z-10">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Column: Brand Value & Staggered Obsidian Feature Cards */}
          <div className="lg:col-span-7 space-y-7 lg:pr-4 flex flex-col justify-center">
            <div className="space-y-4">
              <h1 className="font-newsreader text-4xl sm:text-5xl lg:text-[52px] font-medium text-[#26211B] dark:text-[#F0EAE1] tracking-tight leading-[1.08]">
                Structure Decisions.{" "}
                <span className="text-[#75581F] dark:text-[#D4AA50] italic font-normal">
                  Decide with Grounded Conviction.
                </span>
              </h1>
              <p className="text-[15px] sm:text-base text-[#4A433B] dark:text-[#B5AC9D] leading-relaxed max-w-xl font-courier">
                The Decision Intelligence Platform for engineering leaders, founders, and high-stakes teams.
                Filter meeting banter, ground choices in real benchmarks and live research, and generate verified Decision Records.
              </p>
            </div>

            {/* Staggered Matte-Obsidian Staircase Cards */}
            <div className="space-y-3.5 max-w-xl pt-1">
              {/* Card 1 */}
              <div className="max-w-[490px] rounded-lg bg-[#181614] dark:bg-[#221F1C] border border-[#38332C] border-t-[#D4AA50]/60 px-5 py-3.5 shadow-[0_14px_30px_rgba(24,22,20,0.14)] dark:shadow-[0_14px_32px_rgba(0,0,0,0.45)] transition-transform duration-200 hover:-translate-y-0.5">
                <div className="flex items-center justify-between gap-3 mb-1">
                  <span className="font-courier text-[11px] font-bold uppercase tracking-[0.12em] text-[#D4AA50]">
                    Technical Domain RAG
                  </span>
                  <BookOpenCheck className="w-4 h-4 text-[#D4AA50] shrink-0" aria-hidden="true" />
                </div>
                <p className="text-[14px] text-[#F0EAE1] leading-snug">
                  Verified against AWS pricing formulas, hardware latency limits, and database pooling rules.
                </p>
              </div>

              {/* Card 2 (Staggered Right) */}
              <div className="sm:ml-10 lg:ml-14 max-w-[490px] rounded-lg bg-[#181614] dark:bg-[#221F1C] border border-[#D4AA50]/45 px-5 py-3.5 shadow-[0_16px_34px_rgba(24,22,20,0.18)] dark:shadow-[0_16px_36px_rgba(0,0,0,0.55)] transition-transform duration-200 hover:-translate-y-0.5">
                <div className="flex items-center justify-between gap-3 mb-1">
                  <span className="font-courier text-[11px] font-bold uppercase tracking-[0.12em] text-[#D4AA50]">
                    Google Meet Autonomous Bot
                  </span>
                  <GitBranch className="w-4 h-4 text-[#D4AA50] shrink-0" aria-hidden="true" />
                </div>
                <p className="text-[14px] text-[#F0EAE1] leading-snug">
                  Joins meetings, auto-scrubs chit-chat, and captures confidential participant inputs.
                </p>
              </div>

              {/* Card 3 */}
              <div className="max-w-[490px] rounded-lg bg-[#181614] dark:bg-[#221F1C] border border-[#38332C] border-t-[#D4AA50]/60 px-5 py-3.5 shadow-[0_14px_30px_rgba(24,22,20,0.14)] dark:shadow-[0_14px_32px_rgba(0,0,0,0.45)] transition-transform duration-200 hover:-translate-y-0.5">
                <div className="flex items-center justify-between gap-3 mb-1">
                  <span className="font-courier text-[11px] font-bold uppercase tracking-[0.12em] text-[#D4AA50]">
                    Verified Decision Records
                  </span>
                  <ShieldCheck className="w-4 h-4 text-[#D4AA50] shrink-0" aria-hidden="true" />
                </div>
                <p className="text-[14px] text-[#F0EAE1] leading-snug">
                  Ground choices in live benchmarks, trade-offs, and citation-backed audit trails.
                </p>
              </div>
            </div>
          </div>

          {/* Right Column: Elevated Warm Ivory / Obsidian Auth Card */}
          <div className="lg:col-span-5">
            <div className="bg-[#FAF6EC]/95 dark:bg-[#221F1C]/95 rounded-xl p-6 sm:p-7 border border-[#CFC7B2] dark:border-[#38332C] relative shadow-[0_22px_50px_rgba(38,33,27,0.12)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.5)]">
              {/* If user is already authenticated */}
              {!checkingAuth && currentUser && (
                <div className="mb-5 p-3.5 rounded-lg bg-[#EDE5D5] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] text-xs text-[#26211B] dark:text-[#F0EAE1] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      Currently signed in as:
                    </div>
                    <div className="font-mono text-[#524B42] dark:text-[#B5AC9D] mt-0.5">{currentUser.email}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        window.location.href = getDestinationUrl();
                      }}
                      className="px-3 py-1.5 bg-[#26211B] dark:bg-[#D4AA50] text-[#FAF6EC] dark:text-[#181614] font-semibold rounded-md transition text-xs cursor-pointer"
                    >
                      Go to Workspace &rarr;
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearStoredToken();
                        setCurrentUser(null);
                      }}
                      className="px-2.5 py-1.5 text-[#524B42] dark:text-[#B5AC9D] hover:text-[#26211B] dark:hover:text-[#F0EAE1] rounded-md transition text-xs border border-[#CFC7B2] dark:border-[#38332C] cursor-pointer"
                    >
                      Switch
                    </button>
                  </div>
                </div>
              )}

              {/* Card Heading */}
              <h2 className="font-newsreader text-[28px] sm:text-[30px] font-medium text-center text-[#26211B] dark:text-[#F0EAE1] tracking-tight mb-4">
                {mode === "forgot"
                  ? "Reset your password"
                  : mode === "signup"
                  ? "Create your workspace"
                  : "Sign in to workspace"}
              </h2>

              {/* Segmented Mode Switcher Tabs (Sign In | Create Account) */}
              {mode !== "forgot" ? (
                <div className="grid grid-cols-2 p-1 bg-[#E5DEC9] dark:bg-[#181614] rounded-full border border-[#CFC7B2]/80 dark:border-[#38332C] mb-5">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signin");
                      setError(null);
                      setSuccessMsg(null);
                    }}
                    className={`py-2 text-[14px] rounded-full transition-all cursor-pointer ${
                      mode === "signin"
                        ? "bg-[#181614] dark:bg-[#D4AA50] text-[#FAF6EC] dark:text-[#181614] font-bold shadow-xs"
                        : "text-[#4A433B] dark:text-[#B5AC9D] hover:text-[#26211B] dark:hover:text-[#F0EAE1] font-medium"
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signup");
                      setError(null);
                      setSuccessMsg(null);
                    }}
                    className={`py-2 text-[14px] rounded-full transition-all cursor-pointer ${
                      mode === "signup"
                        ? "bg-[#181614] dark:bg-[#D4AA50] text-[#FAF6EC] dark:text-[#181614] font-bold shadow-xs"
                        : "text-[#4A433B] dark:text-[#B5AC9D] hover:text-[#26211B] dark:hover:text-[#F0EAE1] font-medium"
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              ) : (
                <div className="mb-4 text-center space-y-2">
                  <p className="text-[13px] text-[#524B42] dark:text-[#B5AC9D] leading-relaxed">
                    Enter your workspace email below and we will generate a password reset link.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signin");
                      setError(null);
                      setSuccessMsg(null);
                      setDevResetUrl(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#75581F] dark:text-[#D4AA50] hover:underline cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Sign In
                  </button>
                </div>
              )}

              {/* Error & Success Feedback Alerts */}
              {error && (
                <div className="mb-4 p-3 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50/90 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200 text-xs flex items-start gap-2.5 animate-in fade-in">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div className="flex-1 leading-relaxed">
                    {error}
                    {error.includes("already exists") && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode("signin");
                          setError(null);
                        }}
                        className="block mt-1 font-bold underline text-rose-950 dark:text-rose-100 cursor-pointer"
                      >
                        Click here to switch to Sign In &rarr;
                      </button>
                    )}
                  </div>
                </div>
              )}

              {successMsg && (
                <div className="mb-4 p-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 text-xs space-y-2 animate-in fade-in">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span className="leading-relaxed font-medium">{successMsg}</span>
                  </div>
                  {devResetUrl && (
                    <Link
                      href={devResetUrl.replace(/^https?:\/\/[^/]+/, "")}
                      className="inline-flex items-center gap-1.5 font-courier font-bold text-emerald-950 dark:text-emerald-100 underline hover:opacity-80"
                    >
                      <span>Open Dev Reset Password Link</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  )}
                </div>
              )}

              {/* Google OAuth Button (Only Google SSO) */}
              {mode !== "forgot" && (
                <>
                  <button
                    type="button"
                    disabled={oauthLoading || loading}
                    onClick={handleGoogleSignIn}
                    className="w-full py-2.5 px-4 bg-white dark:bg-[#181614] hover:bg-[#F7F3EA] dark:hover:bg-[#2A2622] border border-[#CFC7B2] dark:border-[#38332C] hover:border-[#75581F] dark:hover:border-[#D4AA50] text-[#26211B] dark:text-[#F0EAE1] font-semibold text-[14px] rounded-lg transition flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50 shadow-2xs"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    <span>{oauthLoading ? "Connecting to Google..." : "Continue with Google"}</span>
                  </button>

                  <div className="relative my-4">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-[#CFC7B2] dark:border-[#38332C]" />
                    </div>
                    <div className="relative flex justify-center text-[12px] font-courier">
                      <span className="bg-[#FAF6EC] dark:bg-[#221F1C] px-3 text-[#524B42] dark:text-[#B5AC9D]">
                        or continue with email
                      </span>
                    </div>
                  </div>
                </>
              )}

              {/* Manual Email & Password Form */}
              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-[13px] font-semibold text-[#26211B] dark:text-[#F0EAE1] mb-1.5"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#524B42] dark:text-[#A89F91] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      id="auth-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@organization.com"
                      className="w-full pl-10 pr-4 py-2.5 text-[14px] bg-white dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] rounded-lg text-[#26211B] dark:text-[#F0EAE1] placeholder-[#6E655A] dark:placeholder-[#8F877A] focus:outline-none focus:border-[#75581F] dark:focus:border-[#D4AA50] transition font-mono"
                    />
                  </div>
                </div>

                {mode !== "forgot" && (
                  <div>
                    <label
                      htmlFor="auth-password"
                      className="block text-[13px] font-semibold text-[#26211B] dark:text-[#F0EAE1] mb-1.5"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#524B42] dark:text-[#A89F91] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                      <input
                        id="auth-password"
                        type={showPassword ? "text" : "password"}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="w-full pl-10 pr-10 py-2.5 text-[14px] bg-white dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] rounded-lg text-[#26211B] dark:text-[#F0EAE1] placeholder-[#6E655A] dark:placeholder-[#8F877A] focus:outline-none focus:border-[#75581F] dark:focus:border-[#D4AA50] transition font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#524B42] dark:text-[#B5AC9D] hover:text-[#26211B] dark:hover:text-[#F0EAE1] transition cursor-pointer p-1"
                        title={showPassword ? "Hide password" : "Show password"}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {/* Password complexity checklist (during signup) */}
                {mode === "signup" && (
                  <div className="p-3 bg-[#EDE5D5] dark:bg-[#181614] border border-[#CFC7B2] dark:border-[#38332C] rounded-lg text-xs space-y-1.5 font-courier">
                    <span className="font-bold text-[#26211B] dark:text-[#F0EAE1] block text-[12px] uppercase tracking-wider">
                      Password Criteria
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 text-[12px]">
                      <span className={`flex items-center gap-1.5 ${passwordChecks.minLength ? "text-emerald-800 dark:text-emerald-400 font-semibold" : "text-[#524B42] dark:text-[#B5AC9D]"}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${passwordChecks.minLength ? "bg-emerald-600" : "bg-[#CFC7B2] dark:bg-[#38332C]"}`} />
                        8+ characters
                      </span>
                      <span className={`flex items-center gap-1.5 ${passwordChecks.hasUpper ? "text-emerald-800 dark:text-emerald-400 font-semibold" : "text-[#524B42] dark:text-[#B5AC9D]"}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${passwordChecks.hasUpper ? "bg-emerald-600" : "bg-[#CFC7B2] dark:bg-[#38332C]"}`} />
                        Uppercase letter
                      </span>
                      <span className={`flex items-center gap-1.5 ${passwordChecks.hasLower ? "text-emerald-800 dark:text-emerald-400 font-semibold" : "text-[#524B42] dark:text-[#B5AC9D]"}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${passwordChecks.hasLower ? "bg-emerald-600" : "bg-[#CFC7B2] dark:bg-[#38332C]"}`} />
                        Lowercase letter
                      </span>
                      <span className={`flex items-center gap-1.5 ${passwordChecks.hasDigit ? "text-emerald-800 dark:text-emerald-400 font-semibold" : "text-[#524B42] dark:text-[#B5AC9D]"}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${passwordChecks.hasDigit ? "bg-emerald-600" : "bg-[#CFC7B2] dark:bg-[#38332C]"}`} />
                        Numeric digit
                      </span>
                      <span className={`flex items-center gap-1.5 col-span-2 ${passwordChecks.hasSpecial ? "text-emerald-800 dark:text-emerald-400 font-semibold" : "text-[#524B42] dark:text-[#B5AC9D]"}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${passwordChecks.hasSpecial ? "bg-emerald-600" : "bg-[#CFC7B2] dark:bg-[#38332C]"}`} />
                        Special character (!@#$%^&amp;*...)
                      </span>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-[#181614] dark:bg-[#D4AA50] hover:bg-[#26211B] dark:hover:bg-[#E5BE64] active:scale-[0.99] text-[#FAF6EC] dark:text-[#181614] font-semibold text-[14px] rounded-lg transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-xs"
                >
                  {loading ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-current/30 border-t-current rounded-full animate-spin" />
                      <span>Processing authentication...</span>
                    </>
                  ) : mode === "forgot" ? (
                    <>
                      <span>Generate Reset Link</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </>
                  ) : mode === "signup" ? (
                    <>
                      <span>Create Institutional Account</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </>
                  ) : (
                    <>
                      <span>Enter DecisionLens Workspace</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </>
                  )}
                </button>
              </form>

              {/* Compact Footer Actions: Forgot Password + Inline 1-Click Test Access */}
              <div className="pt-4 mt-4 border-t border-[#CFC7B2]/80 dark:border-[#38332C] flex items-center justify-between gap-3 text-[13px]">
                {mode === "signin" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMode("forgot");
                      setError(null);
                      setSuccessMsg(null);
                      setDevResetUrl(null);
                    }}
                    className="text-[#524B42] dark:text-[#B5AC9D] hover:text-[#26211B] dark:hover:text-[#F0EAE1] hover:underline font-medium cursor-pointer"
                  >
                    Forgot password?
                  </button>
                ) : (
                  <Link
                    href="/"
                    className="text-[#524B42] dark:text-[#B5AC9D] hover:text-[#26211B] dark:hover:text-[#F0EAE1] hover:underline font-medium"
                  >
                    &larr; Overview
                  </Link>
                )}

                <button
                  type="button"
                  onClick={() => setShowDemoOptions((prev) => !prev)}
                  aria-expanded={showDemoOptions}
                  className="inline-flex items-center gap-1 font-semibold text-[#75581F] dark:text-[#D4AA50] hover:underline cursor-pointer whitespace-nowrap"
                >
                  <span>1-Click Test Access</span>
                  {showDemoOptions ? (
                    <ChevronDown className="w-3.5 h-3.5 rotate-180 transition-transform" />
                  ) : (
                    <ArrowRight className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {/* Expandable Demo Profiles Drawer (keeps resting card clean) */}
              {showDemoOptions && (
                <div className="mt-3 pt-3 border-t border-[#CFC7B2]/60 dark:border-[#38332C] space-y-2 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between text-[12px] text-[#524B42] dark:text-[#B5AC9D] font-courier">
                    <span className="font-bold uppercase tracking-wider text-[#75581F] dark:text-[#D4AA50]">
                      Demo Profiles
                    </span>
                    <span>No password required</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-courier">
                    <button
                      type="button"
                      disabled={oauthLoading}
                      onClick={() => handleExecuteOAuth("alex.lead@google.com", "Alex Lead (Lead Architect)")}
                      className="p-2.5 bg-[#EDE5D5] dark:bg-[#181614] hover:bg-[#E5DEC9] dark:hover:bg-[#2A2622] border border-[#CFC7B2] dark:border-[#38332C] hover:border-[#75581F] dark:hover:border-[#D4AA50] rounded-md text-left transition group cursor-pointer"
                    >
                      <div className="text-xs font-bold text-[#26211B] dark:text-[#F0EAE1] group-hover:text-[#75581F] dark:group-hover:text-[#D4AA50]">
                        Alex Lead
                      </div>
                      <div className="text-[12px] text-[#524B42] dark:text-[#B5AC9D] truncate">
                        Lead Architect
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={oauthLoading}
                      onClick={() => handleExecuteOAuth("sarah.director@enterprise.com", "Sarah Director (VP Eng)")}
                      className="p-2.5 bg-[#EDE5D5] dark:bg-[#181614] hover:bg-[#E5DEC9] dark:hover:bg-[#2A2622] border border-[#CFC7B2] dark:border-[#38332C] hover:border-[#75581F] dark:hover:border-[#D4AA50] rounded-md text-left transition group cursor-pointer"
                    >
                      <div className="text-xs font-bold text-[#26211B] dark:text-[#F0EAE1] group-hover:text-[#75581F] dark:group-hover:text-[#D4AA50]">
                        Sarah Director
                      </div>
                      <div className="text-[12px] text-[#524B42] dark:text-[#B5AC9D] truncate">
                        VP of Engineering
                      </div>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
