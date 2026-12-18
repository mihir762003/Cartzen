import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { formatMoneyCents } from "../modules/icart/shared";
import {
  ensureUnifiedDiscountSynced,
  syncICartToStorefront,
} from "../modules/icart/sync-icart.server";
import { fetchShopCurrency } from "../modules/products/shopify-products.server";
import { requireShop } from "../modules/shops/require-shop.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  let syncWarning: string | null = null;
  try {
    const migration = await ensureUnifiedDiscountSynced(admin, scope, shop.shopifyGid ?? null);
    syncWarning = migration.warning ?? null;
  } catch {
    // Non-fatal
  }
  const [templates, summary, subscription, icartMeta, shopCurr] = await Promise.all([
    scope.cartTemplates.list(),
    scope.cartAnalytics.summary(),
    scope.subscription.get(),
    scope.icartMeta.get(),
    fetchShopCurrency(admin),
  ]);

  return {
    domain: shop.domain,
    currencyCode: shopCurr.currencyCode,
    templates,
    summary,
    planTier: subscription.planTier,
    triggeredCount: icartMeta.triggeredDiscounts.length,
    syncWarning,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "quick-create") {
    const created = await scope.cartTemplates.create({
      name: "Main Slide Cart Drawer",
      cartMode: "SLIDE_DRAWER",
      status: "ACTIVE",
      isDefault: true,
    });
    await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return redirect(`/app/carts/${created.id}`);
  }

  if (intent === "sync-all") {
    const sync = await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return {
      ok: sync.ok,
      warning: sync.warning ?? null,
      message: sync.ok
        ? `Published active carts and synced ${sync.syncedDiscounts} reward discount(s) to Shopify.`
        : `Published cart configuration with warning: ${sync.warning}`,
    };
  }

  return { error: "Unsupported dashboard action." };
};

export default function ICartDashboard() {
  const { currencyCode, templates, summary, triggeredCount, syncWarning } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isBusy = navigation.state === "submitting";
  const [range, setRange] = useState("Last 30 days");
  const [guideOpen, setGuideOpen] = useState(true);

  const liveCarts = templates.filter((t) => t.status === "ACTIVE");
  const primaryCartId = liveCarts[0]?.id ?? templates[0]?.id ?? null;

  const hasUpsell = templates.some((t) =>
    t.widgets.some((w) => w.widgetType === "PRODUCT_UPSELL" && w.enabled),
  );
  const hasRewards = templates.some((t) =>
    t.widgets.some((w) => w.widgetType === "PROGRESS_BAR" && w.enabled),
  );
  const hasTriggered = triggeredCount > 0 || templates.some((t) => t.discountSyncs.length > 0);
  const hasEmbed = templates.some((t) => Boolean(t.lastSyncedAt));
  const hasActive = liveCarts.length > 0;

  const setupTasks = [
    {
      title: "Add upsells",
      badge: hasUpsell ? "Completed" : "Recommended",
      done: hasUpsell,
      desc: "Boost your AOV by adding high-converting upsell offers inside your cart drawer.",
      cta: "Add upsells",
      href: primaryCartId ? `/app/carts/${primaryCartId}` : "/app/carts",
    },
    {
      title: "Add rewards",
      badge: hasRewards ? "Completed" : "Pending",
      done: hasRewards,
      desc: "Add a Tiered rewards bar to offer free shipping, percentage off, or auto free gifts.",
      cta: "Add rewards",
      href: primaryCartId ? `/app/carts/${primaryCartId}` : "/app/carts",
    },
    {
      title: "Add triggered rewards",
      badge: hasTriggered ? "Completed" : "Pending",
      done: hasTriggered,
      desc: "Create triggered discount rules that automatically reward shoppers meeting cart thresholds.",
      cta: "Add triggered rewards",
      href: "/app/offers",
    },
    {
      title: "App Embed Installation",
      badge: hasEmbed ? "Completed" : "Pending",
      done: hasEmbed,
      desc: "Sync and enable the Cartzen Slide Cart App Embed inside your Shopify theme settings.",
      cta: "Install app embed",
      href: "/app/settings",
    },
    {
      title: "Activate Cart Drawer",
      badge: hasActive ? "Completed" : "Pending",
      done: hasActive,
      desc: "Go to the cart editor and publish a live Slide Cart Drawer for your shoppers.",
      cta: "Activate Cart",
      href: "/app/carts",
    },
  ];
  const completedCount = setupTasks.filter((t) => t.done).length;
  const cvr =
    summary.cartOpens > 0
      ? `${((summary.checkoutClicks / summary.cartOpens) * 100).toFixed(2)}%`
      : "0.00%";

  return (
    <div className="upcart-home-shell">
      <main className="upcart-home-main">
        {actionData && "message" in actionData && actionData.message ? (
          <s-banner tone={actionData.warning ? "warning" : "success"} heading={actionData.message} />
        ) : null}
        {actionData && "error" in actionData && actionData.error ? (
          <s-banner tone="critical" heading={actionData.error} />
        ) : null}
        {syncWarning ? (
          <s-banner tone="warning" heading={`Discount sync notice: ${syncWarning}`} />
        ) : null}

        <header className="upcart-home-header">
          <div className="upcart-home-title-block">
            <div className="upcart-home-title-row">
              <h1 className="upcart-home-h1">Welcome to Cartzen</h1>
              <span className={`upcart-carts-pill ${hasActive ? "upcart-carts-pill--active" : "upcart-carts-pill--draft"}`}>
                <span className="upcart-carts-pill-dot" aria-hidden="true" />
                {hasActive ? "App embed active" : "Setup needed"}
              </span>
            </div>
            <p className="upcart-home-subtitle">
              Monitor live cart performance and complete your storefront setup.
            </p>
          </div>

          <div className="upcart-home-actions">
            <Link to="/app/settings" className="upcart-carts-btn-outline upcart-home-billing-btn">
              Plan &amp; billing
            </Link>
            <div className="upcart-carts-select-wrap upcart-home-range-select">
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
            <Link to="/app/carts" className="upcart-carts-btn-primary upcart-home-manage-btn">
              <span className="upcart-home-label-desktop">Manage all carts</span>
              <span className="upcart-home-label-mobile">Manage carts</span>
            </Link>
          </div>
        </header>

        <section className="upcart-carts-section">
          <div className="upcart-carts-section-head">
            <span className="upcart-carts-dot-active" aria-hidden="true" />
            <h2 className="upcart-carts-section-title">Live carts</h2>
          </div>

          <div className="upcart-home-kpi-grid">
            <div className="upcart-home-kpi-card">
              <div className="upcart-home-kpi-text">
                <div className="upcart-home-kpi-label">
                  <span className="upcart-home-label-desktop">Add-ons revenue</span>
                  <span className="upcart-home-label-mobile">Add-ons</span>
                </div>
                <div className="upcart-home-kpi-val">{formatMoneyCents(0, currencyCode)}</div>
              </div>
              <span className="upcart-home-sparkline" aria-hidden="true" />
            </div>

            <div className="upcart-home-kpi-card">
              <div className="upcart-home-kpi-text">
                <div className="upcart-home-kpi-label">
                  <span className="upcart-home-label-desktop">Upsell revenue</span>
                  <span className="upcart-home-label-mobile">Upsell</span>
                </div>
                <div className="upcart-home-kpi-val">
                  {formatMoneyCents(summary.upsellRevenueCents, currencyCode)}
                </div>
              </div>
              <span className="upcart-home-sparkline" aria-hidden="true" />
            </div>

            <div className="upcart-home-kpi-card">
              <div className="upcart-home-kpi-text">
                <div className="upcart-home-kpi-label">
                  <span className="upcart-home-label-desktop">Rewards unlocked</span>
                  <span className="upcart-home-label-mobile">Rewards</span>
                </div>
                <div className="upcart-home-kpi-val">{summary.rewardUnlocks}</div>
              </div>
              <span className="upcart-home-sparkline" aria-hidden="true" />
            </div>
          </div>

          {liveCarts.length === 0 ? (
            <div className="upcart-carts-empty-card">
              <div>
                <div className="upcart-home-empty-title">No live cart published yet</div>
                <div className="upcart-home-empty-desc">
                  Publish a Slide Cart Drawer so customers see your Cartzen experience.
                </div>
              </div>
              <Form method="post">
                <input type="hidden" name="intent" value="quick-create" />
                <input type="hidden" name="cartMode" value="SLIDE_DRAWER" />
                <button type="submit" className="upcart-carts-btn-primary" disabled={isBusy}>
                  + Create Live Slide Cart
                </button>
              </Form>
            </div>
          ) : (
            <>
              <div className="upcart-carts-table-card">
                <table className="upcart-carts-table">
                  <thead>
                    <tr>
                      <th>Cart name</th>
                      <th>Status</th>
                      <th className="upcart-carts-th-right">Impressions</th>
                      <th className="upcart-carts-th-right">Cart conversion rate (%)</th>
                      <th className="upcart-carts-th-right">Added revenue ({currencyCode})</th>
                      <th className="upcart-carts-th-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liveCarts.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <Link to={`/app/carts/${c.id}`} className="upcart-carts-row-title">
                            {c.name}
                          </Link>
                          <div className="upcart-carts-row-sub">
                            Last edited:{" "}
                            {new Date(c.updatedAt).toLocaleDateString("en-GB", { timeZone: "UTC" })}
                          </div>
                        </td>
                        <td>
                          <span className="upcart-carts-pill upcart-carts-pill--active">
                            <span className="upcart-carts-pill-dot" aria-hidden="true" />
                            Live
                          </span>
                        </td>
                        <td className="upcart-carts-td-num">{summary.cartOpens}</td>
                        <td className="upcart-carts-td-num">{cvr}</td>
                        <td className="upcart-carts-td-num">
                          {formatMoneyCents(summary.upsellRevenueCents, currencyCode)}
                        </td>
                        <td>
                          <div className="upcart-carts-row-actions">
                            <Link to={`/app/carts/${c.id}`} className="upcart-carts-btn-outline">
                              Edit cart
                            </Link>
                            <Link to={`/app/carts/${c.id}`} className="upcart-carts-btn-outline">
                              Preview
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="upcart-carts-mobile-list">
                {liveCarts.map((c) => (
                  <div key={c.id} className="upcart-carts-mobile-card">
                    <div className="upcart-carts-mobile-card-head">
                      <div className="upcart-carts-mobile-card-title-wrap">
                        <Link to={`/app/carts/${c.id}`} className="upcart-carts-row-title">
                          {c.name}
                        </Link>
                        <div className="upcart-carts-row-sub">
                          Last edited:{" "}
                          {new Date(c.updatedAt).toLocaleDateString("en-GB", { timeZone: "UTC" })}
                        </div>
                      </div>
                      <span className="upcart-carts-pill upcart-carts-pill--active">
                        <span className="upcart-carts-pill-dot" aria-hidden="true" />
                        Live
                      </span>
                    </div>

                    <div className="upcart-carts-mobile-metrics">
                      <div>
                        <div className="upcart-carts-metric-label">Impressions</div>
                        <div className="upcart-carts-metric-value">{summary.cartOpens}</div>
                      </div>
                      <div>
                        <div className="upcart-carts-metric-label">Conv. rate</div>
                        <div className="upcart-carts-metric-value">{cvr}</div>
                      </div>
                      <div className="upcart-carts-metric-col-right">
                        <div className="upcart-carts-metric-label">Revenue</div>
                        <div className="upcart-carts-metric-value">
                          {formatMoneyCents(summary.upsellRevenueCents, currencyCode)}
                        </div>
                      </div>
                    </div>

                    <div className="upcart-home-mobile-actions">
                      <Link to={`/app/carts/${c.id}`} className="upcart-carts-btn-outline upcart-home-mobile-action-btn">
                        Edit cart
                      </Link>
                      <Link to={`/app/carts/${c.id}`} className="upcart-carts-btn-outline upcart-home-mobile-action-btn">
                        Preview
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        <section className="upcart-home-guide-card">
          <div className={`upcart-home-guide-head ${guideOpen ? "is-open" : ""}`}>
            <div className="upcart-home-guide-title-group">
              <h2 className="upcart-carts-section-title">Setup guide</h2>
              <span className="upcart-home-guide-count">{completedCount} of 5 tasks complete</span>
            </div>

            <div className="upcart-home-guide-progress-wrap">
              <div className="upcart-home-progress-track" aria-hidden="true">
                <div
                  className="upcart-home-progress-fill"
                  style={{ width: `${Math.round((completedCount / 5) * 100)}%` }}
                />
              </div>
              <button
                type="button"
                className="upcart-home-guide-toggle"
                aria-label={guideOpen ? "Collapse setup guide" : "Expand setup guide"}
                aria-expanded={guideOpen}
                onClick={() => setGuideOpen((v) => !v)}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {guideOpen ? <path d="m18 15-6-6-6 6" /> : <path d="m6 9 6 6 6-6" />}
                </svg>
              </button>
            </div>
          </div>

          {guideOpen ? (
            <div className="upcart-home-guide-list">
              {setupTasks.map((task) => (
                <div key={task.title} className="upcart-home-task-row">
                  <div className="upcart-home-task-main">
                    <div className="upcart-home-task-head">
                      <Link to={task.href} className="upcart-home-task-title">
                        {task.title}
                      </Link>
                      <span
                        className={`upcart-home-task-badge ${
                          task.done ? "upcart-home-task-badge--done" : "upcart-home-task-badge--todo"
                        }`}
                      >
                        {task.badge}
                      </span>
                    </div>
                    <p className="upcart-home-task-desc">{task.desc}</p>
                  </div>
                  <Link to={task.href} className="upcart-carts-btn-outline upcart-home-task-cta">
                    {task.cta}
                  </Link>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
