import type {
  PlatformAcSubmission,
  PlatformSyncAdapter,
  PlatformSyncResult,
} from "@/application/ports/adapters";

export interface LeetCodeAdapterOptions {
  fetchFn?: typeof fetch;
  endpoint?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
}

const LEETCODE_SYNC_QUERY = `
  query cadenceSync($username: String!, $limit: Int!) {
    matchedUser(username: $username) {
      username
    }
    recentAcSubmissionList(username: $username, limit: $limit) {
      id
      title
      titleSlug
      timestamp
    }
  }
`.trim();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface RawGraphQlResponse {
  data?: {
    matchedUser?: { username?: string } | null;
    recentAcSubmissionList?: Array<{
      id?: string;
      title?: string;
      titleSlug?: string;
      timestamp?: string | number;
    }> | null;
  };
  errors?: Array<{ message?: string }>;
}

/**
 * Best-effort server-side LeetCode GraphQL adapter (§5).
 * Never throws unhandled network errors; degrades cleanly to { ok: false, unavailable: true, reason }.
 */
export class LeetCodeGraphQLAdapter implements PlatformSyncAdapter {
  readonly platform = "leetcode" as const;
  private readonly fetchFn: typeof fetch;
  private readonly endpoint: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;

  constructor(options: LeetCodeAdapterOptions = {}) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.endpoint = options.endpoint ?? "https://leetcode.com/graphql";
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 250;
  }

  async fetchRecentAccepted(username: string, limit: number = 20): Promise<PlatformSyncResult> {
    const trimmed = username.trim();
    if (!trimmed) {
      return { ok: false, unavailable: true, reason: "LeetCode username is empty." };
    }

    let lastReason = "LeetCode sync unavailable.";

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      if (attempt > 0 && this.retryDelayMs > 0) {
        await sleep(this.retryDelayMs * Math.pow(2, attempt - 1));
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const res = await this.fetchFn(this.endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
          },
          body: JSON.stringify({
            query: LEETCODE_SYNC_QUERY,
            variables: { username: trimmed, limit },
          }),
          signal: controller.signal,
        });

        if (res.status === 429 || res.status >= 500) {
          lastReason = `LeetCode HTTP ${res.status}.`;
          continue;
        }
        if (!res.ok) {
          return {
            ok: false,
            unavailable: true,
            reason: `LeetCode returned an error (${res.status}).`,
          };
        }

        const json = (await res.json()) as RawGraphQlResponse;
        if (Array.isArray(json.errors) && json.errors.length > 0) {
          const msg = json.errors.map((e) => e.message ?? "GraphQL error").join("; ");
          return { ok: false, unavailable: true, reason: msg };
        }

        const matchedUser = json.data?.matchedUser;
        if (!matchedUser || !matchedUser.username) {
          return {
            ok: false,
            unavailable: true,
            reason: `No LeetCode account named "${trimmed}".`,
          };
        }

        const rawList = json.data?.recentAcSubmissionList ?? [];
        const submissions: PlatformAcSubmission[] = [];
        for (const item of rawList) {
          if (!item || !item.id || !item.titleSlug) continue;
          const tsNum = Number(item.timestamp ?? 0);
          submissions.push({
            id: String(item.id),
            title: String(item.title ?? item.titleSlug),
            titleSlug: String(item.titleSlug),
            timestampSec: Number.isFinite(tsNum) ? Math.floor(tsNum) : 0,
          });
        }

        return {
          ok: true,
          username: matchedUser.username,
          submissions,
        };
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          lastReason = `LeetCode sync timed out after ${this.timeoutMs} ms.`;
        } else {
          lastReason = err instanceof Error ? err.message : "Network error during LeetCode sync.";
        }
      } finally {
        clearTimeout(timer);
      }
    }

    return { ok: false, unavailable: true, reason: lastReason };
  }
}
