export const SUPPORT_CATEGORIES = [
  { value: "BUG", label: "Bug report" },
  { value: "ISSUE", label: "Storefront / Cart issue" },
  { value: "SETUP", label: "Theme & setup help" },
  { value: "BILLING", label: "Billing & subscription" },
  { value: "FEATURE", label: "Feature request" },
] as const;

export const SUPPORT_PRIORITIES = [
  { value: "NORMAL", label: "Normal — Non-blocking issue" },
  { value: "LOW", label: "Low — General question" },
  { value: "HIGH", label: "High — Feature degraded" },
  { value: "URGENT", label: "Urgent — Blocking live store" },
] as const;

export type SupportCategoryValue = (typeof SUPPORT_CATEGORIES)[number]["value"];
export type SupportPriorityValue = (typeof SUPPORT_PRIORITIES)[number]["value"];

export interface SupportTicketInput {
  category: SupportCategoryValue;
  priority: SupportPriorityValue;
  replyToEmail: string;
  subject: string;
  pageUrl: string;
  message: string;
  includeDiagnostics: boolean;
}

export interface SupportDiagnosticsPayload {
  shopDomain: string;
  shopName?: string | null;
  planTier: string;
  activeCartCount: number;
  totalCartCount: number;
  themeEmbedActive: boolean | null;
  liveThemeName?: string | null;
  submittedAtIso: string;
}

export function getCategoryLabel(value: string): string {
  return SUPPORT_CATEGORIES.find((c) => c.value === value)?.label ?? value;
}

export function getPriorityLabel(value: string): string {
  return SUPPORT_PRIORITIES.find((p) => p.value === value)?.label ?? value;
}

export function sanitizeHeaderValue(value: string): string {
  return String(value ?? "").replace(/[\r\n]+/g, " ").trim();
}

export function escapeHtmlText(value: string): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[ch] ?? ch);
}

export function generateTicketNumber(now = new Date()): string {
  const datePart = now.toISOString().slice(2, 10).replace(/-/g, "");
  const randPart = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `CZ-${datePart}-${randPart}`;
}

export function formatPlainSupportReport(params: {
  ticketNumber: string;
  input: SupportTicketInput;
  diagnostics?: SupportDiagnosticsPayload | null;
}): string {
  const { ticketNumber, input, diagnostics } = params;
  const lines = [
    `Cartzen Support Ticket: ${ticketNumber}`,
    `Category: ${getCategoryLabel(input.category)}`,
    `Priority: ${getPriorityLabel(input.priority)}`,
    `Reply-To: ${input.replyToEmail}`,
    `Subject: ${input.subject}`,
  ];
  if (input.pageUrl) {
    lines.push(`Page / Storefront URL: ${input.pageUrl}`);
  }
  lines.push("", "Issue Details:", input.message);

  if (diagnostics) {
    lines.push(
      "",
      "Store Diagnostics:",
      `- Store Domain: ${diagnostics.shopDomain}`,
      `- Plan Tier: ${diagnostics.planTier}`,
      `- Cart Templates: ${diagnostics.activeCartCount} active / ${diagnostics.totalCartCount} total`,
      `- Live Theme App Embed: ${
        diagnostics.themeEmbedActive === null
          ? "Unknown"
          : diagnostics.themeEmbedActive
            ? `Enabled (${diagnostics.liveThemeName ?? "Live theme"})`
            : `Disabled (${diagnostics.liveThemeName ?? "Live theme"})`
      }`,
      `- Submitted At: ${diagnostics.submittedAtIso}`,
    );
  }
  return lines.join("\n");
}

export function buildSupportMailtoUrl(params: {
  toEmail: string;
  ticketNumber: string;
  input: SupportTicketInput;
  diagnostics?: SupportDiagnosticsPayload | null;
}): string {
  const subject = `[${params.ticketNumber}] [${params.input.category}] ${params.input.subject}`;
  const body = formatPlainSupportReport(params);
  const to = sanitizeHeaderValue(params.toEmail);
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
