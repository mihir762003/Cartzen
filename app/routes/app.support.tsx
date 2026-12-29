import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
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
    <s-page heading="Support" inlineSize="large">
      <ThemeEmbedBanner />

      {actionData && "error" in actionData && actionData.error ? (
        <s-banner tone="critical" heading={actionData.error} />
      ) : null}

      {actionData && "message" in actionData && actionData.message ? (
        <s-banner tone="success" heading={actionData.message} />
      ) : null}

      {actionData && "warning" in actionData && actionData.warning ? (
        <s-banner tone="warning" heading={actionData.warning}>
          <s-stack direction="inline" gap="small" alignItems="center">
            {actionData.mailtoUrl ? (
              <s-button href={actionData.mailtoUrl} variant="primary" icon="external">
                Open in Email App
              </s-button>
            ) : null}
            <s-button variant="secondary" onClick={handleCopyReport}>
              {copiedReport ? "Copied Report" : "Copy Bug Report"}
            </s-button>
          </s-stack>
        </s-banner>
      ) : null}

      <div className="cartzen-polaris-split">
        <s-section accessibilityLabel="Report a Bug or Contact Support">
          <s-stack gap="base">
            <s-stack gap="small-100">
              <s-heading>Report a bug or contact support</s-heading>
              <s-text color="subdued">
                Tell us what happened and where you noticed the issue. Store diagnostics can be attached automatically.
              </s-text>
            </s-stack>

            <Form method="post">
              <input type="hidden" name="intent" value="send-support-mail" />
              <s-stack gap="base">
                <div className="cartzen-polaris-grid-2">
                  <label className="cartzen-polaris-field">
                    <span>Issue category</span>
                    <select name="category" defaultValue="BUG" className="cartzen-polaris-select">
                      {SUPPORT_CATEGORIES.map((cat) => (
                        <option key={cat.value} value={cat.value}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="cartzen-polaris-field">
                    <span>Priority</span>
                    <select name="priority" defaultValue="NORMAL" className="cartzen-polaris-select">
                      {SUPPORT_PRIORITIES.map((prio) => (
                        <option key={prio.value} value={prio.value}>
                          {prio.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="cartzen-polaris-grid-2">
                  <label className="cartzen-polaris-field">
                    <span>Your reply-to email</span>
                    <input
                      type="email"
                      name="replyToEmail"
                      required
                      defaultValue={defaultEmail}
                      placeholder="you@yourstore.com"
                      className="cartzen-polaris-input"
                    />
                  </label>

                  <label className="cartzen-polaris-field">
                    <span>Page / Storefront URL (optional)</span>
                    <input
                      type="text"
                      name="pageUrl"
                      defaultValue={`https://${domain}`}
                      placeholder={`https://${domain}`}
                      className="cartzen-polaris-input"
                    />
                  </label>
                </div>

                <label className="cartzen-polaris-field">
                  <span>Subject</span>
                  <input
                    type="text"
                    name="subject"
                    required
                    minLength={4}
                    maxLength={140}
                    placeholder="Example: Free gift not unlocking at $100 threshold"
                    className="cartzen-polaris-input"
                  />
                </label>

                <label className="cartzen-polaris-field">
                  <span>Issue description &amp; steps to reproduce</span>
                  <textarea
                    name="message"
                    required
                    minLength={10}
                    maxLength={5000}
                    rows={5}
                    placeholder={`1. Where did the issue happen (Admin or Storefront)?\n2. What steps trigger the bug?\n3. What did you expect vs what happened?`}
                    className="cartzen-polaris-textarea"
                  />
                </label>

                <label className="cartzen-polaris-check">
                  <input type="checkbox" name="includeDiagnostics" defaultChecked />
                  <span>
                    Attach store diagnostics automatically (store domain, plan tier, active cart count, and theme embed status)
                  </span>
                </label>

                <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                  <s-button
                    type="submit"
                    variant="primary"
                    loading={isSubmitting || undefined}
                    disabled={isSubmitting || undefined}
                  >
                    {isSubmitting ? "Sending Support Request..." : "Send support request"}
                  </s-button>
                  <s-text color="subdued">Typical response: within 24 hours (Mon–Fri)</s-text>
                </s-stack>
              </s-stack>
            </Form>
          </s-stack>
        </s-section>

        <s-stack gap="base">
          <s-section accessibilityLabel="Support Delivery">
            <s-stack gap="base">
              <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                <s-heading>Support delivery</s-heading>
                <s-badge tone="success">Active</s-badge>
              </s-stack>

              <s-stack gap="small-200">
                <div className="cartzen-polaris-kv-row">
                  <s-text color="subdued">Support channel</s-text>
                  <s-text type="strong">{channelLabel}</s-text>
                </div>
                <div className="cartzen-polaris-kv-row">
                  <s-text color="subdued">Support inbox</s-text>
                  <s-text type="strong">{inboxLabel}</s-text>
                </div>
              </s-stack>

              <s-box background="subdued" borderRadius="base" padding="base">
                <s-stack gap="small">
                  <s-heading>Quick self-checks</s-heading>
                  <s-text color="subdued">
                    If your drawer isn&apos;t showing on your storefront, verify your Theme App Embed or test rewards in Cart Editor first.
                  </s-text>
                  <s-stack direction="inline" gap="small">
                    <s-button href="/app" variant="secondary">
                      Setup health
                    </s-button>
                    <s-button
                      href={primaryCartId ? `/app/carts/${primaryCartId}` : "/app/carts"}
                      variant="secondary"
                    >
                      Open cart editor
                    </s-button>
                  </s-stack>
                </s-stack>
              </s-box>
            </s-stack>
          </s-section>

          <s-section accessibilityLabel="Attached Store Context">
            <s-stack gap="base">
              <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                <s-heading>Attached store context</s-heading>
                <s-text color="subdued">Auto-included</s-text>
              </s-stack>

              <s-stack gap="small-200">
                <div className="cartzen-polaris-kv-row">
                  <s-text color="subdued">Store</s-text>
                  <s-text type="strong">{domain}</s-text>
                </div>
                <s-divider />
                <div className="cartzen-polaris-kv-row">
                  <s-text color="subdued">Plan</s-text>
                  <s-badge tone="neutral">{planTier}</s-badge>
                </div>
                <s-divider />
                <div className="cartzen-polaris-kv-row">
                  <s-text color="subdued">Cart drawers</s-text>
                  <s-text type="strong">
                    {activeCartCount} active / {totalCartCount} total
                  </s-text>
                </div>
                <s-divider />
                <div className="cartzen-polaris-kv-row">
                  <s-text color="subdued">Theme embed</s-text>
                  <s-badge tone={embedStatus.enabled ? "success" : "critical"}>
                    {embedStatus.enabled ? "On" : "Off"}
                  </s-badge>
                </div>
              </s-stack>
            </s-stack>
          </s-section>

          {tickets.length > 0 ? (
            <s-section accessibilityLabel="Recent Support Tickets">
              <s-stack gap="base">
                <s-heading>Recent support tickets</s-heading>
                <s-stack gap="small">
                  {tickets.map((ticket) => (
                    <s-box key={ticket.id} background="subdued" borderRadius="base" padding="base">
                      <s-stack gap="small-100">
                        <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                          <s-text type="strong">{ticket.ticketNumber}</s-text>
                          <s-badge
                            tone={
                              ticket.status === "SENT" || ticket.status === "RESOLVED"
                                ? "success"
                                : ticket.status === "FAILED"
                                  ? "critical"
                                  : "neutral"
                            }
                          >
                            {ticket.status}
                          </s-badge>
                        </s-stack>
                        <s-text type="strong">{ticket.subject}</s-text>
                        <s-text color="subdued">
                          {getCategoryLabel(ticket.category)} · {getPriorityLabel(ticket.priority)} ·{" "}
                          {new Date(ticket.createdAt).toLocaleDateString("en-GB", {
                            timeZone: "UTC",
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </s-text>
                      </s-stack>
                    </s-box>
                  ))}
                </s-stack>
              </s-stack>
            </s-section>
          ) : null}
        </s-stack>
      </div>

      <div className="cartzen-polaris-spacer" aria-hidden="true" />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
