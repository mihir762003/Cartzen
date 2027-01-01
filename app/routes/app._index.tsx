import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  Form,
  redirect,
  useActionData,
  useFetcher,
  useLoaderData,
  useNavigation,
  useSearchParams,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { useThemeEmbedStatus } from "../components/icart/ThemeEmbedStatus";
import { checkTotalCartLimit } from "../modules/billing/billing.server";
import {
  CART_REPORTING_WINDOWS,
  parseCartReportingDays,
} from "../modules/icart/shared";
import { formatMoneyCents } from "../components/shared/money";
import {
  ensureUnifiedDiscountSynced,
  syncICartToStorefront,
} from "../modules/icart/sync-icart.server";
import { fetchLiveThemeEmbedStatus } from "../modules/icart/theme-embed.server";
import { fetchShopCurrency } from "../modules/products/shopify-products.server";
import { requireShop } from "../modules/shops/require-shop.server";

const cartDateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});

const cartFilters = [
  ["all", "All carts"],
  ["ACTIVE", "Published"],
  ["DRAFT", "Drafts"],
] as const;

const cartMetricColumns = [
  ["Visitors", "Unique cart visitors"],
  ["CR", "Conversion rate"],
  ["AOV", "Average order value"],
  ["Add. rev.", "Additional revenue"],
  ["Total rev.", "Total revenue"],
  ["Rev. / visitor", "Revenue per visitor"],
] as const;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const url = new URL(request.url);
  const days = parseCartReportingDays(url.searchParams.get("days"), 7);
  let syncWarning: string | null = null;
  try {
    const migration = await ensureUnifiedDiscountSynced(
      admin,
      scope,
      shop.shopifyGid ?? null,
    );
    syncWarning = migration.warning ?? null;
  } catch {
    // Non-fatal
  }
  const [templates, summary, shopCurr] = await Promise.all([
    scope.cartTemplates.list(),
    scope.cartAnalytics.summary({ days }),
    fetchShopCurrency(admin),
  ]);

  return {
    domain: shop.domain,
    currencyCode: shopCurr.currencyCode,
    templates,
    summary,
    days,
    syncWarning,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "quick-create") {
    const quota = await checkTotalCartLimit(scope);
    if (!quota.allowed) return { error: quota.reason };
    const created = await scope.cartTemplates.create({
      name: "New cart drawer",
      cartMode: "SLIDE_DRAWER",
      status: "DRAFT",
    });
    return redirect(`/app/carts/${created.id}`);
  }

  if (intent === "toggle-status") {
    const id = String(formData.get("id") ?? "");
    const existing = id ? await scope.cartTemplates.find(id) : null;
    if (!existing) return { error: "Cart template not found." };

    const nextStatus = existing.status === "ACTIVE" ? "DRAFT" : "ACTIVE";
    await scope.cartTemplates.update(id, {
      status: nextStatus,
      isDefault: nextStatus === "ACTIVE",
    });
    const sync = await syncICartToStorefront(
      admin,
      scope,
      shop.shopifyGid ?? null,
    );
    return {
      ok: true,
      message: `${existing.name} is now ${nextStatus === "ACTIVE" ? "Active (other configurations set to Inactive)" : "Inactive"}.${sync.warning ? ` (${sync.warning})` : ""}`,
    };
  }

  if (intent === "duplicate") {
    const quota = await checkTotalCartLimit(scope);
    if (!quota.allowed)
      return Response.json({ error: quota.reason }, { status: 403 });
    const id = String(formData.get("id") ?? "");
    const copy = id ? await scope.cartTemplates.duplicate(id) : null;
    if (!copy) return { error: "Cart template not found." };
    return { ok: true, message: `Duplicated as "${copy.name}".` };
  }

  if (intent === "sync-all") {
    const sync = await syncICartToStorefront(
      admin,
      scope,
      shop.shopifyGid ?? null,
    );
    return {
      ok: sync.ok,
      warning: sync.warning ?? null,
      message: sync.ok
        ? `Published active carts and synced ${sync.syncedDiscounts} reward discount(s) to Shopify.`
        : `Published cart configuration with warning: ${sync.warning}`,
    };
  }

  if (intent === "check-embed-status") {
    const apiKey = process.env.SHOPIFY_API_KEY || "";
    const freshStatus = await fetchLiveThemeEmbedStatus(admin, shop.domain, apiKey);
    const themeLabel = freshStatus.themeName ? ` "${freshStatus.themeName}"` : "";

    if (freshStatus.enabled) {
      return {
        ok: true,
        warning: false,
        embedCheck: freshStatus,
        message: `Theme embed is enabled on live theme${themeLabel}! Storefront setup is complete.`,
      };
    }

    if (freshStatus.status === "missing_scope") {
      return {
        ok: false,
        warning: true,
        embedCheck: freshStatus,
        message:
          "Cannot verify theme embed automatically because read_themes permission is missing. Open Theme editor to confirm Cartzen is toggled ON and saved.",
      };
    }

    if (freshStatus.status === "disabled") {
      return {
        ok: false,
        warning: true,
        embedCheck: freshStatus,
        message: `Checked live theme${themeLabel}: Cartzen app embed is still OFF. Click "Open theme editor", turn ON Cartzen under App embeds, press Save in Shopify, then click Check status again.`,
      };
    }

    return {
      ok: false,
      warning: true,
      embedCheck: freshStatus,
      message: freshStatus.error || "Could not verify live theme embed status right now.",
    };
  }

  return { error: "Unsupported dashboard action." };
};

export default function ICartDashboard() {
  const { domain, currencyCode, templates, summary, days, syncWarning } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const embedFetcher = useFetcher<typeof action>();
  const cartFetcher = useFetcher<typeof action>();
  const navigation = useNavigation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [cartFilter, setCartFilter] = useState<"all" | "ACTIVE" | "DRAFT">(
    "all",
  );
  const [cartsExpanded, setCartsExpanded] = useState(true);
  const [setupExpanded, setSetupExpanded] = useState(true);
  const [setupDismissed, setSetupDismissed] = useState(false);
  const [hoveredRating, setHoveredRating] = useState(0);
  const [focusedRating, setFocusedRating] = useState(0);
  const previewRating = hoveredRating || focusedRating;
  const ctxEmbedStatus = useThemeEmbedStatus();
  const embedStatus =
    embedFetcher.data && "embedCheck" in embedFetcher.data && embedFetcher.data.embedCheck
      ? embedFetcher.data.embedCheck
      : ctxEmbedStatus;
  const isCheckingEmbed = embedFetcher.state !== "idle";
  const embedCheckMessage =
    embedFetcher.data && "embedCheck" in embedFetcher.data ? embedFetcher.data.message : null;
  const embedCheckWarning =
    embedFetcher.data && "embedCheck" in embedFetcher.data ? Boolean(embedFetcher.data.warning) : false;
  const storefrontPreviewUrl = `https://${domain}`;
  const publishedCart = templates.find((cart) => cart.status === "ACTIVE");
  const setupCart = publishedCart ?? templates[0];
  const completedSteps =
    Number(Boolean(publishedCart)) + Number(embedStatus.enabled);
  const storefrontStatus = embedStatus.enabled
    ? publishedCart
      ? "Live on storefront"
      : "Cart awaiting publication"
    : embedStatus.status === "disabled"
      ? "Theme embed off"
      : "Theme status unverified";
  const visibleCarts = templates.filter(
    (cart) => cartFilter === "all" || cart.status === cartFilter,
  );
  const isCreating = navigation.formData?.get("intent") === "quick-create";
  const isUpdatingCarts = cartFetcher.state !== "idle";
  const metrics = [
    { label: "Cart views", value: summary.cartOpens.toLocaleString("en-US") },
    {
      label: "Checkout clicks",
      value: summary.checkoutClicks.toLocaleString("en-US"),
    },
    {
      label: "Upsell revenue",
      value: formatMoneyCents(summary.upsellRevenueCents, currencyCode),
      detail: `Add-ons: ${formatMoneyCents(summary.addonsRevenueCents, currencyCode)}`,
    },
    {
      label: "Rewards unlocked",
      value: summary.rewardUnlocks.toLocaleString("en-US"),
    },
  ];

  function changeReportingWindow(windowDays: number) {
    const next = new URLSearchParams(searchParams);
    next.set("days", String(windowDays));
    setSearchParams(next);
  }

  return (
    <s-page heading="Dashboard" inlineSize="large">
      {embedCheckMessage ? (
        <s-banner
          tone={embedCheckWarning ? "warning" : "success"}
          heading={embedCheckMessage}
        />
      ) : null}
      {actionData && "message" in actionData && actionData.message ? (
        <s-banner
          tone={actionData.warning ? "warning" : "success"}
          heading={actionData.message}
        />
      ) : null}
      {actionData && "error" in actionData && actionData.error ? (
        <s-banner tone="critical" heading={actionData.error} />
      ) : null}
      {syncWarning ? (
        <s-banner
          tone="warning"
          heading={`Discount sync notice: ${syncWarning}`}
        />
      ) : null}

      {setupDismissed ? (
        <s-button
          variant="tertiary"
          onClick={() => {
            setSetupExpanded(true);
            setSetupDismissed(false);
          }}
        >
          Show storefront setup
        </s-button>
      ) : (
        <s-section accessibilityLabel="Storefront setup">
          <s-stack gap="small">
            <s-grid
              gridTemplateColumns="minmax(0, 1fr) auto"
              gap="small"
              alignItems="center"
            >
              <s-stack gap="small-200">
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  <s-heading>Storefront setup</s-heading>
                  <span aria-hidden="true">
                    <s-icon type="bolt" tone="caution" />
                  </span>
                  <s-button
                    accessibilityLabel={
                      setupExpanded
                        ? "Collapse storefront setup"
                        : "Expand storefront setup"
                    }
                    aria-expanded={setupExpanded}
                    aria-controls="storefront-setup-steps"
                    icon={setupExpanded ? "chevron-up" : "chevron-down"}
                    variant="tertiary"
                    onClick={() => setSetupExpanded((expanded) => !expanded)}
                  />
                </s-stack>
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  <s-text>{completedSteps} / 2 steps completed</s-text>
                  <progress
                    className="cartzen-dashboard-setup-progress"
                    aria-label="Storefront setup progress"
                    max={2}
                    value={completedSteps}
                  />
                </s-stack>
              </s-stack>
              <s-button
                accessibilityLabel="Dismiss storefront setup"
                icon="x"
                variant="tertiary"
                onClick={() => setSetupDismissed(true)}
              />
            </s-grid>

            <div id="storefront-setup-steps" hidden={!setupExpanded}>
              <s-stack gap="small">
                <StorefrontSetupStep
                  complete={Boolean(publishedCart)}
                  heading={
                    publishedCart
                      ? "Cart drawer published"
                      : "Set up your cart drawer"
                  }
                  description={
                    publishedCart
                      ? publishedCart.name
                      : "Build a cart drawer with upsells, free shipping rewards, and offers. Publish it when it’s ready for your storefront."
                  }
                >
                  {setupCart ? (
                    <s-button
                      href={`/app/carts/${setupCart.id}`}
                      variant="primary"
                    >
                      Continue editing
                    </s-button>
                  ) : (
                    <CreateDashboardCart busy={isCreating} />
                  )}
                </StorefrontSetupStep>

                <s-divider />

                <s-box paddingBlockEnd="small">
                  <StorefrontSetupStep
                    complete={embedStatus.enabled}
                    heading={
                      embedStatus.enabled
                        ? "Theme embed enabled"
                        : "Enable the Cartzen theme embed"
                    }
                    description={
                      embedStatus.enabled
                        ? embedStatus.themeName || "Enabled on your live theme."
                        : "Open Shopify’s theme editor, turn on Cartzen under App embeds, and save the theme."
                    }
                  >
                    <s-stack direction="inline" gap="small" alignItems="center">
                      {embedStatus.deepLinkUrl ? (
                        <s-button
                          href={embedStatus.deepLinkUrl}
                          target="_blank"
                          icon="external"
                          variant="primary"
                        >
                          Activate
                        </s-button>
                      ) : (
                        <s-button href="/app/support" variant="primary">
                          Get setup help
                        </s-button>
                      )}
                      <s-button
                        variant="tertiary"
                        disabled={isCheckingEmbed || undefined}
                        loading={isCheckingEmbed || undefined}
                        onClick={() =>
                          embedFetcher.submit(
                            { intent: "check-embed-status" },
                            { method: "post" },
                          )
                        }
                      >
                        {isCheckingEmbed
                          ? "Checking status..."
                          : "Check status"}
                      </s-button>
                    </s-stack>
                    {embedCheckMessage ? (
                      <s-text color="subdued">{embedCheckMessage}</s-text>
                    ) : null}
                  </StorefrontSetupStep>
                </s-box>
              </s-stack>
            </div>
          </s-stack>
        </s-section>
      )}

      <s-section accessibilityLabel="Feedback">
        <s-grid
          gridTemplateColumns="minmax(0, 1fr) auto"
          gap="small"
          alignItems="start"
        >
          <s-stack direction="inline" gap="base" alignItems="center">
            <span
              className="cartzen-dashboard-feedback-icon"
              aria-hidden="true"
            >
              <s-icon type="thumbs-up" />
            </span>
            <s-stack direction="inline" gap="small-200" alignItems="center">
              <s-text type="strong">How’s your experience with Cartzen?</s-text>
              <s-text color="subdued">
                Your feedback helps us improve the app.
              </s-text>
            </s-stack>
            <div
              className="cartzen-dashboard-feedback-stars"
              role="group"
              aria-label="Rate your experience with Cartzen"
              onPointerLeave={() => setHoveredRating(0)}
              onBlur={() => setFocusedRating(0)}
            >
              {[1, 2, 3, 4, 5].map((rating) => (
                <div
                  key={rating}
                  onPointerEnter={() => setHoveredRating(rating)}
                  onFocus={() => setFocusedRating(rating)}
                >
                  <s-clickable
                    href={`/app/support?rating=${rating}#support-request`}
                    accessibilityLabel={`Rate ${rating} out of 5`}
                    borderRadius="base"
                  >
                    <s-grid
                      inlineSize="24px"
                      blockSize="28px"
                      placeItems="center"
                    >
                      <s-icon
                        type={rating <= previewRating ? "star-filled" : "star"}
                        color={rating <= previewRating ? "base" : "subdued"}
                      />
                    </s-grid>
                  </s-clickable>
                </div>
              ))}
            </div>
          </s-stack>
          <s-box>
            <s-button
              accessibilityLabel="More feedback actions"
              icon="menu-vertical"
              commandFor="dashboard-feedback-actions"
              variant="tertiary"
            />
            <s-menu
              id="dashboard-feedback-actions"
              accessibilityLabel="Feedback actions"
            >
              <s-button href="/app/support#support-request">
                Send feedback
              </s-button>
            </s-menu>
          </s-box>
        </s-grid>
      </s-section>

      <s-section accessibilityLabel="Cart performance">
        <s-stack gap="base">
          <s-stack
            direction="inline"
            gap="base"
            alignItems="center"
            justifyContent="space-between"
          >
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-heading>Cart performance</s-heading>
              <s-badge
                tone={
                  publishedCart && embedStatus.enabled ? "success" : "warning"
                }
              >
                {storefrontStatus}
              </s-badge>
            </s-stack>
            <s-stack direction="inline" gap="small" alignItems="center">
              <div role="group" aria-label="Reporting window">
                <s-stack direction="inline" gap="small-200">
                  {CART_REPORTING_WINDOWS.map((windowDays) => (
                    <s-button
                      key={windowDays}
                      variant={days === windowDays ? "secondary" : "tertiary"}
                      accessibilityLabel={
                        days === windowDays
                          ? `${windowDays} days, selected`
                          : `${windowDays} days`
                      }
                      onClick={() => changeReportingWindow(windowDays)}
                    >
                      {windowDays} days
                    </s-button>
                  ))}
                </s-stack>
              </div>
              <s-button href={`/app/analytics?days=${days}`}>
                Full analytics
              </s-button>
            </s-stack>
          </s-stack>
          <div className="cartzen-dashboard-metrics">
            {metrics.map((metric) => (
              <s-box
                key={metric.label}
                padding="base"
                background="subdued"
                borderRadius="base"
              >
                <dl>
                  <dt>
                    <s-text color="subdued">{metric.label}</s-text>
                  </dt>
                  <dd className="cartzen-dashboard-metric-value">
                    {metric.value}
                  </dd>
                  {metric.detail ? (
                    <dd>
                      <s-text color="subdued">{metric.detail}</s-text>
                    </dd>
                  ) : null}
                </dl>
              </s-box>
            ))}
          </div>
        </s-stack>
      </s-section>

      <s-section id="your-carts" accessibilityLabel="Your carts">
        <s-stack gap="base">
          <s-stack
            direction="inline"
            gap="small"
            alignItems="center"
            justifyContent="space-between"
          >
            <h2 className="cartzen-dashboard-carts-heading">
              <button
                type="button"
                aria-expanded={cartsExpanded}
                aria-controls="dashboard-carts-content"
                onClick={() => setCartsExpanded((expanded) => !expanded)}
              >
                Your carts
              </button>
            </h2>
            {templates.length > 0 ? (
              <CreateDashboardCart busy={isCreating} />
            ) : null}
          </s-stack>
          <div id="dashboard-carts-content" hidden={!cartsExpanded}>
            <s-stack gap="base">
              {cartFetcher.data?.error ? (
                <s-banner tone="critical" heading={cartFetcher.data.error} />
              ) : cartFetcher.data?.message ? (
                <s-banner tone="success" heading={cartFetcher.data.message} />
              ) : null}
              {templates.length === 0 ? (
                <s-box background="subdued" borderRadius="base" padding="large">
                  <s-stack gap="small" alignItems="center">
                    <s-icon type="cart" />
                    <s-heading>Create your first cart</s-heading>
                    <s-text color="subdued">
                      Start with a draft and preview it in the cart editor.
                    </s-text>
                    <CreateDashboardCart busy={isCreating} />
                  </s-stack>
                </s-box>
              ) : (
                <s-box border="base" borderRadius="base" overflow="hidden">
                  <s-box padding="small-200">
                    <div role="group" aria-label="Filter carts by status">
                      <s-stack
                        direction="inline"
                        gap="small-200"
                        alignItems="center"
                      >
                        {cartFilters.map(([status, label]) => (
                          <s-box
                            key={status}
                            background={
                              cartFilter === status ? "subdued" : "transparent"
                            }
                            borderRadius="base"
                          >
                            <s-button
                              variant="tertiary"
                              accessibilityLabel={
                                cartFilter === status
                                  ? `${label}, selected`
                                  : label
                              }
                              onClick={() => setCartFilter(status)}
                            >
                              {label}
                            </s-button>
                          </s-box>
                        ))}
                      </s-stack>
                    </div>
                  </s-box>
                  {visibleCarts.length > 0 ? (
                    <s-table>
                      <s-table-header-row>
                        <s-table-header listSlot="primary">
                          <span className="cartzen-dashboard-cart-column-label">
                            Cart
                          </span>
                        </s-table-header>
                        <s-table-header listSlot="secondary">
                          <span className="cartzen-dashboard-cart-column-label">
                            Created
                          </span>
                        </s-table-header>
                        {cartMetricColumns.map(([label, meaning]) => (
                          <s-table-header key={label}>
                            <abbr
                              className="cartzen-dashboard-cart-column-label"
                              title={meaning}
                            >
                              {label}
                            </abbr>
                          </s-table-header>
                        ))}
                        <s-table-header listSlot="inline">
                          <span className="cartzen-dashboard-cart-column-label">
                            Actions
                          </span>
                        </s-table-header>
                      </s-table-header-row>
                      <s-table-body>
                        {visibleCarts.map((cart) => {
                          const isPublished = cart.status === "ACTIVE";
                          const editorUrl = `/app/carts/${cart.id}`;
                          const editorLinkId = `dashboard-cart-editor-${cart.id}`;
                          const menuId = `dashboard-cart-actions-${cart.id}`;

                          return (
                            <s-table-row key={cart.id} clickDelegate={editorLinkId}>
                              <s-table-cell>
                                <s-link
                                  id={editorLinkId}
                                  href={editorUrl}
                                  tone="neutral"
                                  accessibilityLabel={`Edit ${cart.name}, ${isPublished ? "published" : "draft"}`}
                                >
                                  <span className="cartzen-dashboard-cart-title">
                                    <span
                                      aria-hidden="true"
                                      className="cartzen-dashboard-cart-status"
                                      data-published={isPublished}
                                    />
                                    <span className="cartzen-dashboard-cart-name" title={cart.name}>
                                      {cart.name}
                                    </span>
                                  </span>
                                </s-link>
                              </s-table-cell>
                              <s-table-cell>
                                <s-text color="subdued">
                                  {cartDateFormat.format(
                                    new Date(cart.createdAt),
                                  )}
                                </s-text>
                              </s-table-cell>
                              {cartMetricColumns.map(([label]) => (
                                <s-table-cell key={label}>
                                  <span aria-hidden="true">–</span>
                                  <s-text accessibilityVisibility="exclusive">
                                    Unavailable
                                  </s-text>
                                </s-table-cell>
                              ))}
                              <s-table-cell>
                                <s-stack
                                  direction="inline"
                                  gap="small"
                                  alignItems="center"
                                >
                                  <DashboardCartStatusSwitch
                                    name={cart.name}
                                    published={isPublished}
                                    busy={isUpdatingCarts}
                                    onToggle={() =>
                                      cartFetcher.submit(
                                        {
                                          intent: "toggle-status",
                                          id: cart.id,
                                        },
                                        {
                                          method: "post",
                                        },
                                      )
                                    }
                                  />
                                  <s-button
                                    accessibilityLabel={`Actions for ${cart.name}`}
                                    commandFor={menuId}
                                    icon="menu-vertical"
                                    variant="tertiary"
                                  />
                                  <s-menu
                                    id={menuId}
                                    accessibilityLabel={`Actions for ${cart.name}`}
                                  >
                                    <s-button href={editorUrl}>
                                      Edit cart
                                    </s-button>
                                    <s-button
                                      disabled={isUpdatingCarts || undefined}
                                      onClick={() =>
                                        cartFetcher.submit(
                                          { intent: "duplicate", id: cart.id },
                                          { method: "post" },
                                        )
                                      }
                                    >
                                      Duplicate cart
                                    </s-button>
                                    {isPublished ? (
                                      <s-button
                                        href={storefrontPreviewUrl}
                                        target="_blank"
                                        icon="external"
                                      >
                                        View storefront
                                      </s-button>
                                    ) : null}
                                  </s-menu>
                                </s-stack>
                              </s-table-cell>
                            </s-table-row>
                          );
                        })}
                      </s-table-body>
                    </s-table>
                  ) : (
                    <>
                      <s-divider />
                      <s-box padding="base">
                        <s-text color="subdued">
                          No carts match this filter.
                        </s-text>
                      </s-box>
                    </>
                  )}
                </s-box>
              )}
            </s-stack>
          </div>
        </s-stack>
      </s-section>
    </s-page>
  );
}

function StorefrontSetupStep({
  complete,
  heading,
  description,
  children,
}: {
  complete: boolean;
  heading: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <s-box paddingInline="small">
      <s-grid
        gridTemplateColumns="20px minmax(0, 1fr)"
        gap="small"
        alignItems="start"
      >
        <span aria-hidden="true">
          {complete ? (
            <s-icon type="check-circle-filled" tone="success" />
          ) : (
            <s-icon type="circle-dashed" />
          )}
        </span>
        <s-stack gap="small">
          <s-stack gap="small-200">
            <s-heading>
              {complete ? (
                <s-text type="strong" color="subdued">
                  {heading}
                </s-text>
              ) : (
                heading
              )}
            </s-heading>
            <s-text color={complete ? "subdued" : undefined}>
              {description}
            </s-text>
          </s-stack>
          {complete ? null : children}
        </s-stack>
      </s-grid>
    </s-box>
  );
}

function DashboardCartStatusSwitch({
  name,
  published,
  busy,
  onToggle,
}: {
  name: string;
  published: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  const switchRef = useRef<HTMLElementTagNameMap["s-switch"]>(null);

  useEffect(() => {
    const control = switchRef.current;
    if (!control) return;
    if (customElements.get("s-switch")) control.checked = published;

    const handleChange = () => {
      // Keep the switch tied to the last confirmed server state.
      control.checked = published;
      if (!busy) onToggle();
    };

    control.addEventListener("change", handleChange);
    return () => control.removeEventListener("change", handleChange);
  }, [busy, onToggle, published]);

  return (
    <s-switch
      ref={switchRef}
      label={`Publish ${name}`}
      labelAccessibilityVisibility="exclusive"
      checked={published || undefined}
      disabled={busy || undefined}
    />
  );
}

function CreateDashboardCart({ busy }: { busy: boolean }) {
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="quick-create" />
      <s-button
        variant="primary"
        type="submit"
        loading={busy || undefined}
        disabled={busy || undefined}
        icon="plus-circle"
      >
        Create cart
      </s-button>
    </Form>
  );
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);
