import { useEffect, useRef, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  useFetcher,
  useLoaderData,
  useLocation,
  useSearchParams,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { PLAN_DEFINITIONS, formatPlanPrice } from "../modules/entitlements/shared";
import { fetchLiveThemeEmbedStatus } from "../modules/icart/theme-embed.server";
import { requireShop } from "../modules/shops/require-shop.server";
import {
  dispatchSupportEmail,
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

const FAQ_CATEGORIES = [
  "All",
  "Pricing",
  "Features",
  "Compatibility",
  "Support",
] as const;
type FaqCategory = (typeof FAQ_CATEGORIES)[number];

const FAQS: ReadonlyArray<{
  category: Exclude<FaqCategory, "All">;
  question: string;
  answer: string;
}> = [
  {
    category: "Features",
    question: "What does Cartzen do?",
    answer:
      "Cartzen adds a slide-out cart drawer to your Shopify store. You can customize its layout and add product recommendations, checkout add-ons, and rewards such as free shipping or gifts, depending on your plan.",
  },
  {
    category: "Compatibility",
    question: "How do I show Cartzen on my storefront?",
    answer:
      "Create and publish a cart from the Dashboard. Then open Shopify’s theme editor, enable the Cartzen app embed for your live theme, and save the theme.",
  },
  {
    category: "Pricing",
    question: "Which Cartzen plans are available?",
    answer: `Cartzen offers Starter (${formatPlanPrice(PLAN_DEFINITIONS.STARTER)}), Growth (${formatPlanPrice(PLAN_DEFINITIONS.GROWTH)}), and Pro (${formatPlanPrice(PLAN_DEFINITIONS.PRO)}). Open Plan to compare features, usage limits, and annual pricing.`,
  },
  {
    category: "Pricing",
    question: "Is Cartzen free on Shopify development stores?",
    answer:
      "Yes. Cartzen automatically detects eligible Shopify development stores and grants access to every Cartzen feature. You can also test Starter, Growth, or Pro checkout without a live charge.",
  },
  {
    category: "Pricing",
    question: "How do I change or cancel my plan?",
    answer:
      "Open Plan and select Subscribe on the plan you want, then confirm in Shopify. To cancel, select Cancel plan on your active card and confirm. Development stores return to the free Development stores plan when their test subscription ends.",
  },
  {
    category: "Features",
    question: "Can I offer free shipping or free gifts?",
    answer:
      "Use the Tiered rewards widget in the cart editor to set spending milestones. Choose a reward type, configure its threshold, and test the cart before publishing.",
  },
  {
    category: "Features",
    question: "Can I choose which products Cartzen recommends?",
    answer:
      "Yes. In the upsell widget, choose related product recommendations or pick products manually. Check the Plan page for your cart’s upsell limits.",
  },
  {
    category: "Features",
    question: "Can I edit a cart before it goes live?",
    answer:
      "Yes. Create a cart as a draft, configure its widgets in the cart editor, and check the live preview. Save your changes and publish the cart when you’re ready.",
  },
  {
    category: "Pricing",
    question: "Which plan includes custom CSS?",
    answer:
      "Custom CSS is included with Pro and on eligible Shopify development stores. You can customize the drawer using the editor’s built-in styling controls without writing CSS.",
  },
  {
    category: "Compatibility",
    question: "What should I check after switching Shopify themes?",
    answer:
      "Enable the Cartzen app embed on the new theme and save it. Preview the drawer, header cart button, and checkout flow before publishing the theme, especially if it has a custom cart.",
  },
  {
    category: "Support",
    question: "How do I report a bug or request a feature?",
    answer:
      "Select Contact us and include the affected storefront URL and, for a bug, the steps to reproduce it. You can attach store diagnostics and find your ticket number in Recent support tickets.",
  },
];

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

  const storeMeta = await fetchStoreContactMeta(admin);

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

  return {
    domain: shop.domain,
    defaultEmail: storeMeta.contactEmail,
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
      planTier: subscription.isDevelopmentStore ? "DEVELOPMENT" : subscription.planTier,
      activeCartCount: templates.filter((t) => t.status === "ACTIVE").length,
      totalCartCount: templates.length,
      themeEmbedActive: embed.checkedAt ? embed.enabled : null,
      liveThemeName: embed.themeName,
      submittedAtIso: new Date().toISOString(),
    };
  }

  const ticketNumber = generateTicketNumber();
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
  const inboxForMailto = process.env.SUPPORT_TO_EMAIL?.trim() || process.env.SUPPORT_EMAIL?.trim() || "support@cartzen.app";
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
      message: `Support request ${ticketNumber} sent. Replies will go to ${input.replyToEmail}.`,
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
    warning: `Ticket ${ticketNumber} ${savedToDb ? "was saved" : "was prepared"}. Email delivery is unavailable. You can open your email app or copy the report below.`,
  };
};

export default function SupportPage() {
  const { domain, tickets, defaultEmail } = useLoaderData<typeof loader>();
  const supportFetcher = useFetcher<typeof action>();
  const actionData = supportFetcher.data;
  const { hash } = useLocation();
  const supportModal = useRef<HTMLElementTagNameMap["s-modal"]>(null);
  const [searchParams] = useSearchParams();
  const rating = searchParams.get("rating") ?? "";
  const feedbackSubject = /^[1-5]$/.test(rating)
    ? `Cartzen feedback (${rating}/5)`
    : undefined;
  const isSubmitting = supportFetcher.state !== "idle";
  const [copiedReport, setCopiedReport] = useState(false);
  const [faqCategory, setFaqCategory] = useState<FaqCategory>("All");
  const [faqSearch, setFaqSearch] = useState("");
  const searchTerm = faqSearch.trim().toLowerCase();
  const visibleFaqs = FAQS.filter(({ category, question, answer }) =>
    (faqCategory === "All" || faqCategory === category) &&
    `${question} ${answer}`.toLowerCase().includes(searchTerm),
  );

  useEffect(() => {
    if (hash !== "#support-request" && !feedbackSubject) return;

    let mounted = true;
    void customElements.whenDefined("s-modal").then(() => {
      if (mounted) supportModal.current?.showOverlay();
    });
    return () => {
      mounted = false;
    };
  }, [hash, feedbackSubject]);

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

  return (
    <s-page heading="Support" inlineSize="large">
      <div className="cartzen-support-faq-layout">
        <aside aria-label="Cartzen support resources">
          <s-stack gap="base">
            <s-section accessibilityLabel="FAQ introduction and support links">
              <s-stack gap="base">
                <s-stack gap="small">
                  <s-heading>Frequently asked questions</s-heading>
                  <s-text color="subdued">
                    Find answers about Cartzen, setting up your cart, and
                    managing your subscription.
                  </s-text>
                </s-stack>
                <s-stack gap="small">
                  <s-heading>Quick links</s-heading>
                  <s-stack gap="small-200" alignItems="start">
                    <s-link href="/app">
                      <span className="cartzen-support-quick-link">
                        Storefront setup
                        <s-icon type="chevron-right" size="small" aria-hidden="true" />
                      </span>
                    </s-link>
                    <s-link href="/app/plan">
                      <span className="cartzen-support-quick-link">
                        Plans and billing
                        <s-icon type="chevron-right" size="small" aria-hidden="true" />
                      </span>
                    </s-link>
                  </s-stack>
                </s-stack>
                <s-stack gap="small">
                  <s-heading>Need help?</s-heading>
                  <s-button
                    commandFor="support-request"
                    command="--show"
                    variant="primary"
                  >
                    Contact us
                  </s-button>
                </s-stack>
              </s-stack>
            </s-section>

            <s-section
              id="support-tickets"
              accessibilityLabel="Recent support tickets"
            >
              <s-stack gap="base">
                <s-heading>Recent support tickets</s-heading>
                {tickets.length > 0 ? (
                  <s-stack gap="small">
                    {tickets.map((ticket) => (
                      <s-box
                        key={ticket.id}
                        background="subdued"
                        borderRadius="base"
                        padding="base"
                      >
                        <s-stack gap="small-100">
                          <s-stack
                            direction="inline"
                            gap="small"
                            alignItems="center"
                            justifyContent="space-between"
                          >
                            <s-text type="strong">{ticket.ticketNumber}</s-text>
                            <s-badge
                              tone={
                                ticket.status === "SENT" ||
                                ticket.status === "RESOLVED"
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
                            {getCategoryLabel(ticket.category)} ·{" "}
                            {getPriorityLabel(ticket.priority)} ·{" "}
                            {new Date(ticket.createdAt).toLocaleDateString(
                              "en-GB",
                              {
                                timeZone: "UTC",
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              },
                            )}
                          </s-text>
                        </s-stack>
                      </s-box>
                    ))}
                  </s-stack>
                ) : (
                  <s-text color="subdued">No support tickets yet.</s-text>
                )}
              </s-stack>
            </s-section>
          </s-stack>
        </aside>

        <s-section accessibilityLabel="Frequently asked questions">
          <s-stack gap="small">
            <s-search-field
              label="Search FAQs"
              placeholder="Search for a question"
              value={faqSearch}
              onInput={(event) => setFaqSearch(event.currentTarget.value)}
            />
            <div role="group" aria-label="FAQ categories">
              <s-stack direction="inline" gap="small-200">
                {FAQ_CATEGORIES.map((category) => (
                  <s-box
                    key={category}
                    background={
                      category === faqCategory ? "subdued" : "transparent"
                    }
                    borderRadius="base"
                  >
                    <s-button
                      variant="tertiary"
                      accessibilityLabel={
                        category === faqCategory
                          ? `${category}, selected`
                          : category
                      }
                      onClick={() => setFaqCategory(category)}
                    >
                      {category}
                    </s-button>
                  </s-box>
                ))}
              </s-stack>
            </div>
            {visibleFaqs.length > 0 ? (
              <div className="cartzen-support-faq-list">
                {visibleFaqs.map(({ question, answer }, index) => (
                  <details
                    key={question}
                    name="cartzen-support-faq"
                    open={index === 0}
                  >
                    <summary>{question}</summary>
                    <s-text color="subdued">{answer}</s-text>
                  </details>
                ))}
              </div>
            ) : (
              <div role="status">
                <s-box paddingBlock="small">
                  <s-text color="subdued">
                    No questions match your search and category.
                  </s-text>
                </s-box>
              </div>
            )}
          </s-stack>
        </s-section>
      </div>

      <s-modal
        id="support-request"
        heading="Report a bug or contact support"
        size="large"
        ref={supportModal}
      >
        <s-stack gap="base">
          <s-text color="subdued">
            Tell us what happened and where you noticed the issue. Store diagnostics can be attached automatically.
          </s-text>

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
                  {copiedReport ? "Copied report" : "Copy report"}
                </s-button>
              </s-stack>
            </s-banner>
          ) : null}

          <supportFetcher.Form method="post">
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
                  defaultValue={feedbackSubject}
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
          </supportFetcher.Form>
        </s-stack>
      </s-modal>

      <div className="cartzen-polaris-spacer" aria-hidden="true" />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
