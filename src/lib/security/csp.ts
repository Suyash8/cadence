/**
 * Content Security Policy (SEC-08).
 *
 * Pages get a per-request nonce from src/proxy.ts, so inline script only runs when Cadence
 * rendered it. Responses that are not pages (API, the Python worker) get the same policy
 * without a nonce from next.config.ts, which allows no inline script at all.
 */
export function contentSecurityPolicy(nonce?: string, dev = false): string {
  const script = [
    "script-src 'self'",
    ...(nonce ? [`'nonce-${nonce}'`] : []),
    // React's development build uses eval for stack traces. Production never gets this.
    ...(dev ? ["'unsafe-eval'"] : []),
    "'wasm-unsafe-eval'",
    "https://checkout.razorpay.com",
    "https://js.stripe.com",
    "https://cdn.jsdelivr.net/pyodide/",
  ].join(" ");

  return [
    "default-src 'self'",
    script,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "connect-src 'self' data: blob: https://api.razorpay.com https://lumberjack.razorpay.com https://api.stripe.com https://cdn.jsdelivr.net/pyodide/",
    "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com https://js.stripe.com https://hooks.stripe.com",
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self' https://checkout.stripe.com",
  ].join("; ");
}
