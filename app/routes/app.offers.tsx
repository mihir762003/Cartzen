import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, Link, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { checkTriggeredDiscountLimit } from "../modules/billing/billing.server";
import {
  formatMoneyCents,
  resolveTriggeredDiscountMethod,
  type ProgressBarWidgetConfig,
  type StoreTriggeredDiscount,
} from "../modules/icart/shared";
import {
  deleteICartAutomaticDiscounts,
  deleteTriggeredDiscountRule,
  ensureUnifiedDiscountSynced,
  syncICartToStorefront,
  toggleTriggeredDiscountRule,
} from "../modules/icart/sync-icart.server";
import { moneyToCents } from "../modules/icart/validation.server";
import { fetchShopCurrency } from "../modules/products/shopify-products.server";
import { requireShop } from "../modules/shops/require-shop.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  try {
    await ensureUnifiedDiscountSynced(admin, scope, shop.shopifyGid ?? null);
  } catch {
    // Non-fatal
  }
  const [templates, shopCurr, icartMeta] = await Promise.all([
    scope.cartTemplates.list(),
    fetchShopCurrency(admin),
    scope.icartMeta.get(),
  ]);
  return { templates, currencyCode: shopCurr.currencyCode, icartMeta };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "sync-offers") {
    const sync = await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return {
      ok: sync.ok,
      message: sync.ok
        ? `Synced ${sync.syncedDiscounts} Shopify automatic discount offer(s).`
        : `Sync note: ${sync.warning}`,
    };
  }

  if (intent === "create-discount") {
    const quota = await checkTriggeredDiscountLimit(scope);
    if (!quota.allowed) {
      return Response.json({ error: quota.reason }, { status: 403 });
    }
    const code = String(formData.get("code") ?? "").trim().toUpperCase();
    const title = String(formData.get("title") ?? "").trim() || code;
    const rewardType = String(formData.get("rewardType") ?? "PERCENTAGE") as StoreTriggeredDiscount["rewardType"];
    const rawMethod = String(formData.get("applicationMethod") ?? "CODE");
    const applicationMethod: "CODE" | "AUTOMATIC" =
      rewardType === "FREE_GIFT" || rawMethod === "AUTOMATIC" ? "AUTOMATIC" : "CODE";
    const triggerMinCents = moneyToCents(String(formData.get("triggerMin") ?? "75"));
    const rawVal = Number.parseFloat(String(formData.get("rewardValue") ?? "10")) || 10;
    const rewardValue =
      rewardType === "FIXED_AMOUNT"
        ? Math.max(100, Math.round(rawVal * 100))
        : rewardType === "PERCENTAGE"
          ? Math.max(1, Math.min(95, Math.round(rawVal)))
          : 0;
    if (!code) return { error: "Discount name / code is required." };

    const meta = await scope.icartMeta.get();
    const nextDiscount: StoreTriggeredDiscount = {
      id: `disc-${Date.now().toString(36)}`,
      code,
      title,
      status: String(formData.get("status") ?? "ACTIVE") === "ACTIVE" ? "ACTIVE" : "DRAFT",
      applicationMethod,
      triggerMinCents,
      rewardType,
      rewardValue,
    };
    await scope.icartMeta.update({
      triggeredDiscounts: [nextDiscount, ...meta.triggeredDiscounts],
    });
    const sync = await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    if (!sync.ok && sync.warning) {
      return { ok: true, message: `Created "${code}", Shopify sync note: ${sync.warning}` };
    }
    return {
      ok: true,
      message:
        nextDiscount.status === "ACTIVE"
          ? `Created & synced ${applicationMethod === "CODE" ? "Shopify discount code" : "automatic rule"} "${code}".`
          : `Created draft discount "${code}".`,
    };
  }

  if (intent === "toggle-discount") {
    const id = String(formData.get("id") ?? "");
    const res = await toggleTriggeredDiscountRule(admin, scope, shop.shopifyGid ?? null, id);
    return {
      ok: res.ok,
      message: res.warning
        ? `Discount ${res.status === "DRAFT" ? "moved to Draft" : "activated"} (${res.warning}).`
        : `Discount ${res.status === "DRAFT" ? "moved to Draft & deactivated in Shopify" : "activated & synced to Shopify"}.`,
    };
  }

  if (intent === "delete-discount") {
    const id = String(formData.get("id") ?? "");
    await deleteTriggeredDiscountRule(admin, scope, shop.shopifyGid ?? null, id);
    return { ok: true, message: "Discount deleted from Cartzen and Shopify." };
  }

  if (intent === "save-combinations") {
    await scope.icartMeta.update({
      discountCombinations: {
        productDiscounts: formData.get("productDiscounts") === "on",
        orderDiscounts: formData.get("orderDiscounts") === "on",
        shippingDiscounts: formData.get("shippingDiscounts") === "on",
      },
    });
    const sync = await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return {
      ok: sync.ok,
      message: "Discount combinations updated & synced.",
    };
  }

  if (intent === "toggle-widget") {
    const templateId = String(formData.get("templateId") ?? "");
    const widgetId = String(formData.get("widgetId") ?? "");
    const nextEnabled = String(formData.get("nextEnabled") ?? "") === "true";
    const tmpl = templateId ? await scope.cartTemplates.find(templateId) : null;
    const widget = tmpl?.widgets.find((w) => w.id === widgetId);
    if (!tmpl || !widget) return { error: "Reward widget not found." };
    await scope.cartWidgets.update(widgetId, { enabled: nextEnabled });
    if (tmpl.status === "ACTIVE") await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, message: `${widget.title} is now ${nextEnabled ? "Live" : "Draft"}.` };
  }

  if (intent === "delete-tier") {
    const templateId = String(formData.get("templateId") ?? "");
    const widgetId = String(formData.get("widgetId") ?? "");
    const tierId = String(formData.get("tierId") ?? "");
    const tmpl = templateId ? await scope.cartTemplates.find(templateId) : null;
    const widget = tmpl?.widgets.find((w) => w.id === widgetId);
    if (!tmpl || !widget) return { error: "Reward widget not found." };
    const cfg = (widget.configJson ?? {}) as Partial<ProgressBarWidgetConfig>;
    const existingTiers = Array.isArray(cfg.tiers) ? cfg.tiers : [];
    const targetTier = existingTiers.find((t) => t.id === tierId);
    if (!targetTier) return { error: "Reward tier not found." };

    await scope.cartWidgets.update(widgetId, {
      configJson: { ...cfg, tiers: existingTiers.filter((t) => t.id !== tierId) },
    });
    const discountSync = tmpl.discountSyncs.find((s) => s.widgetId === widgetId && s.tierId === tierId);
    if (discountSync?.shopifyDiscountId) await deleteICartAutomaticDiscounts(admin, [discountSync.shopifyDiscountId]);
    if (discountSync) await scope.cartDiscounts.removeById(discountSync.id);
    if (tmpl.status === "ACTIVE") await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, message: `Deleted reward tier "${targetTier.title}".` };
  }

  return { error: "Unsupported discounts action." };
};

export default function OffersAndDiscountsPage() {
  const { templates, currencyCode, icartMeta } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isBusy = navigation.state === "submitting";
  const [showCreate, setShowCreate] = useState(false);

  const tierRows = templates.flatMap((tmpl) =>
    tmpl.widgets
      .filter((w) => w.widgetType === "PROGRESS_BAR")
      .flatMap((w) => {
        const cfg = (w.configJson ?? {}) as Partial<ProgressBarWidgetConfig>;
        return (cfg.tiers ?? []).map((tier) => ({
          kind: "tier" as const,
          id: `${w.id}:${tier.id}`,
          templateId: tmpl.id,
          templateName: tmpl.name,
          isLive: tmpl.status === "ACTIVE" && w.enabled,
          widgetId: w.id,
          widgetEnabled: w.enabled,
          tierId: tier.id,
          code: tier.title,
          subtitle: tmpl.name,
          triggerLabel:
            tier.thresholdType === "QUANTITY"
              ? `${tier.thresholdValue}+ items`
              : `Cart total (${formatMoneyCents(tier.thresholdValue, currencyCode)}+)`,
          rewardLabel:
            tier.rewardType === "FREE_SHIPPING"
              ? "Free shipping"
              : tier.rewardType === "FREE_GIFT"
                ? `Free gift${tier.giftTitle ? `: ${tier.giftTitle}` : ""}`
                : tier.rewardType === "PERCENTAGE"
                  ? `${tier.discountValue}% cart discount`
                  : `${formatMoneyCents(tier.discountValue, currencyCode)} off`,
        }));
      }),
  );

  const triggeredRows = icartMeta.triggeredDiscounts.map((d) => {
    const method = resolveTriggeredDiscountMethod(d);
    const methodText =
      method === "CODE"
        ? d.shopifyDiscountId
          ? "Promo Code · Shopify Synced"
          : "Promo Code · Click Sync to Shopify"
        : "Automatic (Cartzen Rewards)";
    return {
      kind: "triggered" as const,
      id: d.id,
      isLive: d.status === "ACTIVE",
      code: d.code,
      subtitle: `${d.title} (${methodText})`,
      triggerLabel: `Cart total (${formatMoneyCents(d.triggerMinCents, currencyCode)}+)`,
      rewardLabel:
        d.rewardType === "FREE_SHIPPING"
          ? "Free shipping"
          : d.rewardType === "FREE_GIFT"
            ? "Free gift"
            : d.rewardType === "PERCENTAGE"
              ? `${d.rewardValue}% cart discount`
              : `${formatMoneyCents(d.rewardValue, currencyCode)} off`,
    };
  });

  const allRows = [...triggeredRows, ...tierRows];
  const liveRows = allRows.filter((r) => r.isLive);
  const draftRows = allRows.filter((r) => !r.isLive);

  const renderRowActions = (row: (typeof allRows)[number]) => (
    <div className="upcart-carts-action-buttons">
      {row.kind === "triggered" ? (
        <>
          <Form method="post">
            <input type="hidden" name="intent" value="toggle-discount" />
            <input type="hidden" name="id" value={row.id} />
            <button type="submit" className="upcart-carts-btn-outline" disabled={isBusy}>
              {row.isLive ? "Move to Draft" : "Publish"}
            </button>
          </Form>
          <Form method="post">
            <input type="hidden" name="intent" value="delete-discount" />
            <input type="hidden" name="id" value={row.id} />
            <button
              type="submit"
              className="upcart-carts-btn-outline upcart-carts-btn-danger"
              disabled={isBusy}
            >
              Delete
            </button>
          </Form>
        </>
      ) : (
        <>
          <Link
            to={`/app/carts/${row.templateId}`}
            className="upcart-carts-btn-outline"
            style={{ textDecoration: "none" }}
          >
            Edit Tier
          </Link>
          <Form method="post">
            <input type="hidden" name="intent" value="toggle-widget" />
            <input type="hidden" name="templateId" value={row.templateId} />
            <input type="hidden" name="widgetId" value={row.widgetId} />
            <input
              type="hidden"
              name="nextEnabled"
              value={row.widgetEnabled ? "false" : "true"}
            />
            <button type="submit" className="upcart-carts-btn-outline" disabled={isBusy}>
              {row.widgetEnabled ? "Draft Widget" : "Publish"}
            </button>
          </Form>
          <Form method="post">
            <input type="hidden" name="intent" value="delete-tier" />
            <input type="hidden" name="templateId" value={row.templateId} />
            <input type="hidden" name="widgetId" value={row.widgetId} />
            <input type="hidden" name="tierId" value={row.tierId} />
            <button
              type="submit"
              className="upcart-carts-btn-outline upcart-carts-btn-danger"
              disabled={isBusy}
            >
              Delete
            </button>
          </Form>
        </>
      )}
    </div>
  );

  const renderTable = (rows: typeof allRows, emptyText: string) => {
    if (rows.length === 0) {
      return (
        <div className="upcart-carts-empty-card">
          <div>
            <div className="upcart-home-empty-title">{emptyText}</div>
            <div className="upcart-home-empty-desc">
              Publish a discount or create a triggered discount rule to get started.
            </div>
          </div>
          <button
            type="button"
            className="upcart-carts-btn-subtle"
            onClick={() => setShowCreate(true)}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            New discount
          </button>
        </div>
      );
    }

    return (
      <>
        <div className="upcart-carts-table-card">
          <table className="upcart-carts-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Triggers</th>
                <th>Rewards</th>
                <th className="upcart-carts-th-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <span className="upcart-carts-pill upcart-carts-pill--active">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z" />
                        <path d="M7 7h.01" />
                      </svg>
                      {row.code}
                    </span>
                    <div className="upcart-carts-row-sub" style={{ marginTop: "4px" }}>
                      {row.subtitle}
                    </div>
                  </td>
                  <td>
                    <span className="upcart-carts-pill upcart-carts-pill--draft">{row.triggerLabel}</span>
                  </td>
                  <td>
                    <span className="upcart-carts-pill upcart-carts-pill--draft">{row.rewardLabel}</span>
                  </td>
                  <td>
                    <div className="upcart-carts-row-actions">{renderRowActions(row)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="upcart-carts-mobile-list">
          {rows.map((row) => (
            <div key={row.id} className="upcart-carts-mobile-card">
              <div className="upcart-carts-mobile-card-head">
                <div className="upcart-carts-mobile-card-title-wrap">
                  <span className="upcart-carts-pill upcart-carts-pill--active">{row.code}</span>
                  <div className="upcart-carts-row-sub" style={{ marginTop: "4px" }}>
                    {row.subtitle}
                  </div>
                </div>
              </div>
              <div className="upcart-offers-mobile-pills">
                <span className="upcart-carts-pill upcart-carts-pill--draft">{row.triggerLabel}</span>
                <span className="upcart-carts-pill upcart-carts-pill--draft">{row.rewardLabel}</span>
              </div>
              <div className="upcart-offers-mobile-actions">{renderRowActions(row)}</div>
            </div>
          ))}
        </div>
      </>
    );
  };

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
            <h1 className="upcart-admin-h1">Discounts ({currencyCode})</h1>
            <p className="upcart-admin-sub">
              Manage triggered automatic discounts, tiered bar rewards, and Shopify discount combinations.
            </p>
          </div>
          <div className="upcart-admin-header-actions">
            <Form method="post">
              <input type="hidden" name="intent" value="sync-offers" />
              <button type="submit" className="upcart-carts-btn-outline" disabled={isBusy}>
                Sync to Shopify
              </button>
            </Form>
            <button
              type="button"
              className="upcart-carts-btn-primary"
              onClick={() => setShowCreate((v) => !v)}
            >
              {showCreate ? "Close form" : "+ Create discount"}
            </button>
          </div>
        </header>

        {showCreate ? (
          <section className="upcart-carts-create-card" aria-label="Create Triggered Discount">
            <div className="upcart-carts-create-head">
              <h2 className="upcart-carts-section-title">Create Triggered Discount</h2>
              <button
                type="button"
                className="upcart-carts-btn-outline"
                onClick={() => setShowCreate(false)}
              >
                Cancel
              </button>
            </div>
            <Form method="post" className="upcart-offers-create-form">
              <input type="hidden" name="intent" value="create-discount" />
              <label className="upcart-carts-field">
                <span>Discount Code</span>
                <input type="text" name="code" required placeholder="WELCOME10" className="upcart-carts-input" />
              </label>
              <label className="upcart-carts-field">
                <span>Description</span>
                <input type="text" name="title" placeholder="10% Cart Discount" className="upcart-carts-input" />
              </label>
              <label className="upcart-carts-field">
                <span>Min Cart ({currencyCode})</span>
                <input type="number" name="triggerMin" defaultValue="75.00" step="0.01" className="upcart-carts-input" />
              </label>
              <label className="upcart-carts-field">
                <span>Reward Type</span>
                <select name="rewardType" defaultValue="PERCENTAGE" className="upcart-carts-select upcart-carts-select--full">
                  <option value="PERCENTAGE">Percentage discount</option>
                  <option value="FIXED_AMOUNT">Fixed discount</option>
                  <option value="FREE_SHIPPING">Free shipping</option>
                  <option value="FREE_GIFT">Free gift</option>
                </select>
              </label>
              <label className="upcart-carts-field">
                <span>Value (% or $)</span>
                <input type="number" name="rewardValue" defaultValue="10" step="0.01" className="upcart-carts-input" />
              </label>
              <label className="upcart-carts-field">
                <span>Method</span>
                <select name="applicationMethod" defaultValue="CODE" className="upcart-carts-select upcart-carts-select--full">
                  <option value="CODE">Promo Code (Shopify Admin + Cart Code Box)</option>
                  <option value="AUTOMATIC">Automatic (Cart Threshold Reward)</option>
                </select>
              </label>
              <label className="upcart-carts-field">
                <span>Status</span>
                <select name="status" defaultValue="ACTIVE" className="upcart-carts-select upcart-carts-select--full">
                  <option value="ACTIVE">Live</option>
                  <option value="DRAFT">Draft</option>
                </select>
              </label>
              <div className="upcart-offers-create-submit-row">
                <button type="submit" className="upcart-carts-btn-primary upcart-carts-create-submit" disabled={isBusy}>
                  Save Discount
                </button>
              </div>
            </Form>
          </section>
        ) : null}

        <section className="upcart-carts-section">
          <div className="upcart-carts-section-head">
            <span className="upcart-carts-dot-active" aria-hidden="true" />
            <h2 className="upcart-carts-section-title">Live discounts</h2>
          </div>
          {renderTable(liveRows, "No live discounts")}
        </section>

        <section className="upcart-carts-section">
          <div className="upcart-carts-section-head">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#525252" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
              <path d="M9 12h6" />
              <path d="M9 16h4" />
              <rect x="8" y="2" width="8" height="4" rx="1" />
            </svg>
            <h2 className="upcart-carts-section-title">Draft discounts</h2>
          </div>
          {renderTable(draftRows, "No draft discounts")}
        </section>

        <section className="upcart-admin-card">
          <div className="upcart-carts-section-head">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0a0a0a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m16 3 4 4-4 4" />
              <path d="M20 7H4" />
              <path d="m8 21-4-4 4-4" />
              <path d="M4 17h16" />
            </svg>
            <h2 className="upcart-carts-section-title">Discount combinations</h2>
          </div>
          <Form method="post" className="upcart-admin-check-list">
            <input type="hidden" name="intent" value="save-combinations" />
            <label className="upcart-admin-check">
              <input type="checkbox" name="productDiscounts" defaultChecked={icartMeta.discountCombinations.productDiscounts} />
              <span>
                <strong>Product discounts</strong> — Applies alongside other product-level discounts for different items.
              </span>
            </label>
            <label className="upcart-admin-check">
              <input type="checkbox" name="orderDiscounts" defaultChecked={icartMeta.discountCombinations.orderDiscounts} />
              <span>
                <strong>Order discounts</strong> — Applies with order-level discounts; product discounts apply first.
              </span>
            </label>
            <label className="upcart-admin-check">
              <input type="checkbox" name="shippingDiscounts" defaultChecked={icartMeta.discountCombinations.shippingDiscounts} />
              <span>
                <strong>Shipping discounts</strong> — Applies together with free shipping or shipping-level discounts.
              </span>
            </label>
            <div>
              <button type="submit" className="upcart-carts-btn-outline" disabled={isBusy}>
                Save Combinations
              </button>
            </div>
          </Form>
        </section>
      </main>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
