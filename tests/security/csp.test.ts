import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "@/lib/security/csp";
import { proxy } from "@/proxy";

const scriptSrc = (csp: string) => csp.split("; ").find((d) => d.startsWith("script-src"))!;

describe("content security policy (SEC-08)", () => {
  it("never allows arbitrary inline script", () => {
    expect(scriptSrc(contentSecurityPolicy())).not.toContain("'unsafe-inline'");
    expect(scriptSrc(contentSecurityPolicy("abc"))).not.toContain("'unsafe-inline'");
    expect(scriptSrc(contentSecurityPolicy("abc"))).toContain("'nonce-abc'");
  });

  it("gives every page request its own nonce", async () => {
    const page = () => proxy(new NextRequest("http://localhost/today"));
    const first = (await page()).headers.get("content-security-policy")!;
    const second = (await page()).headers.get("content-security-policy")!;
    expect(scriptSrc(first)).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
    expect(first).not.toBe(second);
  });
});
