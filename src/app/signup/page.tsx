"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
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

export default function SignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      setShakeKey((k) => k + 1);
      return;
    }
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
      setShakeKey((k) => k + 1);
      return;
    }
    setCsrfToken(res.data.csrfToken);
    router.replace("/onboarding");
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
                <span className="type-micro text-[var(--text-muted)]">CREATE WORKSPACE</span>
              </div>
              <h1 className="type-h1 m-0 text-[var(--text-ink)]">{WORKSPACE_COPY["signup.h1"]}</h1>
              <p className="m-0 text-[13.5px] text-[var(--text-secondary)]">
                {WORKSPACE_COPY["signup.sub"]}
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
                id="signup-email"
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
                id="signup-password"
                name="password"
                type="password"
                label={WORKSPACE_COPY["login.pass.label"]}
                optionalTag="Min 8 chars"
                autoComplete="new-password"
                minLength={8}
                placeholder="At least 8 characters"
                enterKeyHint="next"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
              />

              <Input
                id="signup-invite"
                name="inviteCode"
                type="text"
                label="Invite code"
                optionalTag="Optional"
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="done"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
              />

              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={submitting}
                className="w-full mt-1"
              >
                {submitting ? "Creating workspace..." : WORKSPACE_COPY["signup.submit"]}
                {!submitting && <ArrowRight size={15} />}
              </Button>
            </form>

            <p className="m-0 text-[12px] leading-[1.5] text-[var(--text-muted)]">
              {WORKSPACE_COPY["signup.legal"]}
            </p>

            <p className="m-0 border-t border-[var(--border-hairline)] pt-4 text-[13px] text-[var(--text-secondary)]">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-semibold text-[var(--brand-text)] no-underline hover:underline"
              >
                Sign in
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
