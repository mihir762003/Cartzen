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
    <s-page heading="Analytics">
      <div className="cfg-stack">
        <div className="cfg-page-topbar">
          <div className="cfg-inline-actions">
            <s-button href="/app" variant="secondary">←</s-button>
            <h2 className="cfg-page-title">Analytics</h2>
          </div>
          <div className="cfg-inline-actions">
            <select className="icart-select" style={{ width: "auto" }} value={range} onChange={(e) => setRange(e.target.value)}>
              <option value="Last 30 days">Last 30 days</option>
              <option value="Last 7 days">Last 7 days</option>
            </select>
          </div>
        </div>

        <div className="upcart-analytics-grid">
          {/* LEFT SIDEBAR: Carts Filter (Screenshot 5) */}
          <aside className="cfg-card" style={{ justifyContent: "flex-start" }}>
            <div className="icart-seg-tabs is-2col">
              <button type="button" className={`icart-seg-tab ${tab === "cart" ? "is-active" : ""}`} onClick={() => setTab("cart")}>Cart</button>
              <button type="button" className={`icart-seg-tab ${tab === "test" ? "is-active" : ""}`} onClick={() => setTab("test")}>Test</button>
            </div>
            <input type="search" className="icart-input" placeholder="Search carts..." value={search} onChange={(e) => setSearch(e.target.value)} />

            <div className="upcart-nav-group">
              <div className="upcart-nav-heading">Overall</div>
              <button type="button" className={`upcart-nav-item ${selectedCartId === "all" ? "is-active" : ""}`} onClick={() => setSelectedCartId("all")}>
                All carts
              </button>
            </div>
            <div className="upcart-nav-group">
              <div className="upcart-nav-heading">Live carts</div>
              {liveTemplates.map((t) => (
                <button key={t.id} type="button" className={`upcart-nav-item ${selectedCartId === t.id ? "is-active" : ""}`} onClick={() => setSelectedCartId(t.id)}>
                  {t.name}
                </button>
              ))}
            </div>
            <div className="upcart-nav-group">
              <div className="upcart-nav-heading">Draft carts</div>
              {draftTemplates.map((t) => (
                <button key={t.id} type="button" className={`upcart-nav-item ${selectedCartId === t.id ? "is-active" : ""}`} onClick={() => setSelectedCartId(t.id)}>
                  {t.name}
                </button>
              ))}
            </div>
          </aside>

          {/* RIGHT ANALYTICS PANEL (Screenshot 5) */}
          <div className="cfg-stack">
            <h3 style={{ margin: 0, fontSize: "16px" }}>{selectedName}</h3>

            <div className="cfg-card">
              <div className="cfg-card-header">
                <div>
                  <div className="cfg-card-desc" style={{ margin: 0 }}>Revenue</div>
                  <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "4px" }}>
                    {formatMoneyCents(showUpsells ? summary.upsellRevenueCents : 0, currencyCode)}
                  </div>
                </div>
                <div className="cfg-inline-actions">
                  <button type="button" onClick={() => setShowAddons((v) => !v)} className={`cfg-pill ${showAddons ? "cfg-pill-pro" : "cfg-pill-muted"}`} style={{ cursor: "pointer", border: 0 }}>
                    Add-ons {showAddons ? "✓" : ""}
                  </button>
                  <button type="button" onClick={() => setShowUpsells((v) => !v)} className={`cfg-pill ${showUpsells ? "cfg-pill-pro" : "cfg-pill-muted"}`} style={{ cursor: "pointer", border: 0 }}>
                    Upsells {showUpsells ? "✓" : ""}
                  </button>
                  <button type="button" onClick={() => setShowSubs((v) => !v)} className={`cfg-pill ${showSubs ? "cfg-pill-success" : "cfg-pill-muted"}`} style={{ cursor: "pointer", border: 0 }}>
                    Subscriptions {showSubs ? "✓" : ""}
                  </button>
                </div>
              </div>
              <svg viewBox="0 0 600 120" style={{ width: "100%", height: "120px" }} aria-hidden="true">
                <line x1="20" y1="20" x2="580" y2="20" stroke="#f1f2f4" />
                <line x1="20" y1="60" x2="580" y2="60" stroke="#f1f2f4" />
                <line x1="20" y1="100" x2="580" y2="100" stroke="#e5e7eb" />
                <path d="M 20 100 L 140 94 L 260 88 L 380 92 L 500 72 L 580 68" fill="none" stroke="#008060" strokeWidth="2.5" />
              </svg>
            </div>

            <div className="icart-grid-2">
              <div className="cfg-card">
                <div className="cfg-card-desc" style={{ margin: 0 }}>Cart impressions</div>
                <div style={{ fontSize: "24px", fontWeight: 700 }}>{summary.cartOpens.toLocaleString()}</div>
              </div>
              <div className="cfg-card">
                <div className="cfg-card-desc" style={{ margin: 0 }}>Checkouts completed</div>
                <div style={{ fontSize: "24px", fontWeight: 700 }}>{summary.checkoutClicks.toLocaleString()}</div>
              </div>
            </div>

            <div className="cfg-card">
              <div className="cfg-card-header">
                <div>
                  <div className="cfg-card-desc" style={{ margin: 0 }}>Conversion rate</div>
                  <div style={{ fontSize: "24px", fontWeight: 700 }}>{checkoutRate}%</div>
                </div>
                <span className="cfg-pill cfg-pill-success">Rewards Unlocked: {summary.rewardUnlocks}</span>
              </div>
              <svg viewBox="0 0 600 110" style={{ width: "100%", height: "110px" }} aria-hidden="true">
                <path d="M 20 92 C 110 85, 160 65, 220 75 C 280 85, 330 28, 390 45 C 450 62, 510 38, 580 54" fill="none" stroke="#6366f1" strokeWidth="2.2" />
                <path d="M 20 95 C 120 88, 190 78, 260 62 C 330 46, 410 72, 580 48" fill="none" stroke="#0ea5e9" strokeWidth="2" />
              </svg>
            </div>

            {!canAdvancedAnalytics ? (
              <ProFeatureGate title="Event Attribution Log" requiredPlan="Growth" description="Upgrade in Settings to view per-event revenue attribution." />
            ) : (
              <div className="cfg-card">
                <h3 className="cfg-card-title">Recent Storefront Cart Events</h3>
                {summary.recentEvents.length === 0 ? (
                  <p className="cfg-card-desc">No storefront cart events tracked yet.</p>
                ) : (
                  <s-table>
                    <s-table-header-row>
                      <s-table-header>Event</s-table-header>
                      <s-table-header>Cart Template</s-table-header>
                      <s-table-header>Revenue</s-table-header>
                      <s-table-header>When</s-table-header>
                    </s-table-header-row>
                    <s-table-body>
                      {summary.recentEvents.map((ev) => (
                        <s-table-row key={ev.id}>
                          <s-table-cell><span className="cfg-pill cfg-pill-pro">{ev.eventType}</span></s-table-cell>
                          <s-table-cell>{ev.template?.name ?? "Storefront"}</s-table-cell>
                          <s-table-cell>{ev.revenueCents > 0 ? formatMoneyCents(ev.revenueCents, currencyCode) : "—"}</s-table-cell>
                          <s-table-cell>{new Date(ev.createdAt).toLocaleString()}</s-table-cell>
                        </s-table-row>
                      ))}
                    </s-table-body>
                  </s-table>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
