import { useState } from "react";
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
  const navigation = useNavigation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [cartFilter, setCartFilter] = useState<"all" | "ACTIVE" | "DRAFT">(
    "all",
  );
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
  const themeActionVariant =
    publishedCart && !embedStatus.enabled ? "primary" : "secondary";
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

      <s-section accessibilityLabel="Storefront setup">
        <details className="cartzen-dashboard-guide" open>
          <summary>
            <s-text type="strong">Storefront setup</s-text>
            <span className="cartzen-dashboard-guide-count">
              <s-text color="subdued">{completedSteps} of 2 complete</s-text>
            </span>
          </summary>
          <s-stack gap="base">
            <div className="cartzen-dashboard-guide-progress">
              <s-text color="subdued">
                {completedSteps} of 2 steps complete
              </s-text>
              <progress
                value={completedSteps}
                max={2}
                aria-label="Storefront setup progress"
              />
            </div>
            <div className="cartzen-dashboard-guide-step">
              <span
                className="cartzen-dashboard-step-marker"
                aria-hidden="true"
              >
                {publishedCart ? <s-icon type="check" tone="success" /> : "1"}
              </span>
              <s-stack gap="small">
                <s-heading>
                  {publishedCart
                    ? "Cart drawer published"
                    : "Set up your cart drawer"}
                </s-heading>
                <s-text color="subdued">
                  {publishedCart
                    ? publishedCart.name
                    : "Add your offers and publish the drawer when it’s ready."}
                </s-text>
                {setupCart ? (
                  <s-button
                    href={`/app/carts/${setupCart.id}`}
                    variant={publishedCart ? "secondary" : "primary"}
                  >
                    {publishedCart ? "Edit live cart" : "Continue editing"}
                  </s-button>
                ) : (
                  <CreateDashboardCart busy={isCreating} />
                )}
              </s-stack>
            </div>
            <s-divider />
            <div className="cartzen-dashboard-guide-step">
              <span
                className="cartzen-dashboard-step-marker"
                aria-hidden="true"
              >
                {embedStatus.enabled ? (
                  <s-icon type="check" tone="success" />
                ) : (
                  "2"
                )}
              </span>
              <s-stack gap="small">
                <s-heading>
                  {embedStatus.enabled
                    ? "Theme embed enabled"
                    : "Enable the theme embed"}
                </s-heading>
                <s-text color="subdued">
                  {embedStatus.enabled
                    ? embedStatus.themeName || "Enabled on your live theme."
                    : "Turn on Cartzen in Shopify’s theme editor and save the theme."}
                </s-text>
                <s-stack direction="inline" gap="small">
                  {embedStatus.deepLinkUrl ? (
                    <s-button
                      href={embedStatus.deepLinkUrl}
                      target="_blank"
                      icon="external"
                      variant={themeActionVariant}
                    >
                      Open theme editor
                    </s-button>
                  ) : (
                    <s-button href="/app/settings" variant={themeActionVariant}>
                      App settings
                    </s-button>
                  )}
                  {!embedStatus.enabled ? (
                    <s-button
                      variant="secondary"
                      disabled={isCheckingEmbed || undefined}
                      loading={isCheckingEmbed || undefined}
                      onClick={() =>
                        embedFetcher.submit(
                          { intent: "check-embed-status" },
                          { method: "post" },
                        )
                      }
                    >
                      {isCheckingEmbed ? "Checking status..." : "Check status"}
                    </s-button>
                  ) : null}
                </s-stack>
                {embedCheckMessage && !embedStatus.enabled ? (
                  <s-text color="subdued">{embedCheckMessage}</s-text>
                ) : null}
              </s-stack>
            </div>
          </s-stack>
        </details>
      </s-section>

      <s-section accessibilityLabel="Feedback">
        <s-stack
          direction="inline"
          gap="small"
          alignItems="center"
          justifyContent="space-between"
        >
          <s-text>Have a suggestion or need a hand?</s-text>
          <s-link href="/app/support">Send feedback</s-link>
        </s-stack>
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

      <s-section accessibilityLabel="Your carts">
        <s-stack gap="base">
          <s-stack
            direction="inline"
            gap="base"
            alignItems="center"
            justifyContent="space-between"
          >
            <s-heading>Your carts</s-heading>
            {templates.length > 0 ? (
              <s-stack direction="inline" gap="small" alignItems="center">
                <s-button href="/app/carts">Manage carts</s-button>
                <CreateDashboardCart busy={isCreating} />
              </s-stack>
            ) : null}
          </s-stack>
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
            <>
              <div role="group" aria-label="Filter carts by status">
                <s-stack direction="inline" gap="small-200">
                  {(
                    [
                      ["all", "All carts"],
                      ["ACTIVE", "Published"],
                      ["DRAFT", "Drafts"],
                    ] as const
                  ).map(([status, label]) => (
                    <s-button
                      key={status}
                      variant={cartFilter === status ? "secondary" : "tertiary"}
                      accessibilityLabel={
                        cartFilter === status ? `${label}, selected` : label
                      }
                      onClick={() => setCartFilter(status)}
                    >
                      {label}
                    </s-button>
                  ))}
                </s-stack>
              </div>
              {visibleCarts.length > 0 ? (
                <ul className="cartzen-dashboard-carts">
                  {visibleCarts.map((cart) => (
                    <li key={cart.id}>
                      <s-divider />
                      <s-box paddingBlock="base">
                        <s-stack
                          direction="inline"
                          gap="small"
                          alignItems="center"
                          justifyContent="space-between"
                        >
                          <s-stack
                            direction="inline"
                            gap="small"
                            alignItems="center"
                          >
                            <s-link href={`/app/carts/${cart.id}`}>
                              {cart.name}
                            </s-link>
                            <s-badge
                              tone={
                                cart.status === "ACTIVE" ? "success" : "neutral"
                              }
                            >
                              {cart.status === "ACTIVE" ? "Published" : "Draft"}
                            </s-badge>
                          </s-stack>
                          <s-stack direction="inline" gap="small">
                            {cart.status === "ACTIVE" ? (
                              <s-button
                                href={storefrontPreviewUrl}
                                target="_blank"
                                icon="external"
                              >
                                View storefront
                              </s-button>
                            ) : null}
                            <s-button href={`/app/carts/${cart.id}`}>
                              Edit cart
                            </s-button>
                          </s-stack>
                        </s-stack>
                      </s-box>
                    </li>
                  ))}
                </ul>
              ) : (
                <s-text color="subdued">No carts match this filter.</s-text>
              )}
            </>
          )}
        </s-stack>
      </s-section>
    </s-page>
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
        icon="plus"
      >
        Create cart
      </s-button>
    </Form>
  );
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);
