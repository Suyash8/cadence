"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { apiFetch, setCsrfToken } from "../_components/api-client";
import { CadenceMark } from "../_components/CadenceMark";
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
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <header className="border-b border-hairline px-4 md:px-8 h-14 flex items-center justify-between bg-surface">
        <Link
          href="/"
          className="flex items-center gap-2 no-underline font-semibold text-sm tracking-tight text-ink"
        >
          <CadenceMark size={16} />
          <span>Cadence</span>
        </Link>
        <ThemeToggle />
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 flex items-center justify-center p-4 md:p-6"
      >
        <div className="w-full max-w-md space-y-4">
          <div className="cadence-card-elevated p-7 space-y-5">
            <div className="space-y-1.5">
              <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-muted">
                Workspace Sign In
              </div>
              <h1 className="text-2xl font-semibold tracking-tight m-0 text-ink">Welcome back</h1>
              <p className="text-sm m-0 text-muted">
                Sign in to continue your personalized interview sprint.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-weak text-weak bg-weak-soft text-xs font-medium"
              >
                {error}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="login-email" className="block text-xs font-medium text-ink">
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
                  <label htmlFor="login-password" className="block text-xs font-medium text-ink">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="text-xs font-medium cursor-pointer bg-transparent border-0 p-0 text-accent hover:underline"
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

            <p className="text-sm m-0 text-muted border-t border-hairline pt-4">
              New to Cadence?{" "}
              <Link
                href="/signup"
                className="font-semibold no-underline text-accent hover:underline"
              >
                Create a free account
              </Link>
            </p>
          </div>

          <p className="text-center text-[11px] font-mono-tabular text-muted m-0">
            72 skills · In-browser PostgreSQL · Deterministic scoring
          </p>
        </div>
      </main>
    </div>
  );
}
