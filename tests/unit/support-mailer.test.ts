import { EventEmitter } from "node:events";
import net from "node:net";
import tls from "node:tls";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildSupportEmailContent,
  dispatchSupportEmail,
  getSupportMailConfigSummary,
  supportTicketInputSchema,
} from "../../app/modules/support/mailer.server";
import { buildSupportMailtoUrl } from "../../app/modules/support/support.shared";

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
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = savedEnv[key];
    }
  }
});

function fakeSmtpSocket(replies: string[]) {
  const socket = new EventEmitter();
  const write = vi.fn(() =>
    queueMicrotask(() => {
      const reply = replies.shift();
      if (reply) socket.emit("data", Buffer.from(`${reply}\r\n`));
    }),
  );
  return Object.assign(socket, {
    write,
    setTimeout: vi.fn(),
    destroy: vi.fn(),
  });
}

function smtpInput() {
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.SMTP_HOST = "smtp.example.test";
  process.env.SMTP_USER = "sender@example.test";
  process.env.SMTP_PASS = "fixture-password";
  process.env.SUPPORT_TO_EMAIL = "support@example.test";
  return {
    ticketNumber: "CZ-TEST-1234",
    input: supportTicketInputSchema.parse({
      category: "ISSUE",
      priority: "NORMAL",
      replyToEmail: "merchant@example.test",
      subject: "Cart help",
      message: "The cart drawer needs a closer look.",
    }),
    diagnostics: null,
  };
}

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
    expect(getSupportMailConfigSummary().provider).toBe("smtp");
    delete process.env.SMTP_PASS;
    expect(getSupportMailConfigSummary()).toMatchObject({
      emailConfigured: false,
      provider: "none",
      missingEnvKeys: ["SMTP_PASS"],
    });
  });

  it("sends the support ticket through SMTP using the configured recipient and Reply-To", async () => {
    const input = smtpInput();
    process.env.SMTP_SECURE = "true";
    const socket = fakeSmtpSocket([
      "250 ready",
      "334 user",
      "334 pass",
      "235 ok",
      "250 from",
      "250 to",
      "354 data",
      "250 accepted",
      "221 bye",
    ]);
    vi.spyOn(tls, "connect").mockImplementation(() => {
      queueMicrotask(() => socket.emit("data", Buffer.from("220 ready\r\n")));
      return socket as unknown as tls.TLSSocket;
    });

    await expect(dispatchSupportEmail(input)).resolves.toMatchObject({
      sent: true,
      provider: "SMTP",
    });
    expect(tls.connect).toHaveBeenCalledWith({
      host: "smtp.example.test",
      port: 465,
      servername: "smtp.example.test",
    });
    expect(socket.write).toHaveBeenCalledWith(
      "RCPT TO:<support@example.test>\r\n",
    );
    expect(socket.write).toHaveBeenCalledWith(
      expect.stringContaining("Reply-To: merchant@example.test\r\n"),
    );
  });

  it("refuses to authenticate over a connection that does not offer STARTTLS", async () => {
    const input = smtpInput();
    const socket = fakeSmtpSocket(["250 ready"]);
    vi.spyOn(net, "connect").mockImplementation(() => {
      queueMicrotask(() => socket.emit("data", Buffer.from("220 ready\r\n")));
      return socket as unknown as net.Socket;
    });

    await expect(dispatchSupportEmail(input)).resolves.toMatchObject({
      sent: false,
      provider: "SMTP",
      error: expect.stringContaining("STARTTLS"),
    });
    expect(socket.write.mock.calls.flat()).toEqual([
      "EHLO smtp.example.test\r\n",
    ]);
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
    expect(mailto.startsWith("mailto:support%40cartzen.app?subject=")).toBe(
      true,
    );
    expect(mailto).toContain("CZ-261221-AB12");
  });
});
