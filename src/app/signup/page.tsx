"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { apiFetch, setCsrfToken } from "../_components/api-client";
import { ThemeToggle } from "../_components/ThemeToggle";

interface AuthResponse {
  userId: string;
  email: string;
  csrfToken: string;
}

export default function SignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const detectedTz =
      typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";

    const res = await apiFetch<AuthResponse>("/api/auth/signup", {
      method: "POST",
      body: {
        email: email.trim(),
        password,
        ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {}),
        timezone: detectedTz || "UTC",
      },
    });

    setSubmitting(false);
    if (!res.ok || !res.data) {
      setError(res.error ?? "Account creation failed.");
      return;
    }
    setCsrfToken(res.data.csrfToken);
    router.replace("/onboarding");
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className="border-b px-4 py-2.5 flex items-center justify-between"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <span className="font-semibold text-sm tracking-tight">CADENCE</span>
        <ThemeToggle />
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 flex items-center justify-center p-4">
        <div className="cadence-card p-6 w-full max-w-md space-y-5">
          <div>
            <h1 className="text-xl font-semibold m-0">Create Cadence account</h1>
            <p className="text-xs mt-1 mb-0" style={{ color: "var(--text-muted)" }}>
              Starts with a test-first baseline diagnostic (~55 min, skippable per domain).
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded border text-xs font-medium"
              style={{
                borderColor: "var(--status-weak)",
                color: "var(--status-weak)",
                backgroundColor: "var(--bg-canvas)",
              }}
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <label htmlFor="signup-email" className="block text-xs font-medium">
                Email address
              </label>
              <input
                id="signup-email"
                name="email"
                type="email"
                autoComplete="username"
                spellCheck={false}
                enterKeyHint="next"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded border"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-ink)",
                }}
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label htmlFor="signup-password" className="block text-xs font-medium">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="text-xs underline cursor-pointer bg-transparent border-0 p-0"
                  style={{ color: "var(--accent-text)" }}
                >
                  {showPassword ? "Hide password" : "Show password"}
                </button>
              </div>
              <span
                id="signup-pwd-hint"
                className="block text-xs"
                style={{ color: "var(--text-muted)" }}
              >
                Minimum 8 characters.
              </span>
              <input
                id="signup-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                aria-describedby="signup-pwd-hint"
                minLength={8}
                enterKeyHint="next"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded border"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-ink)",
                }}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="signup-invite" className="block text-xs font-medium">
                Invite code (if required by server)
              </label>
              <input
                id="signup-invite"
                name="inviteCode"
                type="text"
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="done"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded border"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-ink)",
                }}
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 px-4 rounded text-sm font-semibold cursor-pointer"
              style={{
                backgroundColor: "var(--brand-fill)",
                color: "var(--brand-fill-ink)",
              }}
            >
              {submitting ? "Creating Account..." : "Create Account"}
            </button>
          </form>

          <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
            Already registered?{" "}
            <Link href="/login" className="underline" style={{ color: "var(--accent-text)" }}>
              Sign in
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
