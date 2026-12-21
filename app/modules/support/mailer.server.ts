import net from "node:net";
import tls from "node:tls";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import {
  escapeHtmlText,
  formatPlainSupportReport,
  getCategoryLabel,
  getPriorityLabel,
  sanitizeHeaderValue,
  type SupportDiagnosticsPayload,
  type SupportTicketInput,
} from "./support.shared";

export const supportTicketInputSchema = z.object({
  category: z.enum(["BUG", "ISSUE", "SETUP", "BILLING", "FEATURE"]),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
  replyToEmail: z
    .string()
    .trim()
    .email("Please enter a valid reply-to email address.")
    .max(180),
  subject: z
    .string()
    .trim()
    .min(4, "Subject must be at least 4 characters.")
    .max(140, "Subject must be 140 characters or fewer."),
  pageUrl: z
    .string()
    .trim()
    .max(300, "Page URL must be 300 characters or fewer.")
    .optional()
    .default(""),
  message: z
    .string()
    .trim()
    .min(10, "Please describe the issue or bug in at least 10 characters.")
    .max(5000, "Message must be 5,000 characters or fewer."),
  includeDiagnostics: z.boolean().optional().default(true),
});

export interface SupportMailConfigSummary {
  emailConfigured: boolean;
  provider: "resend" | "smtp" | "none";
  supportInbox: string | null;
  fromAddress: string | null;
  missingEnvKeys: string[];
}

export interface SendSupportMailResult {
  sent: boolean;
  provider: "RESEND" | "SMTP" | "MAILTO_FALLBACK";
  messageId?: string;
  error?: string;
}

function readEnvTrimmed(key: string): string {
  return String(process.env[key] ?? "").trim();
}

function extractAngleEmail(address: string): string {
  const clean = sanitizeHeaderValue(address);
  const match = clean.match(/<([^>]+)>/);
  return (match?.[1] ?? clean).trim();
}

function wrapBase64(text: string): string {
  const b64 = Buffer.from(text, "utf8").toString("base64");
  return b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

function encodeMimeHeader(value: string): string {
  const clean = sanitizeHeaderValue(value);
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

/**
 * Returns non-secret configuration metadata safe to expose in the Support page UI.
 */
export function getSupportMailConfigSummary(): SupportMailConfigSummary {
  const resendKey = readEnvTrimmed("RESEND_API_KEY");
  const smtpHost = readEnvTrimmed("SMTP_HOST");
  const smtpUser = readEnvTrimmed("SMTP_USER");
  const smtpPass = readEnvTrimmed("SMTP_PASS");
  const supportTo =
    readEnvTrimmed("SUPPORT_TO_EMAIL") || readEnvTrimmed("SUPPORT_EMAIL") || smtpUser;
  const fromAddress =
    readEnvTrimmed("SUPPORT_FROM_EMAIL") ||
    readEnvTrimmed("SMTP_FROM") ||
    smtpUser ||
    "Cartzen Support <support@cartzen.app>";

  if (resendKey && supportTo) {
    return {
      emailConfigured: true,
      provider: "resend",
      supportInbox: supportTo,
      fromAddress,
      missingEnvKeys: [],
    };
  }

  if (smtpHost && smtpUser && smtpPass && supportTo) {
    return {
      emailConfigured: true,
      provider: "smtp",
      supportInbox: supportTo,
      fromAddress,
      missingEnvKeys: [],
    };
  }

  const missing: string[] = [];
  if (!supportTo) missing.push("SUPPORT_TO_EMAIL");
  if (!resendKey) {
    if (!smtpHost) missing.push("SMTP_HOST");
    if (!smtpUser) missing.push("SMTP_USER");
    if (!smtpPass) missing.push("SMTP_PASS");
  }

  return {
    emailConfigured: false,
    provider: "none",
    supportInbox: supportTo || null,
    fromAddress: fromAddress || null,
    missingEnvKeys: missing,
  };
}

export function buildSupportEmailContent(params: {
  ticketNumber: string;
  input: SupportTicketInput;
  diagnostics: SupportDiagnosticsPayload | null;
}) {
  const { ticketNumber, input, diagnostics } = params;
  const subject = sanitizeHeaderValue(
    `[${ticketNumber}] [${getCategoryLabel(input.category)}] ${input.subject}`,
  );
  const textBody = formatPlainSupportReport({ ticketNumber, input, diagnostics });

  const diagRows = diagnostics
    ? `
      <tr><td style="padding:6px 10px;border:1px solid #e5e5e5;font-weight:600;">Store Domain</td><td style="padding:6px 10px;border:1px solid #e5e5e5;">${escapeHtmlText(diagnostics.shopDomain)}</td></tr>
      <tr><td style="padding:6px 10px;border:1px solid #e5e5e5;font-weight:600;">Plan Tier</td><td style="padding:6px 10px;border:1px solid #e5e5e5;">${escapeHtmlText(diagnostics.planTier)}</td></tr>
      <tr><td style="padding:6px 10px;border:1px solid #e5e5e5;font-weight:600;">Cart Templates</td><td style="padding:6px 10px;border:1px solid #e5e5e5;">${diagnostics.activeCartCount} active / ${diagnostics.totalCartCount} total</td></tr>
      <tr><td style="padding:6px 10px;border:1px solid #e5e5e5;font-weight:600;">Theme Embed</td><td style="padding:6px 10px;border:1px solid #e5e5e5;">${diagnostics.themeEmbedActive === null ? "Unknown" : diagnostics.themeEmbedActive ? `Enabled (${escapeHtmlText(diagnostics.liveThemeName ?? "Live theme")})` : `Disabled (${escapeHtmlText(diagnostics.liveThemeName ?? "Live theme")})`}</td></tr>
      <tr><td style="padding:6px 10px;border:1px solid #e5e5e5;font-weight:600;">Timestamp</td><td style="padding:6px 10px;border:1px solid #e5e5e5;">${escapeHtmlText(diagnostics.submittedAtIso)}</td></tr>
    `
    : "";

  const htmlBody = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:640px;margin:0 auto;color:#0a0a0a;background:#ffffff;border:1px solid #e5e5e5;border-radius:10px;overflow:hidden;">
      <div style="background:#008060;color:#ffffff;padding:16px 20px;">
        <div style="font-size:12px;opacity:0.9;letter-spacing:0.4px;text-transform:uppercase;">Cartzen App Support</div>
        <h2 style="margin:4px 0 0;font-size:18px;font-weight:600;">${escapeHtmlText(ticketNumber)} — ${escapeHtmlText(input.subject)}</h2>
      </div>
      <div style="padding:20px;">
        <p style="margin:0 0 12px;font-size:13px;color:#525252;">
          <strong>Category:</strong> ${escapeHtmlText(getCategoryLabel(input.category))} &nbsp;|&nbsp;
          <strong>Priority:</strong> ${escapeHtmlText(getPriorityLabel(input.priority))} &nbsp;|&nbsp;
          <strong>Reply-To:</strong> <a href="mailto:${escapeHtmlText(input.replyToEmail)}">${escapeHtmlText(input.replyToEmail)}</a>
        </p>
        ${input.pageUrl ? `<p style="margin:0 0 14px;font-size:13px;color:#525252;"><strong>Page / URL:</strong> ${escapeHtmlText(input.pageUrl)}</p>` : ""}
        <div style="background:#f7f7f7;border:1px solid #e5e5e5;border-radius:8px;padding:14px 16px;font-size:14px;line-height:1.55;white-space:pre-wrap;">${escapeHtmlText(input.message)}</div>
        ${diagRows ? `<h3 style="margin:20px 0 8px;font-size:14px;">Store Diagnostics</h3><table style="width:100%;border-collapse:collapse;font-size:13px;">${diagRows}</table>` : ""}
      </div>
    </div>
  `.trim();

  return { subject, textBody, htmlBody };
}

export async function sendViaSmtp(params: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
  replyTo: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}): Promise<{ messageId: string }> {
  const timeoutMs = 15_000;
  let activeSocket: net.Socket | tls.TLSSocket = params.secure
    ? tls.connect({ host: params.host, port: params.port, servername: params.host })
    : net.connect({ host: params.host, port: params.port });

  let buffer = "";
  let lineResolver: ((line: { code: number; text: string }) => void) | null = null;
  let lineRejecter: ((err: Error) => void) | null = null;

  const failAll = (err: Error) => {
    if (lineRejecter) {
      const rej = lineRejecter;
      lineResolver = null;
      lineRejecter = null;
      rej(err);
    }
  };

  const attachSocketListeners = (sock: net.Socket | tls.TLSSocket) => {
    sock.setTimeout(timeoutMs, () => {
      sock.destroy(new Error(`SMTP connection timed out after ${timeoutMs}ms`));
    });
    sock.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      for (let idx = buffer.indexOf("\r\n"); idx !== -1; idx = buffer.indexOf("\r\n")) {
        const lines = buffer.slice(0, idx);
        const remaining = buffer.slice(idx + 2);
        const match = lines.match(/^(\d{3})([ -])(.*)$/);
        buffer = remaining;
        if (!match) continue;
        const code = Number(match[1]);
        const separator = match[2];
        if (separator === "-") {
          // Multi-line SMTP response; continue accumulating lines
          pendingLines.push(lines);
          continue;
        }
        pendingLines.push(lines);
        const fullText = pendingLines.join("\n");
        pendingLines = [];
        if (lineResolver) {
          const res = lineResolver;
          lineResolver = null;
          lineRejecter = null;
          res({ code, text: fullText });
        }
      }
    });
    sock.on("error", (err) => failAll(err instanceof Error ? err : new Error(String(err))));
    sock.on("close", () => failAll(new Error("SMTP socket closed unexpectedly")));
  };

  let pendingLines: string[] = [];

  const readResponse = (expectedCodes: number[]): Promise<{ code: number; text: string }> =>
    new Promise((resolve, reject) => {
      lineResolver = (resp) => {
        if (!expectedCodes.includes(resp.code)) {
          reject(new Error(`SMTP error (${resp.code}): ${resp.text}`));
          return;
        }
        resolve(resp);
      };
      lineRejecter = reject;
    });

  const sendCommand = async (cmd: string, expectedCodes: number[]) => {
    const wait = readResponse(expectedCodes);
    activeSocket.write(`${cmd}\r\n`);
    return wait;
  };

  attachSocketListeners(activeSocket);

  const messageId = `<${randomUUID()}@${extractAngleEmail(params.from).split("@")[1] || "cartzen.app"}>`;

  try {
    await readResponse([220]);
    const ehlo = await sendCommand(`EHLO ${params.host}`, [250]);

    if (!params.secure && /STARTTLS/i.test(ehlo.text)) {
      await sendCommand("STARTTLS", [220]);
      activeSocket.removeAllListeners("data");
      activeSocket.removeAllListeners("error");
      activeSocket.removeAllListeners("close");
      activeSocket = tls.connect({
        socket: activeSocket,
        servername: params.host,
      });
      buffer = "";
      pendingLines = [];
      attachSocketListeners(activeSocket);
      await new Promise<void>((resolve, reject) => {
        (activeSocket as tls.TLSSocket).once("secureConnect", resolve);
        activeSocket.once("error", reject);
      });
      await sendCommand(`EHLO ${params.host}`, [250]);
    }

    await sendCommand("AUTH LOGIN", [334]);
    await sendCommand(Buffer.from(params.user, "utf8").toString("base64"), [334]);
    await sendCommand(Buffer.from(params.pass, "utf8").toString("base64"), [235]);

    const fromAddr = extractAngleEmail(params.from);
    const toAddr = extractAngleEmail(params.to);
    await sendCommand(`MAIL FROM:<${fromAddr}>`, [250]);
    await sendCommand(`RCPT TO:<${toAddr}>`, [250, 251]);
    await sendCommand("DATA", [354]);

    const boundary = `----=_Cartzen_${randomUUID().replace(/-/g, "")}`;
    const mimeLines = [
      `Message-ID: ${messageId}`,
      `Date: ${new Date().toUTCString()}`,
      `From: ${sanitizeHeaderValue(params.from)}`,
      `To: ${sanitizeHeaderValue(params.to)}`,
      `Reply-To: ${sanitizeHeaderValue(params.replyTo)}`,
      `Subject: ${encodeMimeHeader(params.subject)}`,
      "MIME-Version: 1.0",
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      'Content-Type: text/plain; charset="utf-8"',
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(params.textBody),
      "",
      `--${boundary}`,
      'Content-Type: text/html; charset="utf-8"',
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(params.htmlBody),
      "",
      `--${boundary}--`,
    ];

    const dotStuffed = mimeLines
      .map((line) => (line.startsWith(".") ? `.${line}` : line))
      .join("\r\n");
    const dataWait = readResponse([250]);
    activeSocket.write(`${dotStuffed}\r\n.\r\n`);
    await dataWait;

    try {
      await sendCommand("QUIT", [221]);
    } catch {
      // Ignore socket close right after QUIT
    }

    return { messageId };
  } finally {
    activeSocket.destroy();
  }
}

export async function dispatchSupportEmail(params: {
  ticketNumber: string;
  input: SupportTicketInput;
  diagnostics: SupportDiagnosticsPayload | null;
}): Promise<SendSupportMailResult> {
  const cfg = getSupportMailConfigSummary();
  if (!cfg.emailConfigured || !cfg.supportInbox || !cfg.fromAddress) {
    return {
      sent: false,
      provider: "MAILTO_FALLBACK",
      error: `Support email transport is not configured (${cfg.missingEnvKeys.join(", ")}).`,
    };
  }

  const { subject, textBody, htmlBody } = buildSupportEmailContent(params);

  if (cfg.provider === "resend") {
    const resendKey = readEnvTrimmed("RESEND_API_KEY");
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: cfg.fromAddress,
          to: [cfg.supportInbox],
          reply_to: sanitizeHeaderValue(params.input.replyToEmail),
          subject,
          text: textBody,
          html: htmlBody,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
      };
      if (!response.ok) {
        return {
          sent: false,
          provider: "RESEND",
          error: json.message || `Resend returned HTTP ${response.status}`,
        };
      }
      return { sent: true, provider: "RESEND", messageId: json.id };
    } catch (error) {
      return {
        sent: false,
        provider: "RESEND",
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  const host = readEnvTrimmed("SMTP_HOST");
  const portRaw = Number(readEnvTrimmed("SMTP_PORT"));
  const secureEnv = readEnvTrimmed("SMTP_SECURE").toLowerCase();
  const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : secureEnv === "true" ? 465 : 587;
  const secure = secureEnv ? secureEnv === "true" : port === 465;

  try {
    const res = await sendViaSmtp({
      host,
      port,
      secure,
      user: readEnvTrimmed("SMTP_USER"),
      pass: readEnvTrimmed("SMTP_PASS"),
      from: cfg.fromAddress,
      to: cfg.supportInbox,
      replyTo: params.input.replyToEmail,
      subject,
      textBody,
      htmlBody,
    });
    return { sent: true, provider: "SMTP", messageId: res.messageId };
  } catch (error) {
    return {
      sent: false,
      provider: "SMTP",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
