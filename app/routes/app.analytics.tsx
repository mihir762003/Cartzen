import { useState } from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ProFeatureGate } from "../components/shared/ProFeatureGate";
import { getShopEntitlements } from "../modules/entitlements/entitlements.server";
import { formatMoneyCents } from "../modules/icart/shared";
import { fetchShopCurrency } from "../modules/products/shopify-products.server";
import { requireShop } from "../modules/shops/require-shop.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, scope } = await requireShop(request);
  const [summary, templates, entitlements, shopCurr] = await Promise.all([
    scope.cartAnalytics.summary(),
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
    currencyCode: shopCurr.currencyCode,
    canAdvancedAnalytics: entitlements.can("feature.advanced_analytics"),
  };
};

export default function CartAnalyticsPage() {
  const { summary, templates, checkoutRate, currencyCode, canAdvancedAnalytics } =
    useLoaderData<typeof loader>();

  const [tab, setTab] = useState<"cart" | "test">("cart");
  const [search, setSearch] = useState("");
  const [selectedCartId, setSelectedCartId] = useState<string>("all");
  const [range, setRange] = useState("Last 30 days");
  const [showAddons, setShowAddons] = useState(true);
  const [showUpsells, setShowUpsells] = useState(true);
  const [showSubs, setShowSubs] = useState(true);

  const filteredTemplates = templates.filter((t) =>
    t.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const liveTemplates = filteredTemplates.filter((t) => t.status === "ACTIVE");
  const draftTemplates = filteredTemplates.filter((t) => t.status !== "ACTIVE");
  const selectedName =
    selectedCartId === "all"
      ? "All carts"
      : templates.find((t) => t.id === selectedCartId)?.name ?? "All carts";

  return (
    <div className="upcart-admin-shell">
      <main className="upcart-admin-main">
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
                value={range}
                onChange={(e) => setRange(e.target.value)}
              >
                <option value="Last 30 days">Last 30 days</option>
                <option value="Last 7 days">Last 7 days</option>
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
                onClick={() => setTab("cart")}
              >
                Cart
              </button>
              <button
                type="button"
                className={`upcart-analytics-seg-btn ${tab === "test" ? "is-active" : ""}`}
                onClick={() => setTab("test")}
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
                onClick={() => setSelectedCartId("all")}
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
                    onClick={() => setSelectedCartId(t.id)}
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
                    onClick={() => setSelectedCartId(t.id)}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            ) : null}
          </aside>

          <div className="upcart-admin-stack">
            <h2 className="upcart-analytics-selected-title">{selectedName}</h2>

            <section className="upcart-admin-card">
              <div className="upcart-analytics-card-head">
                <div>
                  <div className="upcart-home-kpi-label">Revenue</div>
                  <div className="upcart-analytics-big-num">
                    {formatMoneyCents(showUpsells ? summary.upsellRevenueCents : 0, currencyCode)}
                  </div>
                </div>
                <div className="upcart-analytics-chip-row">
                  <button
                    type="button"
                    onClick={() => setShowAddons((v) => !v)}
                    className={`upcart-analytics-chip ${showAddons ? "is-active" : ""}`}
                  >
                    Add-ons {showAddons ? "✓" : ""}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowUpsells((v) => !v)}
                    className={`upcart-analytics-chip ${showUpsells ? "is-active" : ""}`}
                  >
                    Upsells {showUpsells ? "✓" : ""}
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
              <svg viewBox="0 0 600 120" className="upcart-analytics-chart" aria-hidden="true">
                <line x1="20" y1="20" x2="580" y2="20" stroke="#f0f0f0" />
                <line x1="20" y1="60" x2="580" y2="60" stroke="#f0f0f0" />
                <line x1="20" y1="100" x2="580" y2="100" stroke="#e5e5e5" />
                <path d="M 20 100 L 140 94 L 260 88 L 380 92 L 500 72 L 580 68" fill="none" stroke="#0a0a0a" strokeWidth="2.2" />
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
              <svg viewBox="0 0 600 110" className="upcart-analytics-chart-sm" aria-hidden="true">
                <path d="M 20 92 C 110 85, 160 65, 220 75 C 280 85, 330 28, 390 45 C 450 62, 510 38, 580 54" fill="none" stroke="#0a0a0a" strokeWidth="2" />
                <path d="M 20 95 C 120 88, 190 78, 260 62 C 330 46, 410 72, 580 48" fill="none" stroke="#737373" strokeWidth="1.75" strokeDasharray="4 4" />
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
