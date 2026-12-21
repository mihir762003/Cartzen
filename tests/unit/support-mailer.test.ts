import { afterEach, describe, expect, it } from "vitest";

import {
  buildSupportEmailContent,
  getSupportMailConfigSummary,
  supportTicketInputSchema,
} from "../../app/modules/support/mailer.server";
import {
  buildSupportMailtoUrl,
} from "../../app/modules/support/support.shared";

const ENV_KEYS = [
  "SUPPORT_TO_EMAIL",
  "SUPPORT_EMAIL",
  "SUPPORT_FROM_EMAIL",
  "SMTP_FROM",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_SECURE",
  "SMTP_USER",
  "SMTP_PASS",
  "RESEND_API_KEY",
] as const;

const savedEnv: Record<string, string | undefined> = {};
for (const key of ENV_KEYS) {
  savedEnv[key] = process.env[key];
}

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = savedEnv[key];
    }
  }
});

describe("Support ticket validation & mail helpers", () => {
  it("validates valid bug report inputs and rejects malformed fields", () => {
    const ok = supportTicketInputSchema.safeParse({
      category: "BUG",
      priority: "HIGH",
      replyToEmail: "merchant@example.com",
      subject: "Free gift item stays after cart cleared",
      pageUrl: "https://store.myshopify.com/cart",
      message: "When I remove the main product, the free gift stays behind.",
      includeDiagnostics: true,
    });
    expect(ok.success).toBe(true);

    const badEmail = supportTicketInputSchema.safeParse({
      category: "BUG",
      priority: "NORMAL",
      replyToEmail: "not-an-email",
      subject: "Valid subject",
      message: "Detailed issue description text here",
    });
    expect(badEmail.success).toBe(false);

    const shortMsg = supportTicketInputSchema.safeParse({
      category: "ISSUE",
      priority: "LOW",
      replyToEmail: "merchant@example.com",
      subject: "Help",
      message: "Too short",
    });
    expect(shortMsg.success).toBe(false);
  });

  it("summarizes mail configuration without exposing secrets", () => {
    for (const k of ENV_KEYS) delete process.env[k];
    const emptyCfg = getSupportMailConfigSummary();
    expect(emptyCfg.emailConfigured).toBe(false);
    expect(emptyCfg.provider).toBe("none");
    expect(emptyCfg.missingEnvKeys).toContain("SUPPORT_TO_EMAIL");

    process.env.SUPPORT_TO_EMAIL = "help@cartzen.app";
    process.env.SMTP_HOST = "smtp.gmail.com";
    process.env.SMTP_USER = "sender@gmail.com";
    process.env.SMTP_PASS = "super-secret-app-pass";
    const smtpCfg = getSupportMailConfigSummary();
    expect(smtpCfg.emailConfigured).toBe(true);
    expect(smtpCfg.provider).toBe("smtp");
    expect(smtpCfg.supportInbox).toBe("help@cartzen.app");
    expect(JSON.stringify(smtpCfg)).not.toContain("super-secret-app-pass");

    process.env.RESEND_API_KEY = "re_secret_token_123";
    const resendCfg = getSupportMailConfigSummary();
    expect(resendCfg.emailConfigured).toBe(true);
    expect(resendCfg.provider).toBe("resend");
    expect(JSON.stringify(resendCfg)).not.toContain("re_secret_token_123");
  });

  it("escapes HTML, sanitizes header line breaks, and builds mailto fallback", () => {
    const input = supportTicketInputSchema.parse({
      category: "BUG",
      priority: "URGENT",
      replyToEmail: "owner@example.com",
      subject: "Drawer bug\r\nBcc: attacker@evil.com",
      pageUrl: "https://shop.myshopify.com/products/shirt",
      message: "Observed <script>alert(1)</script> inside custom note.",
      includeDiagnostics: true,
    });

    const email = buildSupportEmailContent({
      ticketNumber: "CZ-261221-AB12",
      input,
      diagnostics: {
        shopDomain: "shop.myshopify.com",
        planTier: "GROWTH",
        activeCartCount: 1,
        totalCartCount: 2,
        themeEmbedActive: true,
        liveThemeName: "Dawn",
        submittedAtIso: "2026-12-21T06:00:00.000Z",
      },
    });

    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(email.htmlBody).not.toContain("<script>");
    expect(email.htmlBody).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(email.textBody).toContain("shop.myshopify.com");

    const mailto = buildSupportMailtoUrl({
      toEmail: "support@cartzen.app",
      ticketNumber: "CZ-261221-AB12",
      input,
      diagnostics: null,
    });
    expect(mailto.startsWith("mailto:support%40cartzen.app?subject=")).toBe(true);
    expect(mailto).toContain("CZ-261221-AB12");
  });
});
