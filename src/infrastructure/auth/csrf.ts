import crypto from "node:crypto";

export function constantTimeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export interface CsrfCheckInput {
  method: string;
  originHeader: string | null;
  refererHeader?: string | null;
  hostHeader: string | null;
  appUrl: string;
  csrfHeader: string | null;
  sessionCsrfToken: string | null;
  requireSessionToken?: boolean;
}

export type CsrfCheckResult = { ok: true } | { ok: false; reason: string };

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function verifyCsrfAndOrigin(input: CsrfCheckInput): CsrfCheckResult {
  if (SAFE_METHODS.has(input.method.toUpperCase())) {
    return { ok: true };
  }

  let expectedUrl: URL;
  try {
    expectedUrl = new URL(input.appUrl);
  } catch {
    return { ok: false, reason: "Invalid APP_URL configuration." };
  }

  if (input.originHeader) {
    let originUrl: URL;
    try {
      originUrl = new URL(input.originHeader);
    } catch {
      return { ok: false, reason: "Malformed Origin header." };
    }
    if (originUrl.origin !== expectedUrl.origin) {
      return { ok: false, reason: "Origin mismatch." };
    }
  } else if (input.refererHeader) {
    let refererUrl: URL;
    try {
      refererUrl = new URL(input.refererHeader);
    } catch {
      return { ok: false, reason: "Malformed Referer header." };
    }
    if (refererUrl.origin !== expectedUrl.origin) {
      return { ok: false, reason: "Referer origin mismatch." };
    }
  } else {
    return { ok: false, reason: "Missing Origin and Referer headers." };
  }

  const requireSessionToken = input.requireSessionToken ?? true;
  if (requireSessionToken) {
    if (!input.csrfHeader || !input.sessionCsrfToken) {
      return { ok: false, reason: "Missing CSRF token." };
    }
    if (!constantTimeEqual(input.csrfHeader, input.sessionCsrfToken)) {
      return { ok: false, reason: "Invalid CSRF token." };
    }
  }

  return { ok: true };
}
