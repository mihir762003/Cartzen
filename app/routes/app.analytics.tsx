import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  Form,
  useActionData,
  useLoaderData,
  useNavigation,
  useSearchParams,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ProFeatureGate } from "../components/shared/ProFeatureGate";
import { getShopEntitlements } from "../modules/entitlements/entitlements.server";
import { CART_REPORTING_WINDOWS, formatMoneyCents, parseCartReportingDays } from "../modules/icart/shared";
import { fetchShopCurrency } from "../modules/products/shopify-products.server";
import { requireShop } from "../modules/shops/require-shop.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, scope } = await requireShop(request);
  const url = new URL(request.url);
  const days = parseCartReportingDays(url.searchParams.get("days"));
  const cartId = url.searchParams.get("cartId") || "all";
  const tabParam = url.searchParams.get("tab") === "test" ? "test" : "cart";

  const [summary, templates, entitlements, shopCurr] = await Promise.all([
    scope.cartAnalytics.summary({ days, templateId: cartId }),
    scope.cartTemplates.list(),
    getShopEntitlements(scope),
    fetchShopCurrency(admin),
  ]);

  const checkoutRate =
    summary.cartOpens > 0
      ? ((summary.checkoutClicks / summary.cartOpens) * 100).toFixed(2)
      : "0.00";

  return {
    summary,
    templates: templates.map((t) => ({ id: t.id, name: t.name, status: t.status })),
    checkoutRate,
    days,
    cartId,
    initialTab: tabParam as "cart" | "test",
    currencyCode: shopCurr.currencyCode,
    canAdvancedAnalytics: entitlements.can("feature.advanced_analytics"),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { scope } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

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

function buildLinePath(values: number[], width: number, height: number, pad = 20): string {
  if (values.length === 0) return `M ${pad} ${height - pad} L ${width - pad} ${height - pad}`;
  const maxVal = Math.max(1, ...values);
  const usableW = width - pad * 2;
  const usableH = height - pad * 2;
  const stepX = values.length > 1 ? usableW / (values.length - 1) : 0;
  return values
    .map((val, idx) => {
      const x = Math.round(pad + idx * stepX);
      const y = Math.round(height - pad - (val / maxVal) * usableH);
      return `${idx === 0 ? "M" : "L"} ${x} ${y}`;
    })
    .join(" ");
}

export default function CartAnalyticsPage() {
  const {
    summary,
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
  const isBusy = navigation.state === "submitting";
  const [searchParams, setSearchParams] = useSearchParams();

  const [tab, setTab] = useState<"cart" | "test">(initialTab);
  const [search, setSearch] = useState("");
  const [showAddons, setShowAddons] = useState(true);
  const [showUpsells, setShowUpsells] = useState(true);
  const [showSubs, setShowSubs] = useState(true);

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

  const visibleRevenueCents =
    (showUpsells ? summary.upsellRevenueCents : 0) +
    (showAddons ? summary.addonsRevenueCents : 0);

  const revenueSeries = summary.dailySeries.map(
    (d) =>
      (showUpsells ? d.upsellRevenueCents : 0) +
      (showAddons ? d.addonsRevenueCents : 0),
  );
  const opensSeries = summary.dailySeries.map((d) => d.cartOpens);
  const checkoutSeries = summary.dailySeries.map((d) => d.checkoutClicks);

  const revenuePath = buildLinePath(revenueSeries, 600, 120, 18);
  const opensPath = buildLinePath(opensSeries, 600, 110, 16);
  const checkoutPath = buildLinePath(checkoutSeries, 600, 110, 16);

  return (
    <div className="upcart-admin-shell">
      <main className="upcart-admin-main">
        {actionData && "message" in actionData && actionData.message ? (
          <s-banner tone="success" heading={actionData.message} />
        ) : null}
        {actionData && "error" in actionData && actionData.error ? (
          <s-banner tone="critical" heading={actionData.error} />
        ) : null}

        <header className="upcart-admin-header">
          <div>
            <h1 className="upcart-admin-h1">Analytics</h1>
            <p className="upcart-admin-sub">
              Track storefront cart drawer impressions, conversion rate, and attributed revenue.
            </p>
          </div>
          <div className="upcart-admin-header-actions">
            <div className="upcart-carts-select-wrap">
              <select
                aria-label="Reporting window"
                className="upcart-carts-select"
                value={days}
                onChange={(e) => updateFilter({ days: parseCartReportingDays(e.target.value) })}
              >
                {CART_REPORTING_WINDOWS.map((windowDays) => (
                  <option key={windowDays} value={windowDays}>Last {windowDays} days</option>
                ))}
              </select>
              <svg className="upcart-carts-select-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </div>
          </div>
        </header>

        <div className="upcart-analytics-layout">
          <aside className="upcart-analytics-sidebar">
            <div className="upcart-analytics-seg">
              <button
                type="button"
                className={`upcart-analytics-seg-btn ${tab === "cart" ? "is-active" : ""}`}
                onClick={() => {
                  setTab("cart");
                  updateFilter({ tab: "cart" });
                }}
              >
                Cart
              </button>
              <button
                type="button"
                className={`upcart-analytics-seg-btn ${tab === "test" ? "is-active" : ""}`}
                onClick={() => {
                  setTab("test");
                  updateFilter({ tab: "test" });
                }}
              >
                Test
              </button>
            </div>

            <input
              type="search"
              className="upcart-carts-input"
              placeholder="Search carts..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            <div className="upcart-analytics-nav-group">
              <div className="upcart-analytics-nav-label">Overall</div>
              <button
                type="button"
                className={`upcart-analytics-nav-item ${selectedCartId === "all" ? "is-active" : ""}`}
                onClick={() => updateFilter({ cartId: "all" })}
              >
                All carts
              </button>
            </div>

            {liveTemplates.length > 0 ? (
              <div className="upcart-analytics-nav-group">
                <div className="upcart-analytics-nav-label">Live carts</div>
                {liveTemplates.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`upcart-analytics-nav-item ${selectedCartId === t.id ? "is-active" : ""}`}
                    onClick={() => updateFilter({ cartId: t.id })}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            ) : null}

            {draftTemplates.length > 0 ? (
              <div className="upcart-analytics-nav-group">
                <div className="upcart-analytics-nav-label">Draft carts</div>
                {draftTemplates.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`upcart-analytics-nav-item ${selectedCartId === t.id ? "is-active" : ""}`}
                    onClick={() => updateFilter({ cartId: t.id })}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            ) : null}
          </aside>

          <div className="upcart-admin-stack">
            <h2 className="upcart-analytics-selected-title">
              {selectedName} · {range}
            </h2>

            {tab === "test" ? (
              <section className="upcart-admin-card">
                <h3 className="upcart-carts-section-title">Cart Event Tracking &amp; Attribution Verification</h3>
                <p className="upcart-admin-sub">
                  Record a verified analytics test event for the selected cart template and watch live funnel metrics update in SQLite.
                </p>
                <Form method="post" className="upcart-admin-stack" style={{ marginTop: "12px" }}>
                  <input type="hidden" name="intent" value="record-test-event" />
                  <input type="hidden" name="templateId" value={selectedCartId} />
                  <div className="upcart-admin-grid-2">
                    <label className="upcart-carts-field">
                      <span>Event Type</span>
                      <select name="eventType" className="upcart-carts-select upcart-carts-select--full">
                        <option value="CART_OPEN">CART_OPEN (Impression)</option>
                        <option value="UPSELL_CLICK">UPSELL_CLICK</option>
                        <option value="UPSELL_ADD">UPSELL_ADD (Revenue)</option>
                        <option value="REWARD_UNLOCK">REWARD_UNLOCK</option>
                        <option value="CHECKOUT_CLICK">CHECKOUT_CLICK (Conversion)</option>
                      </select>
                    </label>
                    <label className="upcart-carts-field">
                      <span>Channel (for UPSELL_ADD)</span>
                      <select name="channel" className="upcart-carts-select upcart-carts-select--full">
                        <option value="upsell">Upsell product</option>
                        <option value="addon">Priority add-on</option>
                      </select>
                    </label>
                  </div>
                  <div className="upcart-admin-grid-2">
                    <label className="upcart-carts-field">
                      <span>Attributed Revenue ({currencyCode})</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        name="revenueDollars"
                        defaultValue="19.99"
                        className="upcart-carts-input"
                      />
                    </label>
                    <div style={{ display: "flex", alignItems: "flex-end" }}>
                      <button type="submit" className="upcart-carts-btn-primary" disabled={isBusy}>
                        Record test event
                      </button>
                    </div>
                  </div>
                </Form>
              </section>
            ) : null}

            <section className="upcart-admin-card">
              <div className="upcart-analytics-card-head">
                <div>
                  <div className="upcart-home-kpi-label">Attributed Revenue ({range})</div>
                  <div className="upcart-analytics-big-num">
                    {formatMoneyCents(visibleRevenueCents, currencyCode)}
                  </div>
                </div>
                <div className="upcart-analytics-chip-row">
                  <button
                    type="button"
                    onClick={() => setShowAddons((v) => !v)}
                    className={`upcart-analytics-chip ${showAddons ? "is-active" : ""}`}
                  >
                    Add-ons ({formatMoneyCents(summary.addonsRevenueCents, currencyCode)}) {showAddons ? "✓" : ""}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowUpsells((v) => !v)}
                    className={`upcart-analytics-chip ${showUpsells ? "is-active" : ""}`}
                  >
                    Upsells ({formatMoneyCents(summary.upsellRevenueCents, currencyCode)}) {showUpsells ? "✓" : ""}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSubs((v) => !v)}
                    className={`upcart-analytics-chip ${showSubs ? "is-active" : ""}`}
                  >
                    Subscriptions {showSubs ? "✓" : ""}
                  </button>
                </div>
              </div>
              <svg viewBox="0 0 600 120" className="upcart-analytics-chart" aria-label="Daily revenue trend">
                <line x1="18" y1="18" x2="582" y2="18" stroke="#f0f0f0" />
                <line x1="18" y1="60" x2="582" y2="60" stroke="#f0f0f0" />
                <line x1="18" y1="102" x2="582" y2="102" stroke="#e5e5e5" />
                <path d={revenuePath} fill="none" stroke="#0a0a0a" strokeWidth="2.2" />
              </svg>
            </section>

            <div className="upcart-admin-grid-2">
              <section className="upcart-admin-card">
                <div className="upcart-home-kpi-label">Cart impressions</div>
                <div className="upcart-analytics-big-num">{summary.cartOpens.toLocaleString()}</div>
              </section>
              <section className="upcart-admin-card">
                <div className="upcart-home-kpi-label">Checkouts completed</div>
                <div className="upcart-analytics-big-num">{summary.checkoutClicks.toLocaleString()}</div>
              </section>
            </div>

            <section className="upcart-admin-card">
              <div className="upcart-analytics-card-head">
                <div>
                  <div className="upcart-home-kpi-label">Conversion rate</div>
                  <div className="upcart-analytics-big-num">{checkoutRate}%</div>
                </div>
                <span className="upcart-carts-pill upcart-carts-pill--active">
                  Rewards Unlocked: {summary.rewardUnlocks}
                </span>
              </div>
              <svg viewBox="0 0 600 110" className="upcart-analytics-chart-sm" aria-label="Daily impressions and checkouts trend">
                <path d={opensPath} fill="none" stroke="#0a0a0a" strokeWidth="2" />
                <path d={checkoutPath} fill="none" stroke="#737373" strokeWidth="1.75" strokeDasharray="4 4" />
              </svg>
            </section>

            {!canAdvancedAnalytics ? (
              <ProFeatureGate
                title="Event Attribution Log"
                requiredPlan="Growth"
                description="Upgrade in Settings to view per-event revenue attribution."
              />
            ) : (
              <section className="upcart-carts-section">
                <h3 className="upcart-carts-section-title">Recent Storefront Cart Events</h3>
                {summary.recentEvents.length === 0 ? (
                  <div className="upcart-carts-empty-card">
                    <span className="upcart-carts-empty-text">No storefront cart events tracked yet.</span>
                  </div>
                ) : (
                  <>
                    <div className="upcart-carts-table-card">
                      <table className="upcart-carts-table">
                        <thead>
                          <tr>
                            <th>Event</th>
                            <th>Cart Template</th>
                            <th className="upcart-carts-th-right">Revenue</th>
                            <th className="upcart-carts-th-right">When</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.recentEvents.map((ev) => (
                            <tr key={ev.id}>
                              <td>
                                <span className="upcart-carts-pill upcart-carts-pill--active">{ev.eventType}</span>
                              </td>
                              <td>
                                <span className="upcart-carts-row-title" style={{ cursor: "default", textDecoration: "none" }}>
                                  {ev.template?.name ?? "Storefront"}
                                </span>
                              </td>
                              <td className="upcart-carts-td-num">
                                {ev.revenueCents > 0 ? formatMoneyCents(ev.revenueCents, currencyCode) : "—"}
                              </td>
                              <td className="upcart-carts-td-num">
                                {new Date(ev.createdAt).toLocaleString("en-GB", { timeZone: "UTC" })}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="upcart-carts-mobile-list">
                      {summary.recentEvents.map((ev) => (
                        <div key={ev.id} className="upcart-carts-mobile-card">
                          <div className="upcart-carts-mobile-card-head">
                            <span className="upcart-carts-pill upcart-carts-pill--active">{ev.eventType}</span>
                            <span className="upcart-carts-td-num">
                              {ev.revenueCents > 0 ? formatMoneyCents(ev.revenueCents, currencyCode) : "—"}
                            </span>
                          </div>
                          <div className="upcart-carts-row-sub">
                            {ev.template?.name ?? "Storefront"} ·{" "}
                            {new Date(ev.createdAt).toLocaleString("en-GB", { timeZone: "UTC" })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
