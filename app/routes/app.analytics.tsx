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
  useLoaderData,
  useNavigation,
  useRevalidator,
  useSearchParams,
  useSubmit,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ProFeatureGate } from "../components/shared/ProFeatureGate";
import { fetchShopifyOrderAnalytics } from "../modules/analytics/orders.server";
import { getShopEntitlements } from "../modules/entitlements/entitlements.server";
import { CART_REPORTING_WINDOWS, parseCartReportingDays } from "../modules/icart/shared";
import { formatMoneyCents } from "../components/shared/money";
import { fetchShopCurrency } from "../modules/products/shopify-products.server";
import { requireShop } from "../modules/shops/require-shop.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, scope } = await requireShop(request);
  const url = new URL(request.url);
  const days = parseCartReportingDays(url.searchParams.get("days"));
  const rawCartId = url.searchParams.get("cartId") || "all";
  const tabParam = url.searchParams.get("tab") === "test" ? "test" : "cart";

  const [templates, entitlements, shopCurr, icartMeta] = await Promise.all([
    scope.cartTemplates.list(),
    getShopEntitlements(scope),
    fetchShopCurrency(admin),
    scope.icartMeta.get(),
  ]);
  const cartId =
    rawCartId === "all" || templates.some((t) => t.id === rawCartId)
      ? rawCartId
      : "all";
  const knownDiscountCodes = icartMeta.triggeredDiscounts.map((d) => d.code);
  const [summary, orderAnalytics] = await Promise.all([
    scope.cartAnalytics.summary({ days, templateId: cartId }),
    fetchShopifyOrderAnalytics(admin, days, { templateId: cartId, knownDiscountCodes }),
  ]);

  const checkoutRate =
    summary.cartOpens > 0
      ? ((summary.checkoutClicks / summary.cartOpens) * 100).toFixed(2)
      : "0.00";

  return {
    summary,
    orderAnalytics,
    templates: templates.map((t) => ({ id: t.id, name: t.name, status: t.status })),
    checkoutRate,
    days,
    cartId,
    initialTab: tabParam as "cart" | "test",
    currencyCode: orderAnalytics.currencyCode || shopCurr.currencyCode,
    canAdvancedAnalytics: entitlements.can("feature.advanced_analytics"),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, scope, scopes, clearCachedSessions } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "request-orders-scope") {
    const days = parseCartReportingDays(String(formData.get("days") ?? "30"));
    if (scopes && typeof scopes.query === "function") {
      try {
        const detail = await scopes.query();
        if (detail.granted.includes("read_orders")) {
          if (typeof clearCachedSessions === "function") await clearCachedSessions();
          return redirect(`/app/analytics?days=${days}`);
        }
      } catch {
        // Proceed to request optional scope below
      }
    }
    if (scopes && typeof scopes.request === "function") {
      await scopes.request(["read_orders"]);
      return { ok: true, message: "Orders access approved. Click Sync Orders to refresh." };
    }
    return {
      warning: true,
      message: "Please approve Orders access in Shopify Admin and try again.",
    };
  }

  if (intent === "sync-orders") {
    const days = parseCartReportingDays(String(formData.get("days") ?? "7"));
    const icartMeta = await scope.icartMeta.get();
    const orderAnalytics = await fetchShopifyOrderAnalytics(admin, days, {
      knownDiscountCodes: icartMeta.triggeredDiscounts.map((d) => d.code),
    });
    if (orderAnalytics.status === "missing_scope") {
      if (scopes && typeof scopes.query === "function") {
        try {
          const detail = await scopes.query();
          if (detail.granted.includes("read_orders")) {
            if (typeof clearCachedSessions === "function") await clearCachedSessions();
            return redirect(`/app/analytics?days=${days}`);
          }
        } catch {
          // Ignore and ask merchant to grant access cleanly
        }
      }
      return {
        warning: true,
        message: "Click Allow Orders Access in the Shopify store orders card to connect orders.",
      };
    }
    if (orderAnalytics.status === "error") {
      return {
        error: orderAnalytics.error || "Could not fetch Shopify orders right now.",
      };
    }
    return {
      ok: true,
      message: `Synced ${orderAnalytics.totalOrders} Shopify store order(s) over the last ${days} days (${orderAnalytics.attributedOrders} attributed to Cartzen).`,
    };
  }

  if (intent === "record-test-event") {
    const rawType = String(formData.get("eventType") ?? "CART_OPEN");
    const allowed = [
      "CART_OPEN",
      "UPSELL_CLICK",
      "UPSELL_ADD",
      "REWARD_UNLOCK",
      "CHECKOUT_CLICK",
    ] as const;
    const eventType = allowed.includes(rawType as (typeof allowed)[number])
      ? (rawType as (typeof allowed)[number])
      : "CART_OPEN";
    const templateIdRaw = String(formData.get("templateId") ?? "").trim();
    const revenueDollars = Number.parseFloat(String(formData.get("revenueDollars") ?? "0")) || 0;
    const isAddon = String(formData.get("channel") ?? "upsell") === "addon";
    const created = await scope.cartAnalytics.recordEvent({
      templateId: templateIdRaw && templateIdRaw !== "all" ? templateIdRaw : null,
      eventType,
      upsellProductId:
        eventType === "UPSELL_ADD"
          ? isAddon
            ? "addon:test-priority-handling"
            : "upsell:test-item"
          : null,
      revenueCents:
        eventType === "UPSELL_ADD" ? Math.max(0, Math.round(revenueDollars * 100)) : 0,
    });
    return {
      ok: true,
      message: `Recorded ${created.eventType} test analytics event.`,
    };
  }

  return { error: "Unsupported analytics action." };
};

function buildChartPoints(
  values: number[],
  width: number,
  height: number,
  pad = 20,
  forcedMax?: number,
): { path: string; points: Array<{ x: number; y: number; value: number }>; maxVal: number } {
  const maxVal = Math.max(1, forcedMax ?? 1, ...values);
  const usableW = width - pad * 2;
  const usableH = height - pad * 2;
  if (values.length === 0) {
    return {
      path: `M ${pad} ${height - pad} L ${width - pad} ${height - pad}`,
      points: [],
      maxVal,
    };
  }
  const stepX = values.length > 1 ? usableW / (values.length - 1) : 0;
  const points = values.map((val, idx) => ({
    x: Math.round(pad + idx * stepX),
    y: Math.round(height - pad - (val / maxVal) * usableH),
    value: val,
  }));
  const path = points
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x} ${pt.y}`)
    .join(" ");
  return { path, points, maxVal };
}

export default function CartAnalyticsPage() {
  const {
    summary,
    orderAnalytics,
    templates,
    checkoutRate,
    days,
    cartId,
    initialTab,
    currencyCode,
    canAdvancedAnalytics,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const submit = useSubmit();
  const isBusy = navigation.state === "submitting";
  const [searchParams, setSearchParams] = useSearchParams();
  const [scopeBusy, setScopeBusy] = useState(false);

  async function handleGrantOrdersAccess() {
    setScopeBusy(true);
    try {
      const appBridgeScopes = window.shopify?.scopes;
      if (appBridgeScopes?.request) {
        const res = await appBridgeScopes.request(["read_orders"]);
        if (res?.result === "granted-all") {
          revalidator.revalidate();
          submit({ intent: "request-orders-scope", days: String(days) }, { method: "post" });
          return;
        }
      }
      submit({ intent: "request-orders-scope", days: String(days) }, { method: "post" });
    } catch {
      submit({ intent: "request-orders-scope", days: String(days) }, { method: "post" });
    } finally {
      setScopeBusy(false);
    }
  }

  const tab: "cart" | "test" =
    searchParams.has("tab")
      ? searchParams.get("tab") === "test"
        ? "test"
        : "cart"
      : initialTab;
  const [search, setSearch] = useState("");
  const [showAddons, setShowAddons] = useState(true);
  const [showUpsells, setShowUpsells] = useState(true);

  const selectedCartId = cartId;
  const range = `Last ${days} days`;

  const updateFilter = (patch: { days?: number; cartId?: string; tab?: "cart" | "test" }) => {
    const next = new URLSearchParams(searchParams);
    if (patch.days !== undefined) next.set("days", String(patch.days));
    if (patch.cartId !== undefined) {
      if (patch.cartId === "all") next.delete("cartId");
      else next.set("cartId", patch.cartId);
    }
    if (patch.tab !== undefined) next.set("tab", patch.tab);
    setSearchParams(next);
  };

  const filteredTemplates = templates.filter((t) =>
    t.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const liveTemplates = filteredTemplates.filter((t) => t.status === "ACTIVE");
  const draftTemplates = filteredTemplates.filter((t) => t.status !== "ACTIVE");
  const selectedName =
    selectedCartId === "all"
      ? "All carts"
      : templates.find((t) => t.id === selectedCartId)?.name ?? "All carts";

  const effectiveUpsellCents = Math.max(
    summary.upsellRevenueCents,
    orderAnalytics.cartzenUpsellRevenueCents,
  );
  const effectiveAddonsCents = Math.max(
    summary.addonsRevenueCents,
    orderAnalytics.cartzenAddonRevenueCents,
  );
  const visibleRevenueCents =
    (showUpsells ? effectiveUpsellCents : 0) +
    (showAddons ? effectiveAddonsCents : 0);

  const revenueSeries = summary.dailySeries.map((d, idx) => {
    const trackedCents =
      (showUpsells ? d.upsellRevenueCents : 0) +
      (showAddons ? d.addonsRevenueCents : 0);
    if (trackedCents > 0) return trackedCents;
    return orderAnalytics.dailyOrderSeries[idx]?.attributedRevenueCents ?? 0;
  });
  const opensSeries = summary.dailySeries.map((d) => d.cartOpens);
  const checkoutSeries = summary.dailySeries.map((d) => d.checkoutClicks);

  const revenueChart = buildChartPoints(revenueSeries, 600, 120, 18);
  const funnelMax = Math.max(1, ...opensSeries, ...checkoutSeries);
  const opensChart = buildChartPoints(opensSeries, 600, 110, 16, funnelMax);
  const checkoutChart = buildChartPoints(checkoutSeries, 600, 110, 16, funnelMax);
  const firstDateLabel = summary.dailySeries[0]?.date ?? "";
  const lastDateLabel = summary.dailySeries[summary.dailySeries.length - 1]?.date ?? "";
  const defaultTestTemplateId =
    selectedCartId !== "all"
      ? selectedCartId
      : (templates.find((t) => t.status === "ACTIVE")?.id ?? templates[0]?.id ?? "all");

  return (
    <s-page heading="Analytics" inlineSize="large">
      {actionData && "message" in actionData && actionData.message ? (
        <s-banner
          tone={"warning" in actionData && actionData.warning ? "warning" : "success"}
          heading={actionData.message}
        />
      ) : null}
      {actionData && "error" in actionData && actionData.error ? (
        <s-banner tone="critical" heading={actionData.error} />
      ) : null}

      <s-section accessibilityLabel="Analytics overview">
        <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
          <s-stack gap="small-100">
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-heading>{selectedName}</s-heading>
              <s-badge tone="neutral">{range}</s-badge>
            </s-stack>
            <s-text color="subdued">
              Track storefront cart drawer impressions, conversion rate, and attributed revenue.
            </s-text>
          </s-stack>
          <s-stack direction="inline" gap="small" alignItems="center">
            <div role="group" aria-label="Analytics mode">
              <s-stack direction="inline" gap="small-200">
                <s-button
                  variant={tab === "cart" ? "secondary" : "tertiary"}
                  onClick={() => updateFilter({ tab: "cart" })}
                >
                  Metrics
                </s-button>
                <s-button
                  variant={tab === "test" ? "secondary" : "tertiary"}
                  onClick={() => updateFilter({ tab: "test" })}
                >
                  Test events
                </s-button>
              </s-stack>
            </div>
            <div role="group" aria-label="Reporting window">
              <s-stack direction="inline" gap="small-200">
                {CART_REPORTING_WINDOWS.map((windowDays) => (
                  <s-button
                    key={windowDays}
                    variant={days === windowDays ? "secondary" : "tertiary"}
                    onClick={() => updateFilter({ days: windowDays })}
                  >
                    {windowDays} days
                  </s-button>
                ))}
              </s-stack>
            </div>
          </s-stack>
        </s-stack>
      </s-section>

      <div className="cartzen-polaris-sidebar-split">
        <s-section accessibilityLabel="Cart filter sidebar">
          <s-stack gap="small">
            <input
              type="search"
              className="cartzen-polaris-input"
              placeholder="Search carts..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <s-text color="subdued">Overall</s-text>
            <div className="cartzen-polaris-nav-list">
              <s-button
                variant={selectedCartId === "all" ? "secondary" : "tertiary"}
                onClick={() => updateFilter({ cartId: "all" })}
              >
                All carts
              </s-button>
            </div>

            {liveTemplates.length > 0 ? (
              <>
                <s-divider />
                <s-text color="subdued">Live carts</s-text>
                <div className="cartzen-polaris-nav-list">
                  {liveTemplates.map((t) => (
                    <s-button
                      key={t.id}
                      variant={selectedCartId === t.id ? "secondary" : "tertiary"}
                      onClick={() => updateFilter({ cartId: t.id })}
                    >
                      {t.name}
                    </s-button>
                  ))}
                </div>
              </>
            ) : null}

            {draftTemplates.length > 0 ? (
              <>
                <s-divider />
                <s-text color="subdued">Draft carts</s-text>
                <div className="cartzen-polaris-nav-list">
                  {draftTemplates.map((t) => (
                    <s-button
                      key={t.id}
                      variant={selectedCartId === t.id ? "secondary" : "tertiary"}
                      onClick={() => updateFilter({ cartId: t.id })}
                    >
                      {t.name}
                    </s-button>
                  ))}
                </div>
              </>
            ) : null}
          </s-stack>
        </s-section>

        <s-stack gap="base">
          {tab === "test" ? (
            <s-section accessibilityLabel="Test Analytics Event">
              <s-stack gap="base">
                <s-stack gap="small-100">
                  <s-heading>Cart event tracking &amp; attribution verification</s-heading>
                  <s-text color="subdued">
                    Record a verified analytics test event for the selected cart template and watch live funnel metrics update.
                  </s-text>
                </s-stack>
                <Form method="post">
                  <input type="hidden" name="intent" value="record-test-event" />
                  <s-stack gap="base">
                    <div className="cartzen-polaris-grid-4">
                      <label className="cartzen-polaris-field">
                        <span>Cart template</span>
                        <select
                          name="templateId"
                          defaultValue={defaultTestTemplateId}
                          key={defaultTestTemplateId}
                          className="cartzen-polaris-select"
                        >
                          {templates.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.status === "ACTIVE" ? "Live" : "Draft"})
                            </option>
                          ))}
                          <option value="all">Storefront general (no cart)</option>
                        </select>
                      </label>
                      <label className="cartzen-polaris-field">
                        <span>Event type</span>
                        <select name="eventType" className="cartzen-polaris-select">
                          <option value="CART_OPEN">CART_OPEN (Impression)</option>
                          <option value="UPSELL_CLICK">UPSELL_CLICK</option>
                          <option value="UPSELL_ADD">UPSELL_ADD (Revenue)</option>
                          <option value="REWARD_UNLOCK">REWARD_UNLOCK</option>
                          <option value="CHECKOUT_CLICK">CHECKOUT_CLICK (Conversion)</option>
                        </select>
                      </label>
                      <label className="cartzen-polaris-field">
                        <span>Channel (for UPSELL_ADD)</span>
                        <select name="channel" className="cartzen-polaris-select">
                          <option value="upsell">Upsell product</option>
                          <option value="addon">Priority add-on</option>
                        </select>
                      </label>
                      <label className="cartzen-polaris-field">
                        <span>Attributed revenue ({currencyCode})</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          name="revenueDollars"
                          defaultValue="19.99"
                          className="cartzen-polaris-input"
                        />
                      </label>
                    </div>
                    <div>
                      <s-button
                        type="submit"
                        variant="primary"
                        loading={isBusy || undefined}
                        disabled={isBusy || undefined}
                      >
                        Record test event
                      </s-button>
                    </div>
                  </s-stack>
                </Form>
              </s-stack>
            </s-section>
          ) : null}

          <s-section accessibilityLabel="KPI summary">
            <div className="cartzen-dashboard-metrics">
              <s-box padding="base" background="subdued" borderRadius="base">
                <dl>
                  <dt><s-text color="subdued">Attributed revenue</s-text></dt>
                  <dd className="cartzen-dashboard-metric-value">
                    {formatMoneyCents(visibleRevenueCents, currencyCode)}
                  </dd>
                </dl>
              </s-box>
              <s-box padding="base" background="subdued" borderRadius="base">
                <dl>
                  <dt><s-text color="subdued">Cart impressions</s-text></dt>
                  <dd className="cartzen-dashboard-metric-value">
                    {summary.cartOpens.toLocaleString("en-US")}
                  </dd>
                </dl>
              </s-box>
              <s-box padding="base" background="subdued" borderRadius="base">
                <dl>
                  <dt><s-text color="subdued">Checkout clicks</s-text></dt>
                  <dd className="cartzen-dashboard-metric-value">
                    {summary.checkoutClicks.toLocaleString("en-US")}
                  </dd>
                </dl>
              </s-box>
              <s-box padding="base" background="subdued" borderRadius="base">
                <dl>
                  <dt><s-text color="subdued">Conversion rate</s-text></dt>
                  <dd className="cartzen-dashboard-metric-value">{checkoutRate}%</dd>
                </dl>
              </s-box>
            </div>
          </s-section>

          <s-section accessibilityLabel="Attributed revenue trend">
            <s-stack gap="base">
              <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
                <s-stack gap="small-100">
                  <s-heading>Attributed revenue ({range})</s-heading>
                  <s-text color="subdued">
                    Toggle channels to filter daily revenue trend.
                  </s-text>
                </s-stack>
                <s-stack direction="inline" gap="small-200">
                  <s-button
                    variant={showAddons ? "secondary" : "tertiary"}
                    onClick={() => setShowAddons((v) => !v)}
                  >
                    Add-ons ({formatMoneyCents(effectiveAddonsCents, currencyCode)})
                  </s-button>
                  <s-button
                    variant={showUpsells ? "secondary" : "tertiary"}
                    onClick={() => setShowUpsells((v) => !v)}
                  >
                    Upsells ({formatMoneyCents(effectiveUpsellCents, currencyCode)})
                  </s-button>
                </s-stack>
              </s-stack>
              <svg viewBox="0 0 600 120" className="upcart-analytics-chart" aria-label="Daily revenue trend">
                <line x1="18" y1="18" x2="582" y2="18" stroke="#f0f0f0" />
                <line x1="18" y1="60" x2="582" y2="60" stroke="#f0f0f0" />
                <line x1="18" y1="102" x2="582" y2="102" stroke="#e5e5e5" />
                <path d={revenueChart.path} fill="none" stroke="#144227" strokeWidth="2.2" />
                {revenueChart.points.map((pt, idx) =>
                  pt.value > 0 ? (
                    <circle key={summary.dailySeries[idx]?.date ?? idx} cx={pt.x} cy={pt.y} r="3.5" fill="#144227">
                      <title>{`${summary.dailySeries[idx]?.date ?? ""}: ${formatMoneyCents(pt.value, currencyCode)}`}</title>
                    </circle>
                  ) : null,
                )}
              </svg>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11.5px", color: "#616161" }}>
                <span>{firstDateLabel}</span>
                <span>Peak day: {formatMoneyCents(Math.max(0, ...revenueSeries), currencyCode)}</span>
                <span>{lastDateLabel}</span>
              </div>
            </s-stack>
          </s-section>

          <s-section accessibilityLabel="Funnel conversion trend">
            <s-stack gap="base">
              <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
                <s-stack gap="small-100">
                  <s-heading>Impressions &amp; checkouts</s-heading>
                  <s-text color="subdued">Solid line: cart opens · Dashed line: checkout clicks</s-text>
                </s-stack>
                <s-stack direction="inline" gap="small-200">
                  <s-badge tone="neutral">Upsell clicks: {summary.upsellClicks}</s-badge>
                  <s-badge tone="neutral">Upsell adds: {summary.upsellAdds}</s-badge>
                  <s-badge tone="success">Rewards unlocked: {summary.rewardUnlocks}</s-badge>
                </s-stack>
              </s-stack>
              <svg viewBox="0 0 600 110" className="upcart-analytics-chart-sm" aria-label="Daily impressions and checkouts trend">
                <line x1="16" y1="16" x2="584" y2="16" stroke="#f0f0f0" />
                <line x1="16" y1="55" x2="584" y2="55" stroke="#f0f0f0" />
                <line x1="16" y1="94" x2="584" y2="94" stroke="#e5e5e5" />
                <path d={opensChart.path} fill="none" stroke="#144227" strokeWidth="2" />
                <path d={checkoutChart.path} fill="none" stroke="#737373" strokeWidth="1.75" strokeDasharray="4 4" />
                {opensChart.points.map((pt, idx) =>
                  pt.value > 0 ? (
                    <circle key={`o-${summary.dailySeries[idx]?.date ?? idx}`} cx={pt.x} cy={pt.y} r="3" fill="#144227">
                      <title>{`${summary.dailySeries[idx]?.date ?? ""}: ${pt.value} cart opens`}</title>
                    </circle>
                  ) : null,
                )}
                {checkoutChart.points.map((pt, idx) =>
                  pt.value > 0 ? (
                    <circle key={`c-${summary.dailySeries[idx]?.date ?? idx}`} cx={pt.x} cy={pt.y} r="3" fill="#737373">
                      <title>{`${summary.dailySeries[idx]?.date ?? ""}: ${pt.value} checkout clicks`}</title>
                    </circle>
                  ) : null,
                )}
              </svg>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11.5px", color: "#616161" }}>
                <span>{firstDateLabel}</span>
                <span>Scale max: {funnelMax.toLocaleString("en-US")} events/day</span>
                <span>{lastDateLabel}</span>
              </div>
            </s-stack>
          </s-section>

          <s-section accessibilityLabel="Shopify Store Orders">
            <s-stack gap="base">
              <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
                <s-stack gap="small-100">
                  <s-heading>Shopify store orders ({range})</s-heading>
                  <s-text color="subdued">
                    Live order totals and Cartzen attribution synced directly from Shopify Admin Orders.
                  </s-text>
                </s-stack>
                <s-stack direction="inline" gap="small" alignItems="center">
                  {orderAnalytics.status === "missing_scope" ? (
                    <s-button
                      variant="primary"
                      loading={scopeBusy || isBusy || undefined}
                      disabled={scopeBusy || isBusy || undefined}
                      onClick={() => void handleGrantOrdersAccess()}
                    >
                      Allow Orders Access
                    </s-button>
                  ) : null}
                  <Form method="post">
                    <input type="hidden" name="intent" value="sync-orders" />
                    <input type="hidden" name="days" value={days} />
                    <s-button
                      type="submit"
                      variant="secondary"
                      loading={isBusy || undefined}
                      disabled={isBusy || undefined}
                    >
                      Sync Orders
                    </s-button>
                  </Form>
                </s-stack>
              </s-stack>

              <div className="cartzen-dashboard-metrics">
                <s-box padding="base" background="subdued" borderRadius="base">
                  <dl>
                    <dt><s-text color="subdued">Store orders</s-text></dt>
                    <dd className="cartzen-dashboard-metric-value">
                      {orderAnalytics.totalOrders.toLocaleString("en-US")}
                    </dd>
                    <dd>
                      <s-text color="subdued">
                        {orderAnalytics.paidOrders} paid · {orderAnalytics.testOrders} test
                      </s-text>
                    </dd>
                  </dl>
                </s-box>
                <s-box padding="base" background="subdued" borderRadius="base">
                  <dl>
                    <dt><s-text color="subdued">Total store revenue</s-text></dt>
                    <dd className="cartzen-dashboard-metric-value">
                      {formatMoneyCents(orderAnalytics.storeRevenueCents, currencyCode)}
                    </dd>
                  </dl>
                </s-box>
                <s-box padding="base" background="subdued" borderRadius="base">
                  <dl>
                    <dt><s-text color="subdued">Cartzen attributed orders</s-text></dt>
                    <dd className="cartzen-dashboard-metric-value">
                      {orderAnalytics.attributedOrders.toLocaleString("en-US")}
                    </dd>
                  </dl>
                </s-box>
                <s-box padding="base" background="subdued" borderRadius="base">
                  <dl>
                    <dt><s-text color="subdued">Cartzen order revenue</s-text></dt>
                    <dd className="cartzen-dashboard-metric-value">
                      {formatMoneyCents(orderAnalytics.attributedRevenueCents, currencyCode)}
                    </dd>
                  </dl>
                </s-box>
              </div>

              {orderAnalytics.orders.length === 0 ? (
                <s-box background="subdued" borderRadius="base" padding="large">
                  <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
                    <s-text color="subdued">
                      {orderAnalytics.status === "missing_scope"
                        ? "Click Allow Orders Access above to connect Shopify Orders and view your live & test order revenue here."
                        : "No Shopify orders recorded in this date window yet."}
                    </s-text>
                  </s-stack>
                </s-box>
              ) : (
                <>
                  <div className="cartzen-polaris-table-wrap cartzen-polaris-desktop-only">
                    <table className="cartzen-polaris-table">
                      <thead>
                        <tr>
                          <th>Order</th>
                          <th>Payment</th>
                          <th>Source</th>
                          <th className="is-num">Items</th>
                          <th className="is-num">Total</th>
                          <th className="is-num">Placed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orderAnalytics.orders.map((ord) => (
                          <tr key={ord.id}>
                            <td>
                              <s-stack direction="inline" gap="small-100" alignItems="center">
                                <strong>{ord.name}</strong>
                                {ord.isTest ? <s-badge tone="neutral">Test</s-badge> : null}
                              </s-stack>
                            </td>
                            <td>
                              <s-badge tone={ord.financialStatus === "PAID" ? "success" : "neutral"}>
                                {ord.financialStatus}
                              </s-badge>
                            </td>
                            <td>
                              <s-badge tone={ord.attributedToCartzen ? "success" : "neutral"}>
                                {ord.attributedToCartzen ? "Cartzen Drawer" : "Store Order"}
                              </s-badge>
                            </td>
                            <td className="is-num">{ord.itemCount}</td>
                            <td className="is-num">
                              {formatMoneyCents(ord.totalCents, ord.currencyCode)}
                            </td>
                            <td className="is-num">
                              {new Date(ord.createdAt).toLocaleString("en-GB", { timeZone: "UTC" })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="cartzen-polaris-mobile-only">
                    {orderAnalytics.orders.map((ord) => (
                      <s-box key={ord.id} background="subdued" borderRadius="base" padding="base">
                        <s-stack gap="small-100">
                          <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                            <strong>{ord.name}</strong>
                            <s-text type="strong">
                              {formatMoneyCents(ord.totalCents, ord.currencyCode)}
                            </s-text>
                          </s-stack>
                          <s-stack direction="inline" gap="small-100" alignItems="center">
                            <s-badge tone={ord.financialStatus === "PAID" ? "success" : "neutral"}>
                              {ord.financialStatus}
                            </s-badge>
                            <s-badge tone={ord.attributedToCartzen ? "success" : "neutral"}>
                              {ord.attributedToCartzen ? "Cartzen Drawer" : "Store Order"}
                            </s-badge>
                            {ord.isTest ? <s-badge tone="neutral">Test</s-badge> : null}
                          </s-stack>
                        </s-stack>
                      </s-box>
                    ))}
                  </div>
                </>
              )}
            </s-stack>
          </s-section>

          {!canAdvancedAnalytics ? (
            <ProFeatureGate
              title="Event Attribution Log"
              requiredPlan="Growth"
              description="Upgrade in Settings to view per-event revenue attribution."
            />
          ) : (
            <s-section accessibilityLabel="Recent storefront cart events">
              <s-stack gap="base">
                <s-heading>Recent storefront cart events</s-heading>
                {summary.recentEvents.length === 0 ? (
                  <s-box background="subdued" borderRadius="base" padding="large">
                    <s-text color="subdued">No storefront cart events tracked yet.</s-text>
                  </s-box>
                ) : (
                  <>
                    <div className="cartzen-polaris-table-wrap cartzen-polaris-desktop-only">
                      <table className="cartzen-polaris-table">
                        <thead>
                          <tr>
                            <th>Event</th>
                            <th>Cart template</th>
                            <th className="is-num">Revenue</th>
                            <th className="is-num">When</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.recentEvents.map((ev) => (
                            <tr key={ev.id}>
                              <td>
                                <s-badge tone="success">{ev.eventType}</s-badge>
                              </td>
                              <td>{ev.template?.name ?? "Storefront"}</td>
                              <td className="is-num">
                                {ev.revenueCents > 0 ? formatMoneyCents(ev.revenueCents, currencyCode) : "—"}
                              </td>
                              <td className="is-num">
                                {new Date(ev.createdAt).toLocaleString("en-GB", { timeZone: "UTC" })}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="cartzen-polaris-mobile-only">
                      {summary.recentEvents.map((ev) => (
                        <s-box key={ev.id} background="subdued" borderRadius="base" padding="base">
                          <s-stack gap="small-100">
                            <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                              <s-badge tone="success">{ev.eventType}</s-badge>
                              <s-text type="strong">
                                {ev.revenueCents > 0 ? formatMoneyCents(ev.revenueCents, currencyCode) : "—"}
                              </s-text>
                            </s-stack>
                            <s-text color="subdued">
                              {ev.template?.name ?? "Storefront"} ·{" "}
                              {new Date(ev.createdAt).toLocaleString("en-GB", { timeZone: "UTC" })}
                            </s-text>
                          </s-stack>
                        </s-box>
                      ))}
                    </div>
                  </>
                )}
              </s-stack>
            </s-section>
          )}
        </s-stack>
      </div>

      <div className="cartzen-polaris-spacer" aria-hidden="true" />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
