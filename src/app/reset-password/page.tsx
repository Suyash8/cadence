"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { apiFetch } from "../_components/api-client";
import { CadenceMark } from "../_components/CadenceMark";

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleRequestReset(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await apiFetch<{ message?: string }>("/api/auth/forgot-password", {
      method: "POST",
      body: { email },
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? "Unable to request password reset.");
      return;
    }
    setMessage(res.data?.message ?? "If an account exists for that email, a reset link was sent.");
  }

  async function handleCompleteReset(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await apiFetch<{ message?: string }>("/api/auth/reset-password", {
      method: "POST",
      body: { token, newPassword },
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error ?? "Unable to reset password.");
      return;
    }
    setMessage(res.data?.message ?? "Password updated. You can sign in now.");
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] px-4">
      <div className="w-full max-w-[400px] rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-6 shadow-[var(--shadow-card)] space-y-5">
        <div className="flex items-center gap-2 font-semibold text-[14px] text-[var(--text-ink)]">
          <CadenceMark size={16} />
          <span>Cadence</span>
        </div>

        <div className="space-y-1">
          <h1 className="type-h2 m-0 text-[var(--text-ink)]">
            {token ? "Choose a new password" : "Reset your password"}
          </h1>
          <p className="m-0 text-[13px] text-[var(--text-secondary)]">
            {token
              ? "Enter a new password (at least 10 characters). Existing sessions will be signed out."
              : "Enter your account email and we will send a single-use reset link."}
          </p>
        </div>

        {error && (
          <div role="alert" className="rounded-[6px] border border-[var(--status-weak)] bg-[var(--status-weak-soft)] px-3 py-2 text-[12.5px] text-[var(--status-weak)]">
            {error}
          </div>
        )}
        {message && (
          <div role="status" className="rounded-[6px] border border-[var(--status-confirmed)] bg-[var(--status-confirmed-soft)] px-3 py-2 text-[12.5px] text-[var(--status-confirmed)]">
            {message}
          </div>
        )}

        {token ? (
          <form onSubmit={(e) => void handleCompleteReset(e)} className="space-y-4">
            <Input
              type="password"
              label="New password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={10}
              required
            />
            <Button type="submit" variant="primary" loading={busy} className="w-full">
              Update password
            </Button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleRequestReset(e)} className="space-y-4">
            <Input
              type="email"
              label="Email address"
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Button type="submit" variant="primary" loading={busy} className="w-full">
              Send reset link
            </Button>
          </form>
        )}

        <div className="text-center text-[12.5px]">
          <Link href="/login" className="text-[var(--brand-text)] no-underline hover:underline">
            Back to sign in
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordInner />
    </Suspense>
  );
}
