import { z } from "zod";

const BooleanString = z.enum(["true", "false"]).transform((v) => v === "true");

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    DATABASE_SSL_CA: z
      .string()
      .default("")
      .transform((s) => s.trim()),
    DATABASE_SSL_REJECT_UNAUTHORIZED: BooleanString.optional(),
    PG_POOL_MAX: z.preprocess(
      (v) => (v === "" ? undefined : v),
      z.coerce.number().int().min(1).max(50).optional(),
    ),
    TRUSTED_PROXY_HOPS: z.preprocess(
      (v) => (v === "" ? undefined : v),
      z.coerce.number().int().min(0).max(10).default(1),
    ),
    APP_URL: z.string().url().default("http://localhost:3000"),
    COOKIE_SECURE: BooleanString.optional(),
    // Set by the Vercel runtime; used to catch local settings carried into a deployment.
    VERCEL: z.string().optional(),
    ALLOW_SIGNUP: z.enum(["true", "false", "invite"]).default("true"),
    // Signup trial (14 days of Pro, no card). Off by default: the payment rail is not live yet,
    // and a trial that ends with no way to pay is a dead end. Set to "true" to enable it.
    TRIAL_SIGNUP_ENABLED: z.enum(["true", "false"]).default("false"),
    INVITE_CODES: z
      .string()
      .default("")
      .transform((raw) =>
        raw
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.length > 0),
      ),
    JUDGE0_URL: z
      .string()
      .default("")
      .transform((s) => s.trim())
      .refine(
        (s) => {
          if (s === "") return true;
          try {
            const parsed = new URL(s);
            return parsed.protocol === "http:" || parsed.protocol === "https:";
          } catch {
            return false;
          }
        },
        { message: "JUDGE0_URL must be an empty string or a valid http(s) URL." },
      ),
    BRIDGE_ALLOWED_HOSTS: z
      .string()
      .default("leetcode.com,neetcode.io,postgresql.org,en.cppreference.com,docs.python.org,go.dev")
      .transform((raw) =>
        raw
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter((s) => s.length > 0),
      ),
  })
  .superRefine((env, ctx) => {
    const isHttpsApp = env.APP_URL.startsWith("https://");
    if (env.NODE_ENV === "production" && env.VERCEL && !isHttpsApp) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["APP_URL"],
        message: "APP_URL must be the public https address when deployed on Vercel.",
      });
    }
    if (env.NODE_ENV === "production" && isHttpsApp && env.COOKIE_SECURE === false) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["COOKIE_SECURE"],
        message: 'COOKIE_SECURE cannot be "false" when NODE_ENV="production" and APP_URL is https.',
      });
    }
  })
  .transform((env) => ({
    ...env,
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.APP_URL.startsWith("https://"),
  }));

export type CadenceEnv = z.infer<typeof EnvSchema>;

export function parseEnv(raw: Record<string, string | undefined>): CadenceEnv {
  return EnvSchema.parse(raw);
}
