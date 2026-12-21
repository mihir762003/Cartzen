import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, Link, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ThemeEmbedBanner, useThemeEmbedStatus } from "../components/icart/ThemeEmbedStatus";
import { fetchLiveThemeEmbedStatus } from "../modules/icart/theme-embed.server";
import { requireShop } from "../modules/shops/require-shop.server";
import {
  dispatchSupportEmail,
  getSupportMailConfigSummary,
  supportTicketInputSchema,
} from "../modules/support/mailer.server";
import {
  buildSupportMailtoUrl,
  formatPlainSupportReport,
  generateTicketNumber,
  getCategoryLabel,
  getPriorityLabel,
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  type SupportDiagnosticsPayload,
} from "../modules/support/support.shared";

async function fetchStoreContactMeta(
  admin: Awaited<ReturnType<typeof requireShop>>["admin"],
): Promise<{ shopName: string | null; contactEmail: string }> {
  try {
    const res = await admin.graphql(`#graphql
      query CartzenSupportShopContext {
        shop {
          name
          email
          contactEmail
        }
      }`);
    const body = (await res.json()) as {
      data?: {
        shop?: {
          name?: string | null;
          email?: string | null;
          contactEmail?: string | null;
        };
      };
    };
    const s = body.data?.shop;
    return {
      shopName: s?.name ?? null,
      contactEmail: String(s?.contactEmail || s?.email || "").trim(),
    };
  } catch {
    return { shopName: null, contactEmail: "" };
  }
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const apiKey = process.env.SHOPIFY_API_KEY || "";

  const [storeMeta, templates, subscription, embedStatus, mailConfig] = await Promise.all([
    fetchStoreContactMeta(admin),
    scope.cartTemplates.list(),
    scope.subscription.get(),
    fetchLiveThemeEmbedStatus(admin, shop.domain, apiKey),
    Promise.resolve(getSupportMailConfigSummary()),
  ]);

  let tickets: Array<{
    id: string;
    ticketNumber: string;
    category: string;
    priority: string;
    subject: string;
    status: string;
    deliveryMethod: string;
    createdAt: string;
  }> = [];

  try {
    const rows = await scope.supportTickets.list(15);
    tickets = rows.map((t) => ({
      id: t.id,
      ticketNumber: t.ticketNumber,
      category: t.category,
      priority: t.priority,
      subject: t.subject,
      status: t.status,
      deliveryMethod: t.deliveryMethod,
      createdAt: t.createdAt.toISOString(),
    }));
  } catch {
    tickets = [];
  }

  const firstActiveCart = templates.find((t) => t.status === "ACTIVE") ?? templates[0];

  return {
    domain: shop.domain,
    shopName: storeMeta.shopName,
    defaultEmail: storeMeta.contactEmail,
    planTier: subscription.planTier,
    totalCartCount: templates.length,
    activeCartCount: templates.filter((t) => t.status === "ACTIVE").length,
    primaryCartId: firstActiveCart?.id ?? null,
    embedStatus,
    mailConfig,
    tickets,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "send-support-mail");

  if (intent !== "send-support-mail") {
    return { error: "Unsupported support action." };
  }

  const parsed = supportTicketInputSchema.safeParse({
    category: formData.get("category"),
    priority: formData.get("priority"),
    replyToEmail: formData.get("replyToEmail"),
    subject: formData.get("subject"),
    pageUrl: formData.get("pageUrl") ?? "",
    message: formData.get("message"),
    includeDiagnostics: formData.get("includeDiagnostics") === "on",
  });

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      error: firstIssue?.message ?? "Please complete all required support fields.",
    };
  }

  const input = parsed.data;
  const apiKey = process.env.SHOPIFY_API_KEY || "";

  let diagnostics: SupportDiagnosticsPayload | null = null;
  if (input.includeDiagnostics) {
    const [storeMeta, templates, subscription, embed] = await Promise.all([
      fetchStoreContactMeta(admin),
      scope.cartTemplates.list(),
      scope.subscription.get(),
      fetchLiveThemeEmbedStatus(admin, shop.domain, apiKey),
    ]);
    diagnostics = {
      shopDomain: shop.domain,
      shopName: storeMeta.shopName,
      planTier: subscription.planTier,
      activeCartCount: templates.filter((t) => t.status === "ACTIVE").length,
      totalCartCount: templates.length,
      themeEmbedActive: embed.checkedAt ? embed.enabled : null,
      liveThemeName: embed.themeName,
      submittedAtIso: new Date().toISOString(),
    };
  }

  const ticketNumber = generateTicketNumber();
  const mailConfig = getSupportMailConfigSummary();
  const mailResult = await dispatchSupportEmail({
    ticketNumber,
    input,
    diagnostics,
  });

  const dbStatus = mailResult.sent
    ? "SENT"
    : mailResult.provider === "MAILTO_FALLBACK"
      ? "LOGGED"
      : "FAILED";

  let savedToDb = false;
  try {
    await scope.supportTickets.create({
      ticketNumber,
      category: input.category,
      priority: input.priority,
      subject: input.subject,
      message: input.message,
      replyToEmail: input.replyToEmail,
      pageUrl: input.pageUrl || null,
      status: dbStatus,
      deliveryMethod: mailResult.provider,
      deliveryError: mailResult.error ?? null,
      diagnosticsJson: diagnostics,
    });
    savedToDb = true;
  } catch {
    savedToDb = false;
  }

  const plainReport = formatPlainSupportReport({ ticketNumber, input, diagnostics });
  const inboxForMailto = mailConfig.supportInbox || "support@cartzen.app";
  const mailtoUrl = buildSupportMailtoUrl({
    toEmail: inboxForMailto,
    ticketNumber,
    input,
    diagnostics,
  });

  if (mailResult.sent) {
    return {
      ok: true,
      ticketNumber,
      sent: true,
      provider: mailResult.provider,
      savedToDb,
      mailtoUrl,
      plainReport,
      message: `Support request sent (${ticketNumber}) to ${mailConfig.supportInbox}. Replies will go to ${input.replyToEmail}.`,
    };
  }

  return {
    ok: false,
    ticketNumber,
    sent: false,
    provider: mailResult.provider,
    savedToDb,
    mailtoUrl,
    plainReport,
    warning:
      mailResult.provider === "MAILTO_FALLBACK"
        ? `Ticket ${ticketNumber} ${savedToDb ? "was saved" : "was prepared"}. Configure SMTP or Resend in .env for silent background delivery, or send immediately via your email client below.`
        : `Ticket ${ticketNumber} ${savedToDb ? "was saved" : "was prepared"}, but email delivery failed: ${mailResult.error}. You can use your email client or copy the report below.`,
  };
};

export default function SupportPage() {
  const {
    domain,
    planTier,
    totalCartCount,
    activeCartCount,
    primaryCartId,
    mailConfig,
    tickets,
    defaultEmail,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const embedStatus = useThemeEmbedStatus();
  const isSubmitting = navigation.state === "submitting";
  const [copiedReport, setCopiedReport] = useState(false);

  const handleCopyReport = async () => {
    if (!actionData || !("plainReport" in actionData) || !actionData.plainReport) return;
    try {
      await navigator.clipboard.writeText(actionData.plainReport);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2500);
    } catch {
      setCopiedReport(false);
    }
  };

  const inboxLabel = mailConfig.supportInbox || "support@cartzen.app";
  const channelLabel = mailConfig.emailConfigured
    ? `Direct Email (${mailConfig.provider === "resend" ? "Resend" : "SMTP"})`
    : "Direct Email + Fallback";

  return (
    <div className="upcart-admin-shell">
      <main className="upcart-admin-main upcart-support-main">
        <header className="upcart-support-header">
          <div className="upcart-support-title-row">
            <h1 className="upcart-admin-h1">App Support</h1>
            <span className="upcart-support-pill">Email Support</span>
          </div>
          <p className="upcart-admin-sub">
            Report bugs, storefront cart issues, or setup questions directly from Cartzen Admin with store diagnostics attached.
          </p>
        </header>

        <ThemeEmbedBanner />

        {actionData && "error" in actionData && actionData.error ? (
          <s-banner tone="critical" heading={actionData.error} />
        ) : null}

        {actionData && "message" in actionData && actionData.message ? (
          <s-banner tone="success" heading={actionData.message} />
        ) : null}

        {actionData && "warning" in actionData && actionData.warning ? (
          <div className="upcart-support-fallback-card" role="status">
            <p className="upcart-support-fallback-text">{actionData.warning}</p>
            <div className="upcart-support-fallback-actions">
              {actionData.mailtoUrl ? (
                <a
                  href={actionData.mailtoUrl}
                  className="upcart-support-submit-btn"
                  style={{ textDecoration: "none", display: "inline-flex", alignItems: "center" }}
                >
                  Open in Email App
                </a>
              ) : null}
              <button
                type="button"
                className="upcart-support-mini-btn"
                onClick={handleCopyReport}
              >
                {copiedReport ? "Copied Report" : "Copy Bug Report"}
              </button>
            </div>
          </div>
        ) : null}

        <div className="upcart-support-layout">
          <section className="upcart-support-card">
            <div className="upcart-support-card-head">
              <h2 className="upcart-support-card-title">Report a Bug or Contact Support</h2>
              <p className="upcart-support-card-sub">
                Tell us what happened and where you noticed the issue. Your message and store context help us resolve bugs quickly.
              </p>
            </div>

            <Form method="post" className="upcart-support-form">
              <input type="hidden" name="intent" value="send-support-mail" />

              <div className="upcart-support-form-grid">
                <label className="upcart-support-field">
                  <span>Issue category</span>
                  <select name="category" defaultValue="BUG" className="upcart-support-input">
                    {SUPPORT_CATEGORIES.map((cat) => (
                      <option key={cat.value} value={cat.value}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="upcart-support-field">
                  <span>Priority</span>
                  <select name="priority" defaultValue="NORMAL" className="upcart-support-input">
                    {SUPPORT_PRIORITIES.map((prio) => (
                      <option key={prio.value} value={prio.value}>
                        {prio.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="upcart-support-form-grid">
                <label className="upcart-support-field">
                  <span>Your reply-to email</span>
                  <input
                    type="email"
                    name="replyToEmail"
                    required
                    defaultValue={defaultEmail}
                    placeholder="you@yourstore.com"
                    className="upcart-support-input"
                  />
                </label>

                <label className="upcart-support-field">
                  <span>Page / Storefront URL (optional)</span>
                  <input
                    type="text"
                    name="pageUrl"
                    defaultValue={`https://${domain}`}
                    placeholder={`https://${domain}`}
                    className="upcart-support-input"
                  />
                </label>
              </div>

              <label className="upcart-support-field">
                <span>Subject</span>
                <input
                  type="text"
                  name="subject"
                  required
                  minLength={4}
                  maxLength={140}
                  placeholder="Example: Free gift not unlocking at $100 threshold"
                  className="upcart-support-input"
                />
              </label>

              <label className="upcart-support-field">
                <span>Issue description &amp; steps to reproduce</span>
                <textarea
                  name="message"
                  required
                  minLength={10}
                  maxLength={5000}
                  rows={5}
                  placeholder={`1. Where did the issue happen (Admin or Storefront)?\n2. What steps trigger the bug?\n3. What did you expect vs what happened?`}
                  className="upcart-support-textarea"
                />
              </label>

              <label className="upcart-support-check">
                <input type="checkbox" name="includeDiagnostics" defaultChecked />
                <span>
                  Attach store diagnostics automatically (store domain, plan tier, active cart count, and theme embed status)
                </span>
              </label>

              <div className="upcart-support-submit-row">
                <button
                  type="submit"
                  className="upcart-support-submit-btn"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? "Sending Support Request..." : "Send Support Request"}
                </button>
                <span className="upcart-support-sla">
                  Typical response: within 24 hours (Mon–Fri)
                </span>
              </div>
            </Form>
          </section>

          <aside className="upcart-support-aside">
            <section className="upcart-support-card">
              <div className="upcart-support-row-head">
                <h2 className="upcart-support-card-title">Support Delivery</h2>
                <span className="upcart-support-pill">Active</span>
              </div>

              <div className="upcart-support-meta-rows">
                <div className="upcart-support-meta-row">
                  <span className="upcart-support-meta-k">Support channel</span>
                  <strong className="upcart-support-meta-v">{channelLabel}</strong>
                </div>
                <div className="upcart-support-meta-row">
                  <span className="upcart-support-meta-k">Support inbox</span>
                  <strong className="upcart-support-meta-mono">{inboxLabel}</strong>
                </div>
              </div>

              <div className="upcart-support-selfcheck">
                <div className="upcart-support-selfcheck-title">
                  Quick self-checks before sending
                </div>
                <p className="upcart-support-selfcheck-desc">
                  If your drawer is not appearing on your storefront, verify your Theme App Embed or test rewards in Testing Mode first.
                </p>
                <div className="upcart-support-selfcheck-actions">
                  <Link to="/app" className="upcart-support-mini-btn">
                    Run Setup Health
                  </Link>
                  <Link
                    to={primaryCartId ? `/app/carts/${primaryCartId}` : "/app/carts"}
                    className="upcart-support-mini-btn"
                  >
                    Open Testing Mode
                  </Link>
                </div>
              </div>
            </section>

            <section className="upcart-support-card">
              <div className="upcart-support-row-head">
                <h2 className="upcart-support-card-title">Attached Store Context</h2>
                <span className="upcart-support-muted-label">Auto-included</span>
              </div>

              <div className="upcart-support-kv-list">
                <div className="upcart-support-kv">
                  <span>Store</span>
                  <strong className="upcart-support-meta-mono">{domain}</strong>
                </div>
                <div className="upcart-support-kv">
                  <span>Plan</span>
                  <span className="upcart-support-pill upcart-support-pill--mono">{planTier}</span>
                </div>
                <div className="upcart-support-kv">
                  <span>Cart drawers</span>
                  <strong className="upcart-support-meta-mono">
                    {activeCartCount} active / {totalCartCount} total
                  </strong>
                </div>
                <div className="upcart-support-kv">
                  <span>Theme embed</span>
                  <span
                    className={`upcart-support-embed-pill ${
                      embedStatus.enabled ? "is-on" : "is-off"
                    }`}
                  >
                    {embedStatus.enabled ? "On" : "Off"}
                  </span>
                </div>
              </div>
            </section>

            {tickets.length > 0 ? (
              <section className="upcart-support-card">
                <h2 className="upcart-support-card-title">Recent Support Tickets</h2>
                <div className="upcart-support-ticket-list">
                  {tickets.map((ticket) => (
                    <div key={ticket.id} className="upcart-support-ticket-item">
                      <div className="upcart-support-ticket-top">
                        <span className="upcart-support-ticket-id">{ticket.ticketNumber}</span>
                        <span
                          className={`upcart-carts-pill ${
                            ticket.status === "SENT" || ticket.status === "RESOLVED"
                              ? "upcart-carts-pill--active"
                              : ticket.status === "FAILED"
                                ? "upcart-carts-pill--error"
                                : "upcart-carts-pill--draft"
                          }`}
                        >
                          {ticket.status}
                        </span>
                      </div>
                      <div className="upcart-support-ticket-subj">{ticket.subject}</div>
                      <div className="upcart-support-ticket-meta">
                        {getCategoryLabel(ticket.category)} · {getPriorityLabel(ticket.priority)} ·{" "}
                        {new Date(ticket.createdAt).toLocaleDateString("en-GB", {
                          timeZone: "UTC",
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </aside>
        </div>
      </main>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
