import { z } from "zod";

const BooleanString = z.enum(["true", "false"]).transform((v) => v === "true");

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  COOKIE_SECURE: BooleanString.default("false"),
  ALLOW_SIGNUP: z.enum(["true", "false", "invite"]).default("true"),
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
    .transform((s) => s.trim()),
  BRIDGE_ALLOWED_HOSTS: z
    .string()
    .default("leetcode.com,neetcode.io,postgresql.org,en.cppreference.com,docs.python.org,go.dev")
    .transform((raw) =>
      raw
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length > 0),
    ),
  SMTP_HOST: z.string().default(""),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().default(""),
  SMTP_PASS: z.string().default(""),
  SMTP_FROM: z.string().default(""),
});

export type CadenceEnv = z.infer<typeof EnvSchema>;

export function parseEnv(raw: Record<string, string | undefined>): CadenceEnv {
  return EnvSchema.parse(raw);
}
