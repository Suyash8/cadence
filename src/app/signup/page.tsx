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
                Create Workspace
              </div>
              <h1 className="text-2xl font-semibold tracking-tight m-0 text-ink">
                Start your interview sprint
              </h1>
              <p className="text-sm m-0 text-muted">
                We begin with a quick adaptive skill check — skip any topic you want.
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
                <label htmlFor="signup-email" className="block text-xs font-medium text-ink">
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
                  className="cadence-input"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="signup-password" className="block text-xs font-medium text-ink">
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
                  id="signup-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={8}
                  placeholder="At least 8 characters"
                  enterKeyHint="next"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="cadence-input"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="signup-invite" className="block text-xs font-medium text-ink">
                  Invite code{" "}
                  <span className="font-normal text-muted">(only if your server requires one)</span>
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
                  className="cadence-input"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="cadence-btn-primary w-full py-2.5 px-4 text-sm inline-flex items-center justify-center gap-1.5"
              >
                {submitting ? "Creating account..." : "Create Account & Begin"}
                <ArrowRight size={15} />
              </button>
            </form>

            <p className="text-sm m-0 text-muted border-t border-hairline pt-4">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-semibold no-underline text-accent hover:underline"
              >
                Sign in
              </Link>
            </p>
          </div>

          <p className="text-center text-[11px] font-mono-tabular text-muted m-0">
            Free to self-host · No credit card required
          </p>
        </div>
      </main>
    </div>
  );
}
