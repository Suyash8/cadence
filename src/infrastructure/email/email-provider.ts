// src/infrastructure/email/email-provider.ts
// Switchable transactional email provider (Resend free-tier HTTPS API or console dev fallback).

export interface TransactionalEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailSendResult {
  ok: boolean;
  provider: string;
  messageId?: string;
  error?: string;
}

export interface EmailProvider {
  readonly name: string;
  send(mail: TransactionalEmail): Promise<EmailSendResult>;
}

export class ResendEmailProvider implements EmailProvider {
  readonly name = "resend";
  private readonly apiKey: string;
  private readonly from: string;
  private readonly fetchFn: typeof fetch;

  constructor(opts: { apiKey: string; from: string; fetchFn?: typeof fetch }) {
    this.apiKey = opts.apiKey;
    this.from = opts.from;
    this.fetchFn = opts.fetchFn ?? fetch;
  }

  async send(mail: TransactionalEmail): Promise<EmailSendResult> {
    try {
      const res = await this.fetchFn("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: this.from,
          to: [mail.to],
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!res.ok) {
        return {
          ok: false,
          provider: this.name,
          error: `The email provider returned an error (${res.status}).`,
        };
      }
      const data = (await res.json()) as { id?: string };
      return {
        ok: true,
        provider: this.name,
        ...(data.id ? { messageId: data.id } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        provider: this.name,
        error: err instanceof Error ? err.message : "The email did not send.",
      };
    }
  }
}

export class ConsoleEmailProvider implements EmailProvider {
  readonly name = "console";
  async send(mail: TransactionalEmail): Promise<EmailSendResult> {
    if (process.env.NODE_ENV !== "test") {
      console.info(
        JSON.stringify({
          level: "info",
          event: "email_console_delivery",
          to: mail.to,
          subject: mail.subject,
        }),
      );
    }
    return { ok: true, provider: this.name, messageId: `console_${Date.now()}` };
  }
}

export function createEmailProvider(
  env: Record<string, string | undefined> = process.env,
  fetchFn?: typeof fetch,
): EmailProvider | null {
  const provider = (env.EMAIL_PROVIDER ?? "").trim().toLowerCase();
  const resendKey = (env.RESEND_API_KEY ?? "").trim();
  const from = (env.EMAIL_FROM ?? "Cadence <noreply@cadencelabs.in>").trim();

  if (resendKey && (provider === "" || provider === "resend")) {
    return new ResendEmailProvider({
      apiKey: resendKey,
      from,
      ...(fetchFn ? { fetchFn } : {}),
    });
  }
  if (provider === "console" || env.NODE_ENV === "test") {
    return new ConsoleEmailProvider();
  }
  return null;
}
