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
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { CartzenLogo } from "../components/shared/CartzenLogo";
import {
  CART_MODE_LABELS,
  formatMoneyCents,
  type CartModeValue,
} from "../modules/icart/shared";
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
    const mode = String(formData.get("cartMode") ?? "SLIDE_DRAWER") as CartModeValue;
    const label = CART_MODE_LABELS[mode] ?? "Slide Cart Drawer";
    const created = await scope.cartTemplates.create({
      name: `Main ${label}`,
      cartMode: mode,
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
    <s-page heading="Cartzen Cart Drawer">
      <div className="cfg-stack">
        {actionData && "message" in actionData && actionData.message ? (
          <s-banner tone={actionData.warning ? "warning" : "success"} heading={actionData.message} />
        ) : null}
        {actionData && "error" in actionData && actionData.error ? (
          <s-banner tone="critical" heading={actionData.error} />
        ) : null}
        {syncWarning ? (
          <s-banner tone="warning" heading={`Discount sync notice: ${syncWarning}`} />
        ) : null}

        {/* TOP HEADER */}
        <div className="cfg-page-topbar">
          <div className="cfg-inline-actions" style={{ gap: "10px" }}>
            <CartzenLogo size={34} />
            <h2 className="cfg-page-title" style={{ fontSize: "20px" }}>Welcome to Cartzen</h2>
            <span className={`cfg-pill ${hasActive ? "cfg-pill-success" : "cfg-pill-muted"}`}>
              {hasActive ? "App embed active" : "Setup needed"}
            </span>
          </div>
          <div className="cfg-inline-actions">
            <s-button href="/app/settings" variant="secondary">Plan &amp; billing</s-button>
            <select
              className="icart-select"
              style={{ width: "auto" }}
              value={range}
              onChange={(e) => setRange(e.target.value)}
            >
              <option value="Last 30 days">Last 30 days</option>
              <option value="Last 7 days">Last 7 days</option>
            </select>
            <s-button href="/app/carts" variant="primary">Manage all carts</s-button>
          </div>
        </div>

        {/* LIVE CARTS + 3 SPARK KPI CARDS (Screenshot 1) */}
        <div className="upcart-section-head">
          <span className="upcart-dot-live" />
          <strong>Live carts</strong>
        </div>

        <div className="upcart-kpi-row">
          <div className="cfg-card upcart-spark-card">
            <div>
              <div className="cfg-card-desc" style={{ margin: 0 }}>Add-ons revenue</div>
              <div style={{ fontSize: "18px", fontWeight: 700, marginTop: "4px" }}>
                {formatMoneyCents(0, currencyCode)}
              </div>
            </div>
            <div className="upcart-spark-bar" />
          </div>
          <div className="cfg-card upcart-spark-card">
            <div>
              <div className="cfg-card-desc" style={{ margin: 0 }}>Upsell revenue</div>
              <div style={{ fontSize: "18px", fontWeight: 700, marginTop: "4px" }}>
                {formatMoneyCents(summary.upsellRevenueCents, currencyCode)}
              </div>
            </div>
            <div className="upcart-spark-bar" />
          </div>
          <div className="cfg-card upcart-spark-card">
            <div>
              <div className="cfg-card-desc" style={{ margin: 0 }}>Rewards unlocked</div>
              <div style={{ fontSize: "18px", fontWeight: 700, marginTop: "4px" }}>
                {summary.rewardUnlocks}
              </div>
            </div>
            <div className="upcart-spark-bar" />
          </div>
        </div>

        <div className="cfg-card" style={{ padding: 0, overflow: "hidden" }}>
          {liveCarts.length === 0 ? (
            <div style={{ padding: "18px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
              <div>
                <strong>No live cart published yet</strong>
                <p className="cfg-card-desc">Publish a Slide Cart Drawer so customers see your Cartzen experience.</p>
              </div>
              <Form method="post">
                <input type="hidden" name="intent" value="quick-create" />
                <input type="hidden" name="cartMode" value="SLIDE_DRAWER" />
                <s-button type="submit" variant="primary" disabled={isBusy}>+ Create Live Slide Cart</s-button>
              </Form>
            </div>
          ) : (
            <s-table>
              <s-table-header-row>
                <s-table-header>Cart name</s-table-header>
                <s-table-header>Status</s-table-header>
                <s-table-header>Impressions</s-table-header>
                <s-table-header>Cart conversion rate (%)</s-table-header>
                <s-table-header>Added revenue ({currencyCode})</s-table-header>
                <s-table-header>Actions</s-table-header>
              </s-table-header-row>
              <s-table-body>
                {liveCarts.map((c) => (
                  <s-table-row key={c.id}>
                    <s-table-cell>
                      <strong>{c.name}</strong>
                      <div style={{ fontSize: "11px", color: "#6b7280" }}>
                        Last edited: {new Date(c.updatedAt).toLocaleDateString()}
                      </div>
                    </s-table-cell>
                    <s-table-cell><span className="cfg-pill cfg-pill-success">Live</span></s-table-cell>
                    <s-table-cell>{summary.cartOpens}</s-table-cell>
                    <s-table-cell>{cvr}</s-table-cell>
                    <s-table-cell>{formatMoneyCents(summary.upsellRevenueCents, currencyCode)}</s-table-cell>
                    <s-table-cell>
                      <div className="cfg-inline-actions">
                        <s-button href={`/app/carts/${c.id}`} variant="secondary">Edit cart</s-button>
                        <s-button href={`/app/carts/${c.id}`} variant="secondary">Preview</s-button>
                      </div>
                    </s-table-cell>
                  </s-table-row>
                ))}
              </s-table-body>
            </s-table>
          )}
        </div>

        {/* SETUP GUIDE (Screenshot 1) */}
        <div className="cfg-card">
          <div className="cfg-card-header">
            <div className="cfg-inline-actions">
              <strong style={{ fontSize: "14px" }}>Setup guide</strong>
              <span className="cfg-card-desc" style={{ margin: 0 }}>{completedCount} of 5 tasks complete</span>
            </div>
            <div className="cfg-inline-actions">
              <div style={{ width: "120px", height: "6px", borderRadius: "999px", background: "#e5e7eb", overflow: "hidden" }}>
                <div style={{ width: `${Math.round((completedCount / 5) * 100)}%`, height: "100%", background: "#008060" }} />
              </div>
              <button type="button" className="icart-icon-btn" onClick={() => setGuideOpen((v) => !v)}>
                {guideOpen ? "▲" : "▼"}
              </button>
            </div>
          </div>

          {guideOpen ? (
            <div style={{ display: "flex", flexDirection: "column" }}>
              {setupTasks.map((task, idx) => (
                <div
                  key={task.title}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "14px",
                    padding: "12px 4px",
                    borderTop: idx > 0 ? "1px solid #f1f2f4" : "none",
                  }}
                >
                  <div>
                    <div className="cfg-inline-actions">
                      <strong style={{ fontSize: "13px" }}>{task.title}</strong>
                      <span className={`cfg-pill ${task.done ? "cfg-pill-success" : "cfg-pill-pro"}`}>
                        {task.badge}
                      </span>
                    </div>
                    <p className="cfg-card-desc">{task.desc}</p>
                  </div>
                  <s-button href={task.href} variant="secondary">{task.cta}</s-button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
