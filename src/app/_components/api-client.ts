export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
  errors: string[];
  requestId?: string | null;
}

let inMemoryCsrfToken: string | null = null;

export const SESSION_EXPIRED_EVENT = "cadence:session-expired";

export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
}

export function getCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

export async function apiFetch<T>(
  url: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: unknown;
    timeoutMs?: number;
    /** GET only: revalidate the browser's cached copy instead of bypassing the cache. */
    revalidate?: boolean;
  } = {},
): Promise<ApiResult<T>> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {
    accept: "application/json",
  };

  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }

  if (method !== "GET" && inMemoryCsrfToken) {
    headers["x-csrf-token"] = inMemoryCsrfToken;
  }

  try {
    const init: RequestInit = {
      method,
      // Generation and judging are slow; everything else should fail rather than hang.
      signal: AbortSignal.timeout(options.timeoutMs ?? 90_000),
      headers,
      credentials: "same-origin",
      // A JSON read must never come back from the browser cache: after a generation or an
      // import the next catalog/plan read has to show the new drill immediately.
      ...(method === "GET"
        ? { cache: (options.revalidate ? "no-cache" : "no-store") as RequestCache }
        : {}),
    };
    if (options.body !== undefined) {
      init.body = JSON.stringify(options.body);
    }

    const res = await fetch(url, init);
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }

    if (parsed && typeof parsed.csrfToken === "string") {
      inMemoryCsrfToken = parsed.csrfToken;
    }

    if (!res.ok) {
      if (res.status === 401 && typeof window !== "undefined" && !url.startsWith("/api/auth/")) {
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      }
      const errors: string[] = [];
      if (Array.isArray(parsed?.errors)) {
        for (const item of parsed.errors) {
          if (typeof item === "string") errors.push(item);
        }
      } else if (Array.isArray(parsed?.issues)) {
        for (const item of parsed.issues) {
          if (typeof item === "string") errors.push(item);
        }
      }
      const requestId =
        (typeof parsed?.requestId === "string" && parsed.requestId.length > 0
          ? parsed.requestId
          : null) ?? res.headers.get("x-request-id");
      const baseMsg =
        (typeof parsed?.message === "string" ? parsed.message : null) ??
        (typeof parsed?.error === "string" ? parsed.error : null) ??
        (errors.length > 0 ? errors.join("; ") : null) ??
        `Request failed (HTTP ${res.status})`;
      const errMsg =
        res.status >= 500 && requestId && !baseMsg.includes(requestId)
          ? `${baseMsg} (ref: ${requestId})`
          : baseMsg;
      // Preserve parsed error payload (e.g. HTTP 402 requiredTier, code, resetsAtIso) for UpgradeModal
      return {
        ok: false,
        status: res.status,
        data: (parsed as T | null) ?? null,
        error: errMsg,
        errors,
        requestId,
      };
    }

    // A logged drill pays XP; tell the counters on screen.
    if (typeof window !== "undefined" && typeof parsed?.xpGained === "number") {
      window.dispatchEvent(new Event("cadence:game-changed"));
    }

    return {
      ok: true,
      status: res.status,
      data: parsed as T | null,
      error: null,
      errors: [],
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: err instanceof Error ? err.message : "Network error",
      errors: [],
    };
  }
}

export function makeClientEventId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}:${crypto.randomUUID()}`;
  }
  return `${prefix}:${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
