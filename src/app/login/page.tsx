"use client";

import { ArrowRight } from "lucide-react";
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

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const res = await apiFetch<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: { email: email.trim(), password },
    });

    setSubmitting(false);
    if (!res.ok || !res.data) {
      setError(res.error ?? "Sign in failed.");
      return;
    }
    setCsrfToken(res.data.csrfToken);
    router.replace("/today");
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className="border-b px-4 md:px-8 h-16 flex items-center justify-between"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <Link
          href="/"
          className="flex items-center gap-2 no-underline font-semibold text-base tracking-tight"
          style={{ color: "var(--text-ink)" }}
        >
          <span
            className="w-7 h-7 rounded-md inline-flex items-center justify-center text-xs font-bold"
            style={{ backgroundColor: "var(--brand-fill)", color: "var(--brand-fill-ink)" }}
          >
            C
          </span>
          <span>Cadence</span>
        </Link>
        <ThemeToggle />
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 flex items-center justify-center p-4">
        <div className="cadence-card-elevated p-7 w-full max-w-md space-y-5">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight m-0">Welcome back</h1>
            <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
              Sign in to continue your personalized interview sprint.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg border text-xs font-medium"
              style={{
                borderColor: "var(--status-weak)",
                color: "var(--status-weak)",
                backgroundColor: "var(--weak-soft)",
              }}
            >
              {error}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="login-email" className="block text-xs font-medium">
                Email address
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="username"
                spellCheck={false}
                enterKeyHint="next"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="cadence-input"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="login-password" className="block text-xs font-medium">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="text-xs font-medium cursor-pointer bg-transparent border-0 p-0"
                  style={{ color: "var(--accent-text)" }}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                enterKeyHint="done"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="cadence-input"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="cadence-btn-primary w-full py-2.5 px-4 text-sm inline-flex items-center justify-center gap-1.5"
            >
              {submitting ? "Signing in..." : "Sign In"}
              <ArrowRight size={15} />
            </button>
          </form>

          <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
            New to Cadence?{" "}
            <Link
              href="/signup"
              className="font-semibold no-underline"
              style={{ color: "var(--accent-text)" }}
            >
              Create a free account
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
