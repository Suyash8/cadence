"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { apiFetch, setCsrfToken } from "./_components/api-client";
import type { AuthMeResponse } from "./_components/AppShell";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiFetch<AuthMeResponse>("/api/auth/me");
      if (!active) return;
      if (!res.ok || !res.data) {
        router.replace("/login");
        return;
      }
      setCsrfToken(res.data.csrfToken);
      if (!res.data.profile.onboarding_completed) {
        router.replace("/onboarding");
      } else {
        router.replace("/today");
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="min-h-screen flex items-center justify-center p-6"
    >
      <div className="cadence-card p-6 max-w-md w-full text-center space-y-2">
        <h1 className="text-lg font-semibold m-0">Cadence</h1>
        <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
          Checking session...
        </p>
      </div>
    </main>
  );
}
