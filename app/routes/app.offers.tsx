import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import {
  formatMoneyCents,
  type ProgressBarWidgetConfig,
  type StoreTriggeredDiscount,
} from "../modules/icart/shared";
import {
  deleteICartAutomaticDiscounts,
  ensureUnifiedDiscountSynced,
  syncICartToStorefront,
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
    const code = String(formData.get("code") ?? "").trim().toUpperCase();
    const title = String(formData.get("title") ?? "").trim() || code;
    const rewardType = String(formData.get("rewardType") ?? "PERCENTAGE") as StoreTriggeredDiscount["rewardType"];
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
      status: String(formData.get("status") ?? "DRAFT") === "ACTIVE" ? "ACTIVE" : "DRAFT",
      triggerMinCents,
      rewardType,
      rewardValue,
    };
    await scope.icartMeta.update({
      triggeredDiscounts: [nextDiscount, ...meta.triggeredDiscounts],
    });
    await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, message: `Created discount "${code}".` };
  }

  if (intent === "toggle-discount") {
    const id = String(formData.get("id") ?? "");
    const meta = await scope.icartMeta.get();
    const updated = meta.triggeredDiscounts.map((d) =>
      d.id === id ? { ...d, status: d.status === "ACTIVE" ? ("DRAFT" as const) : ("ACTIVE" as const) } : d,
    );
    await scope.icartMeta.update({ triggeredDiscounts: updated });
    await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, message: "Discount status updated." };
  }

  if (intent === "delete-discount") {
    const id = String(formData.get("id") ?? "");
    const meta = await scope.icartMeta.get();
    await scope.icartMeta.update({
      triggeredDiscounts: meta.triggeredDiscounts.filter((d) => d.id !== id),
    });
    await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, message: "Discount deleted." };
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

  const triggeredRows = icartMeta.triggeredDiscounts.map((d) => ({
    kind: "triggered" as const,
    id: d.id,
    isLive: d.status === "ACTIVE",
    code: d.code,
    subtitle: d.title,
    triggerLabel: `Cart total (${formatMoneyCents(d.triggerMinCents, currencyCode)}+)`,
    rewardLabel:
      d.rewardType === "FREE_SHIPPING"
        ? "Free shipping"
        : d.rewardType === "FREE_GIFT"
          ? "Free gift"
          : d.rewardType === "PERCENTAGE"
            ? `${d.rewardValue}% cart discount`
            : `${formatMoneyCents(d.rewardValue, currencyCode)} off`,
  }));

  const allRows = [...triggeredRows, ...tierRows];
  const liveRows = allRows.filter((r) => r.isLive);
  const draftRows = allRows.filter((r) => !r.isLive);

  const renderTable = (rows: typeof allRows, emptyText: string) =>
    rows.length === 0 ? (
      <div className="cfg-card" style={{ background: "#fff" }}>
        <strong>{emptyText}</strong>
        <p className="cfg-card-desc">
          Publish a discount below or click &ldquo;+ Create discount&rdquo; to create a triggered discount rule.
        </p>
      </div>
    ) : (
      <div className="cfg-card" style={{ padding: 0, overflow: "hidden" }}>
        <s-table>
          <s-table-header-row>
            <s-table-header>Name</s-table-header>
            <s-table-header>Triggers</s-table-header>
            <s-table-header>Rewards</s-table-header>
            <s-table-header>Actions</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {rows.map((row) => (
              <s-table-row key={row.id}>
                <s-table-cell>
                  <span className="cfg-pill cfg-pill-pro">🏷 {row.code}</span>
                  <div style={{ fontSize: "11.5px", color: "#6b7280", marginTop: "3px" }}>
                    {row.subtitle}
                  </div>
                </s-table-cell>
                <s-table-cell>
                  <span className="cfg-pill cfg-pill-muted">{row.triggerLabel}</span>
                </s-table-cell>
                <s-table-cell>
                  <span className="cfg-pill cfg-pill-muted">{row.rewardLabel}</span>
                </s-table-cell>
                <s-table-cell>
                  <div className="cfg-inline-actions">
                    {row.kind === "triggered" ? (
                      <>
                        <Form method="post">
                          <input type="hidden" name="intent" value="toggle-discount" />
                          <input type="hidden" name="id" value={row.id} />
                          <s-button type="submit" variant="secondary" disabled={isBusy}>
                            {row.isLive ? "Move to Draft" : "Publish"}
                          </s-button>
                        </Form>
                        <Form method="post">
                          <input type="hidden" name="intent" value="delete-discount" />
                          <input type="hidden" name="id" value={row.id} />
                          <s-button type="submit" variant="secondary" tone="critical" disabled={isBusy}>
                            Delete
                          </s-button>
                        </Form>
                      </>
                    ) : (
                      <>
                        <s-button href={`/app/carts/${row.templateId}`} variant="secondary">Edit Tier</s-button>
                        <Form method="post">
                          <input type="hidden" name="intent" value="toggle-widget" />
                          <input type="hidden" name="templateId" value={row.templateId} />
                          <input type="hidden" name="widgetId" value={row.widgetId} />
                          <input type="hidden" name="nextEnabled" value={row.widgetEnabled ? "false" : "true"} />
                          <s-button type="submit" variant="secondary" disabled={isBusy}>
                            {row.widgetEnabled ? "Draft Widget" : "Publish"}
                          </s-button>
                        </Form>
                        <Form method="post">
                          <input type="hidden" name="intent" value="delete-tier" />
                          <input type="hidden" name="templateId" value={row.templateId} />
                          <input type="hidden" name="widgetId" value={row.widgetId} />
                          <input type="hidden" name="tierId" value={row.tierId} />
                          <s-button type="submit" variant="secondary" tone="critical" disabled={isBusy}>
                            Delete
                          </s-button>
                        </Form>
                      </>
                    )}
                  </div>
                </s-table-cell>
              </s-table-row>
            ))}
          </s-table-body>
        </s-table>
      </div>
    );

  return (
    <s-page heading="Discounts">
      <div className="cfg-stack">
        {actionData && "message" in actionData && actionData.message ? (
          <s-banner tone="success" heading={actionData.message} />
        ) : null}
        {actionData && "error" in actionData && actionData.error ? (
          <s-banner tone="critical" heading={actionData.error} />
        ) : null}

        <div className="cfg-page-topbar">
          <div className="cfg-inline-actions">
            <s-button href="/app" variant="secondary">←</s-button>
            <h2 className="cfg-page-title">Discounts ({currencyCode})</h2>
          </div>
          <div className="cfg-inline-actions">
            <Form method="post">
              <input type="hidden" name="intent" value="sync-offers" />
              <s-button type="submit" variant="secondary" disabled={isBusy}>Sync to Shopify</s-button>
            </Form>
            <s-button variant="primary" onClick={() => setShowCreate((v) => !v)}>
              {showCreate ? "Close" : "+ Create discount"}
            </s-button>
          </div>
        </div>

        {showCreate ? (
          <div className="cfg-card">
            <h3 className="cfg-card-title">Create Triggered Discount</h3>
            <Form method="post" className="icart-form-bar">
              <input type="hidden" name="intent" value="create-discount" />
              <label className="icart-field">
                Discount Code
                <input type="text" name="code" required placeholder="WELCOME10" className="icart-input" />
              </label>
              <label className="icart-field">
                Description
                <input type="text" name="title" placeholder="10% Cart Discount" className="icart-input" />
              </label>
              <label className="icart-field">
                Min Cart ({currencyCode})
                <input type="number" name="triggerMin" defaultValue="75.00" step="0.01" className="icart-input" />
              </label>
              <label className="icart-field">
                Reward Type
                <select name="rewardType" defaultValue="PERCENTAGE" className="icart-select">
                  <option value="PERCENTAGE">Percentage discount</option>
                  <option value="FIXED_AMOUNT">Fixed discount</option>
                  <option value="FREE_SHIPPING">Free shipping</option>
                  <option value="FREE_GIFT">Free gift</option>
                </select>
              </label>
              <label className="icart-field">
                Value (% or $)
                <input type="number" name="rewardValue" defaultValue="10" step="0.01" className="icart-input" />
              </label>
              <label className="icart-field">
                Status
                <select name="status" defaultValue="DRAFT" className="icart-select">
                  <option value="DRAFT">Draft</option>
                  <option value="ACTIVE">Live</option>
                </select>
              </label>
              <s-button type="submit" variant="primary" disabled={isBusy}>Save Discount</s-button>
            </Form>
          </div>
        ) : null}

        <div className="upcart-section-head">
          <span className="upcart-dot-live" />
          <strong>Live discounts</strong>
        </div>
        {renderTable(liveRows, "No live discounts")}

        <div className="upcart-section-head" style={{ marginTop: "6px" }}>
          <span>📝</span>
          <strong>Draft discounts</strong>
        </div>
        {renderTable(draftRows, "No draft discounts")}

        <div className="cfg-card" style={{ marginTop: "6px" }}>
          <h3 className="cfg-card-title">⇄ Discount combinations</h3>
          <Form method="post" className="icart-field-stack">
            <input type="hidden" name="intent" value="save-combinations" />
            <label className="icart-check">
              <input type="checkbox" name="productDiscounts" defaultChecked={icartMeta.discountCombinations.productDiscounts} />
              <span>
                <strong>Product discounts</strong> — Applies alongside other product-level discounts for different items.
              </span>
            </label>
            <label className="icart-check">
              <input type="checkbox" name="orderDiscounts" defaultChecked={icartMeta.discountCombinations.orderDiscounts} />
              <span>
                <strong>Order discounts</strong> — Applies with order-level discounts; product discounts apply first.
              </span>
            </label>
            <label className="icart-check">
              <input type="checkbox" name="shippingDiscounts" defaultChecked={icartMeta.discountCombinations.shippingDiscounts} />
              <span>
                <strong>Shipping discounts</strong> — Applies together with free shipping or shipping-level discounts.
              </span>
            </label>
            <div>
              <s-button type="submit" variant="secondary" disabled={isBusy}>Save Combinations</s-button>
            </div>
          </Form>
        </div>
      </div>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
