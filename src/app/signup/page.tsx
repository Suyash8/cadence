"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { MS_PER_DAY_BILLING, TRIAL_DURATION_DAYS } from "@/domain/engine/entitlements";
import { WORKSPACE_COPY } from "@/lib/copy/dictionary";
import { apiFetch, setCsrfToken } from "../_components/api-client";
import { CadenceMark } from "../_components/CadenceMark";
import { ThemeToggle } from "../_components/ThemeToggle";

interface AuthResponse {
  userId: string;
  email: string;
  csrfToken: string;
  trialEndsAt?: number | null;
}

export default function SignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [trialDays, setTrialDays] = useState<number | null>(null);

  // The trial offer and its end date are shown before the account exists, so the date is on
  // screen at the moment of signup rather than only afterwards in an email.
  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<{ trialEnabled?: boolean; trialDays?: number }>(
        "/api/capabilities",
      );
      if (!active) return;
      if (res.ok && res.data?.trialEnabled) {
        setTrialDays(res.data.trialDays ?? TRIAL_DURATION_DAYS);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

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
    <div className="min-h-screen flex flex-col bg-ground text-ink">
      <header className="flex h-14 items-center justify-between px-4 md:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-caption font-medium text-ink-soft hover:text-ink no-underline transition-colors"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Back</span>
        </Link>
        <ThemeToggle />
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 items-center justify-center px-4 py-10"
      >
        <div className="w-full max-w-110">
          <div className="border-t-2 border-ink pt-6 space-y-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2">
                <CadenceMark size={14} />
                <span className="type-micro">Create account</span>
              </div>
              <h1 className="type-h1 m-0 text-ink">{WORKSPACE_COPY["signup.h1"]}</h1>
              <p className="m-0 text-body text-ink-soft">
                {WORKSPACE_COPY["signup.sub"]}
              </p>
            </div>

            {trialDays !== null && (
              <div className="border border-line bg-sunk px-3 py-2 text-caption leading-normal text-ink-soft">
                <span className="font-medium text-ink">
                  {trialDays} days of Pro. No card.
                </span>{" "}
                Starts when you create this account and ends on{" "}
                <span className="font-medium text-ink">
                  {new Date(Date.now() + trialDays * MS_PER_DAY_BILLING).toLocaleDateString(
                    undefined,
                    { day: "numeric", month: "short", year: "numeric" },
                  )}
                </span>
                . After that the account moves to Starter: your plan, streak, mastery and review
                cards all stay.
              </div>
            )}

            {error && (
              <div
                key={shakeKey}
                role="alert"
                className="cadence-shake border-l-2 border-action pl-3 py-1 text-caption text-action-text"
              >
                {error}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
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
                optionalTag="At least 8 characters"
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
                optionalTag="If you have one"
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
                {submitting ? "Creating account" : WORKSPACE_COPY["signup.submit"]}
                {!submitting && <ArrowRight size={14} />}
              </Button>
            </form>

            <p className="m-0 text-caption leading-normal text-ink-muted">
              {WORKSPACE_COPY["signup.legal"]}
            </p>

            <p className="m-0 border-t border-line pt-4 text-caption text-ink-muted">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-medium text-ink no-underline hover:underline"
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
