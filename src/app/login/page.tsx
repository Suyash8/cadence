"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import { apiFetch, setCsrfToken } from "../_components/api-client";
import { CadenceMark } from "../_components/CadenceMark";
import { ThemeToggle } from "../_components/ThemeToggle";

interface AuthResponse {
  userId: string;
  email: string;
  csrfToken: string;
}

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/today";
  return raw;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeNextPath(searchParams.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [rateLimitSec, setRateLimitSec] = useState(0);

  useEffect(() => {
    if (rateLimitSec <= 0) return;
    const t = setInterval(() => {
      setRateLimitSec((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [rateLimitSec]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (rateLimitSec > 0) return;
    setError(null);
    setSubmitting(true);

    const res = await apiFetch<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: { email: email.trim(), password },
    });

    setSubmitting(false);
    if (!res.ok || !res.data) {
      if (res.status === 429) {
        setRateLimitSec(18);
        setError("Too many requests in 60 seconds. Wait 18s — local SQL and editor still work.");
      } else {
        setError(res.error ?? WORKSPACE_COPY["err.authInvalid"]);
      }
      setShakeKey((k) => k + 1);
      return;
    }
    setCsrfToken(res.data.csrfToken);
    router.replace(nextPath);
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-ink)]">
      <header className="flex h-14 items-center justify-between px-4 md:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-ink)] no-underline transition-colors"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Back to Cadence</span>
        </Link>
        <ThemeToggle />
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 items-center justify-center px-4 py-8"
      >
        <div className="w-full max-w-[420px] space-y-4">
          <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-7 shadow-[var(--shadow-card)] space-y-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2">
                <CadenceMark size={16} />
                <span className="type-micro text-[var(--text-muted)]">WORKSPACE SIGN IN</span>
              </div>
              <h1 className="type-h1 m-0 text-[var(--text-ink)]">{WORKSPACE_COPY["login.h1"]}</h1>
              <p className="m-0 text-[13.5px] text-[var(--text-secondary)]">
                {WORKSPACE_COPY["login.sub"]}
              </p>
            </div>

            {error && (
              <div
                key={shakeKey}
                role="alert"
                className="cadence-shake rounded-[6px] border border-[var(--status-weak)] bg-[var(--status-weak-soft)] px-3 py-2.5 text-[12.5px] font-medium text-[var(--status-weak)]"
              >
                {error}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-3.5">
              <Input
                id="login-email"
                name="email"
                type="email"
                label={WORKSPACE_COPY["login.email.label"]}
                placeholder={WORKSPACE_COPY["login.email.ph"]}
                autoComplete="username"
                spellCheck={false}
                enterKeyHint="next"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
              />

              <Input
                id="login-password"
                name="password"
                type="password"
                label={WORKSPACE_COPY["login.pass.label"]}
                autoComplete="current-password"
                enterKeyHint="done"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
              />

              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={submitting}
                disabled={rateLimitSec > 0}
                className="w-full mt-1"
              >
                {rateLimitSec > 0
                  ? `Wait ${rateLimitSec}s before trying again`
                  : submitting
                    ? "Signing in..."
                    : WORKSPACE_COPY["login.submit"]}
                {!submitting && rateLimitSec === 0 && <ArrowRight size={15} />}
              </Button>
            </form>

            <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-4 text-[13px] text-[var(--text-secondary)]">
              <span>
                New to Cadence?{" "}
                <Link
                  href="/signup"
                  className="font-semibold text-[var(--brand-text)] no-underline hover:underline"
                >
                  Create an account
                </Link>
              </span>
              <Link
                href="/reset-password"
                className="text-[12.5px] text-[var(--text-muted)] no-underline hover:text-[var(--brand-text)] hover:underline"
              >
                Forgot password?
              </Link>
            </div>
          </div>

          <p className="m-0 text-center font-mono text-[11px] text-[var(--text-muted)]">
            120 skills · in-browser PostgreSQL SQL · Deterministic BKT + FSRS-6
          </p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg-canvas)]" />}>
      <LoginForm />
    </Suspense>
  );
}
