import type { NextConfig } from "next";

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://checkout.razorpay.com https://js.stripe.com https://cdn.jsdelivr.net/pyodide/",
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

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "@node-rs/argon2", "pg", "pyodide"],
  // Named files, not ./content/**/*: the packs the loader reads are traced, and a stray file
  // dropped in content/ (a .orig, an editor backup) is not shipped into every API bundle.
  outputFileTracingIncludes: {
    "/api/**": [
      "./drizzle/**/*",
      "./content/skill-dag.json",
      "./content/tracks/*.json",
      "./content/loop-profiles/*.json",
      "./content/packs/dsa-problems.json",
      "./content/packs/sql-drills.json",
      "./content/packs/core-cs-cards.json",
      "./content/packs/mcq-diagnostic.json",
      "./content/packs/coding-probes.json",
      "./content/packs/machine-coding.json",
      "./content/packs/micro-lessons.json",
      // The wasm judge loads its worker and the Pyodide runtime by path at runtime, so the
      // deployment has to carry both even though no import statement mentions them.
      "./src/infrastructure/sandbox/pyodide-worker.mjs",
      "./node_modules/pyodide/**",
      "./src/infrastructure/sandbox/sql-judge-worker.mjs",
      "./node_modules/@electric-sql/pglite/**",
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
      // Route-scoped Cross-Origin Isolation for Pyodide SharedArrayBuffer SIGINT
      // Keeps /pricing and /settings/billing free of COEP so Razorpay & Stripe popups never break.
      {
        source: "/today",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
        ],
      },
      {
        source: "/today/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
        ],
      },
      {
        source: "/study/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
        ],
      },
      {
        source: "/sandbox/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
        ],
      },
    ];
  },
};

export default nextConfig;
