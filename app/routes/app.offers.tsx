import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { checkTriggeredDiscountLimit, getPlanUsageSnapshot } from "../modules/billing/billing.server";
import {
  resolveTriggeredDiscountMethod,
  type ProgressBarWidgetConfig,
  type StoreTriggeredDiscount,
} from "../modules/icart/shared";
import { formatMoneyCents } from "../components/shared/money";
import {
  deleteICartAutomaticDiscounts,
  deleteTriggeredDiscountRule,
  ensureUnifiedDiscountSynced,
  inspectShopifyAutomaticCapacity,
  syncICartToStorefront,
  toggleTriggeredDiscountRule,
  validateDiscountActivationEligibility,
} from "../modules/icart/sync-icart.server";
import { moneyToCents } from "../modules/icart/validation.server";
import { fetchShopCurrency, fetchShopifyProductsByIds, fetchStoreProductsDetailed } from "../modules/products/shopify-products.server";
import { requireShop } from "../modules/shops/require-shop.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  try {
    await ensureUnifiedDiscountSynced(admin, scope, shop.shopifyGid ?? null);
  } catch {
    // Non-fatal
  }
  const [templates, shopCurr, icartMeta, usageSnapshot, activeLimitCheck, shopifyCapacity, giftProducts] =
    await Promise.all([
      scope.cartTemplates.list(),
      fetchShopCurrency(admin),
      scope.icartMeta.get(),
      getPlanUsageSnapshot(scope),
      checkTriggeredDiscountLimit(scope),
      inspectShopifyAutomaticCapacity(admin),
      fetchStoreProductsDetailed(admin, undefined, 40),
    ]);
  return {
    templates,
    currencyCode: shopCurr.currencyCode,
    icartMeta,
    activeUsed: usageSnapshot.usage.triggeredDiscounts,
    activeLimit: usageSnapshot.limits.triggeredDiscounts,
    activeLimitCheck,
    shopifyCapacity,
    giftProducts: giftProducts.products.map((p) => ({
      id: p.id,
      title: p.title,
      soldOut: p.variants.length > 0 && !p.variants.some((v) => v.availableForSale),
    })),
  };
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
    const rawMethod = String(formData.get("applicationMethod") ?? "CODE");
    const applicationMethod: "CODE" | "AUTOMATIC" =
      rewardType === "FREE_GIFT" || rawMethod === "AUTOMATIC" ? "AUTOMATIC" : "CODE";
    const status: "ACTIVE" | "DRAFT" =
      String(formData.get("status") ?? "ACTIVE") === "ACTIVE" ? "ACTIVE" : "DRAFT";
    const triggerMinCents = moneyToCents(String(formData.get("triggerMin") ?? "75"));
    const rawVal = Number.parseFloat(String(formData.get("rewardValue") ?? "10")) || 10;
    const rewardValue =
      rewardType === "FIXED_AMOUNT"
        ? Math.max(100, Math.round(rawVal * 100))
        : rewardType === "PERCENTAGE"
          ? Math.max(1, Math.min(95, Math.round(rawVal)))
          : 0;
    if (!code) return { error: "Discount name / code is required." };
    const giftProductId = rewardType === "FREE_GIFT" ? String(formData.get("giftProductId") ?? "") : "";
    if (rewardType === "FREE_GIFT" && !giftProductId) return { error: "Choose the free gift product." };
    const giftTitle = String(formData.get("giftTitle") ?? "");
    // The cart can only auto-add a specific variant.
    const gift = giftProductId ? (await fetchShopifyProductsByIds(admin, [giftProductId])).get(giftProductId) : undefined;
    const giftVariantId = gift?.variants.find((v) => v.availableForSale)?.id ?? "";
    if (gift && !giftVariantId) return { error: "The gift product is sold out. Choose another product." };

    if (status === "ACTIVE") {
      const eligibility = await validateDiscountActivationEligibility(admin, scope, {
        code,
        applicationMethod,
      });
      if (!eligibility.allowed) {
        return Response.json({ error: eligibility.reason }, { status: eligibility.status });
      }
    }

    const meta = await scope.icartMeta.get();
    const nextDiscount: StoreTriggeredDiscount = {
      id: `disc-${Date.now().toString(36)}`,
      code,
      title,
      status,
      applicationMethod,
      triggerMinCents,
      rewardType,
      rewardValue,
      ...(giftProductId ? { giftProductId, giftTitle, giftVariantId } : {}),
    };
    await scope.icartMeta.update({
      triggeredDiscounts: [nextDiscount, ...meta.triggeredDiscounts],
    });
    const sync = await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    if (status === "ACTIVE" && sync.discountWarning) {
      // Removes the Shopify code the sync just created, the saved rule, and re-syncs.
      await deleteTriggeredDiscountRule(admin, scope, shop.shopifyGid ?? null, nextDiscount.id);
      return Response.json(
        {
          error: `Discount "${code}" could not be enabled for cart & checkout: ${sync.discountWarning}. Move an older live discount to Draft or Delete it first, then try again.`,
        },
        { status: 400 },
      );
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
    if (!res.ok && res.warning) {
      return Response.json({ error: res.warning }, { status: 409 });
    }
    return {
      ok: res.ok,
      message:
        res.status === "DRAFT"
          ? "Discount moved to Draft & deactivated in Shopify."
          : "Discount activated & synced to Shopify.",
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
  const {
    templates,
    currencyCode,
    icartMeta,
    activeUsed,
    activeLimit,
    activeLimitCheck,
    shopifyCapacity,
    giftProducts,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isBusy = navigation.state === "submitting";
  const [showCreate, setShowCreate] = useState(false);
  const [createReward, setCreateReward] = useState("PERCENTAGE");
  const [giftProductId, setGiftProductId] = useState("");
  const [createStatus, setCreateStatus] = useState<"ACTIVE" | "DRAFT">(
    activeLimitCheck.allowed && !shopifyCapacity.automaticCapacityReached ? "ACTIVE" : "DRAFT",
  );
  const liveLimitReached = !activeLimitCheck.allowed || shopifyCapacity.automaticCapacityReached;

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
            ? `Free gift${d.giftTitle ? `: ${d.giftTitle}` : ""}`
            : d.rewardType === "PERCENTAGE"
              ? `${d.rewardValue}% cart discount`
              : `${formatMoneyCents(d.rewardValue, currencyCode)} off`,
    };
  });

  const allRows = [...triggeredRows, ...tierRows];
  const liveRows = allRows.filter((r) => r.isLive);
  const draftRows = allRows.filter((r) => !r.isLive);

  const renderRowActions = (row: (typeof allRows)[number]) => (
    <s-stack direction="inline" gap="small-200" alignItems="center">
      {row.kind === "triggered" ? (
        <>
          <Form method="post">
            <input type="hidden" name="intent" value="toggle-discount" />
            <input type="hidden" name="id" value={row.id} />
            <s-button type="submit" variant="secondary" disabled={isBusy || undefined}>
              {row.isLive ? "Move to Draft" : "Publish"}
            </s-button>
          </Form>
          <Form method="post">
            <input type="hidden" name="intent" value="delete-discount" />
            <input type="hidden" name="id" value={row.id} />
            <s-button
              type="submit"
              tone="critical"
              variant="tertiary"
              disabled={isBusy || undefined}
            >
              Delete
            </s-button>
          </Form>
        </>
      ) : (
        <>
          <s-button href={`/app/carts/${row.templateId}`} variant="secondary">
            Edit Tier
          </s-button>
          <Form method="post">
            <input type="hidden" name="intent" value="toggle-widget" />
            <input type="hidden" name="templateId" value={row.templateId} />
            <input type="hidden" name="widgetId" value={row.widgetId} />
            <input
              type="hidden"
              name="nextEnabled"
              value={row.widgetEnabled ? "false" : "true"}
            />
            <s-button type="submit" variant="secondary" disabled={isBusy || undefined}>
              {row.widgetEnabled ? "Draft Widget" : "Publish"}
            </s-button>
          </Form>
          <Form method="post">
            <input type="hidden" name="intent" value="delete-tier" />
            <input type="hidden" name="templateId" value={row.templateId} />
            <input type="hidden" name="widgetId" value={row.widgetId} />
            <input type="hidden" name="tierId" value={row.tierId} />
            <s-button
              type="submit"
              tone="critical"
              variant="tertiary"
              disabled={isBusy || undefined}
            >
              Delete
            </s-button>
          </Form>
        </>
      )}
    </s-stack>
  );

  const renderTable = (rows: typeof allRows, emptyText: string) => {
    if (rows.length === 0) {
      return (
        <s-box background="subdued" borderRadius="base" padding="large">
          <s-stack gap="small" alignItems="center">
            <s-heading>{emptyText}</s-heading>
            <s-text color="subdued">
              Publish a discount or create a triggered discount rule to get started.
            </s-text>
            <s-button variant="secondary" icon="plus" onClick={() => setShowCreate(true)}>
              New discount
            </s-button>
          </s-stack>
        </s-box>
      );
    }

    return (
      <>
        <div className="cartzen-polaris-table-wrap cartzen-polaris-desktop-only">
          <table className="cartzen-polaris-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Triggers</th>
                <th>Rewards</th>
                <th className="is-num">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <s-stack gap="small-100">
                      <div>
                        <s-badge tone={row.isLive ? "success" : "neutral"}>{row.code}</s-badge>
                      </div>
                      <s-text color="subdued">{row.subtitle}</s-text>
                    </s-stack>
                  </td>
                  <td>
                    <s-badge tone="neutral">{row.triggerLabel}</s-badge>
                  </td>
                  <td>
                    <s-badge tone="neutral">{row.rewardLabel}</s-badge>
                  </td>
                  <td className="is-num">
                    <div style={{ display: "inline-flex", justifyContent: "flex-end" }}>
                      {renderRowActions(row)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="cartzen-polaris-mobile-only">
          {rows.map((row) => (
            <s-box key={row.id} background="subdued" borderRadius="base" padding="base">
              <s-stack gap="small">
                <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                  <s-badge tone={row.isLive ? "success" : "neutral"}>{row.code}</s-badge>
                  <s-badge tone="neutral">{row.rewardLabel}</s-badge>
                </s-stack>
                <s-text color="subdued">{row.subtitle}</s-text>
                <s-text color="subdued">Trigger: {row.triggerLabel}</s-text>
                {renderRowActions(row)}
              </s-stack>
            </s-box>
          ))}
        </div>
      </>
    );
  };

  return (
    <s-page heading="Discounts" inlineSize="large">
      {actionData && "message" in actionData && actionData.message ? (
        <s-banner tone="success" heading={actionData.message} />
      ) : null}
      {actionData && "error" in actionData && actionData.error ? (
        <s-banner tone="critical" heading={actionData.error} />
      ) : null}

      <s-section accessibilityLabel="Discounts overview">
        <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
          <s-stack gap="small-100">
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-heading>Triggered discounts &amp; reward tiers</s-heading>
              <s-badge tone="neutral">{currencyCode}</s-badge>
              <s-badge tone={liveLimitReached ? "warning" : "success"}>
                {activeLimit === null ? `${activeUsed} live` : `${activeUsed}/${activeLimit} active rules`}
              </s-badge>
              <s-badge tone={shopifyCapacity.automaticCapacityReached ? "critical" : "neutral"}>
                Shopify auto: {shopifyCapacity.activeAppAutomatic}/5 app · {shopifyCapacity.totalActiveAutomatic}/25 total
              </s-badge>
            </s-stack>
            <s-text color="subdued">
              Manage promo codes, automatic cart thresholds, tiered bar rewards, and Shopify discount combinations.
            </s-text>
          </s-stack>
          <s-stack direction="inline" gap="small" alignItems="center">
            <Form method="post">
              <input type="hidden" name="intent" value="sync-offers" />
              <s-button type="submit" variant="secondary" disabled={isBusy || undefined}>
                Sync to Shopify
              </s-button>
            </Form>
            <s-button
              variant="primary"
              icon={showCreate ? undefined : "plus"}
              onClick={() => setShowCreate((v) => !v)}
            >
              {showCreate ? "Close form" : "Create discount"}
            </s-button>
          </s-stack>
        </s-stack>
      </s-section>

      {liveLimitReached ? (
        <s-banner
          tone="warning"
          heading={
            !activeLimitCheck.allowed
              ? activeLimitCheck.reason
              : `Shopify's active automatic discount limit is reached (${shopifyCapacity.activeAppAutomatic}/5 app, ${shopifyCapacity.totalActiveAutomatic}/25 total). Move an old discount to Draft or Delete one before adding a new live automatic discount.`
          }
        />
      ) : null}

      {showCreate ? (
        <s-section accessibilityLabel="Create Triggered Discount">
          <s-stack gap="base">
            <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
              <s-heading>Create triggered discount</s-heading>
              <s-button variant="tertiary" onClick={() => setShowCreate(false)}>
                Cancel
              </s-button>
            </s-stack>
            {liveLimitReached ? (
              <s-box padding="base" background="subdued" borderRadius="base">
                <s-text color="subdued">
                  Live slots are full. You can only save as <strong>Draft</strong> now, or click <strong>Move to Draft</strong> / <strong>Delete</strong> on a live discount below to activate a new working discount.
                </s-text>
              </s-box>
            ) : null}
            <Form method="post">
              <input type="hidden" name="intent" value="create-discount" />
              <s-stack gap="base">
                <div className="cartzen-polaris-grid-3">
                  <label className="cartzen-polaris-field">
                    <span>Discount Code</span>
                    <input type="text" name="code" required placeholder="WELCOME10" className="cartzen-polaris-input" />
                  </label>
                  <label className="cartzen-polaris-field">
                    <span>Description</span>
                    <input type="text" name="title" placeholder="10% Cart Discount" className="cartzen-polaris-input" />
                  </label>
                  <label className="cartzen-polaris-field">
                    <span>Min Cart ({currencyCode})</span>
                    <input type="number" name="triggerMin" defaultValue="75.00" step="0.01" className="cartzen-polaris-input" />
                  </label>
                  <label className="cartzen-polaris-field">
                    <span>Reward Type</span>
                    <select name="rewardType" value={createReward} onChange={(e) => setCreateReward(e.currentTarget.value)} className="cartzen-polaris-select">
                      <option value="PERCENTAGE">Percentage discount</option>
                      <option value="FIXED_AMOUNT">Fixed discount</option>
                      <option value="FREE_SHIPPING">Free shipping</option>
                      <option value="FREE_GIFT">Free gift</option>
                    </select>
                  </label>
                  <label className="cartzen-polaris-field">
                    <span>Value (% or $)</span>
                    <input type="number" name="rewardValue" defaultValue="10" step="0.01" className="cartzen-polaris-input" />
                  </label>
                  {createReward === "FREE_GIFT" ? (
                    <label className="cartzen-polaris-field">
                      <span>Gift Product</span>
                      <select name="giftProductId" required value={giftProductId} onChange={(e) => setGiftProductId(e.currentTarget.value)} className="cartzen-polaris-select">
                        <option value="">Choose a product…</option>
                        {giftProducts.map((p) => (
                          <option key={p.id} value={p.id} disabled={p.soldOut}>{p.title}{p.soldOut ? " (Sold out)" : ""}</option>
                        ))}
                      </select>
                      <input type="hidden" name="giftTitle" value={giftProducts.find((p) => p.id === giftProductId)?.title ?? ""} />
                    </label>
                  ) : null}
                  <label className="cartzen-polaris-field">
                    <span>Method</span>
                    <select name="applicationMethod" defaultValue="CODE" className="cartzen-polaris-select">
                      <option value="CODE">Promo Code (Shopify Admin + Cart Code Box)</option>
                      <option value="AUTOMATIC">Automatic (Cart Threshold Reward)</option>
                    </select>
                  </label>
                  <label className="cartzen-polaris-field">
                    <span>Status</span>
                    <select
                      name="status"
                      value={liveLimitReached && createStatus === "ACTIVE" ? "DRAFT" : createStatus}
                      onChange={(e) => setCreateStatus(e.currentTarget.value === "ACTIVE" ? "ACTIVE" : "DRAFT")}
                      className="cartzen-polaris-select"
                    >
                      <option value="ACTIVE" disabled={!activeLimitCheck.allowed}>
                        Live{!activeLimitCheck.allowed ? " (Limit reached — Draft/Delete old first)" : ""}
                      </option>
                      <option value="DRAFT">Draft</option>
                    </select>
                  </label>
                </div>
                <div>
                  <s-button
                    type="submit"
                    variant="primary"
                    loading={isBusy || undefined}
                    disabled={isBusy || undefined}
                  >
                    Save discount
                  </s-button>
                </div>
              </s-stack>
            </Form>
          </s-stack>
        </s-section>
      ) : null}

      <s-section accessibilityLabel="Live discounts">
        <s-stack gap="base">
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-heading>Live discounts</s-heading>
            <s-badge tone="success">{liveRows.length} live</s-badge>
          </s-stack>
          {renderTable(liveRows, "No live discounts")}
        </s-stack>
      </s-section>

      <s-section accessibilityLabel="Draft discounts">
        <s-stack gap="base">
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-heading>Draft discounts</s-heading>
            <s-badge tone="neutral">{draftRows.length} drafts</s-badge>
          </s-stack>
          {renderTable(draftRows, "No draft discounts")}
        </s-stack>
      </s-section>

      <s-section accessibilityLabel="Discount combinations">
        <s-stack gap="base">
          <s-stack gap="small-100">
            <s-heading>Discount combinations</s-heading>
            <s-text color="subdued">
              Allow Cartzen rewards and promo codes to stack cleanly at Shopify Checkout.
            </s-text>
          </s-stack>
          <Form method="post">
            <input type="hidden" name="intent" value="save-combinations" />
            <s-stack gap="small">
              <label className="cartzen-polaris-check">
                <input type="checkbox" name="productDiscounts" defaultChecked={icartMeta.discountCombinations.productDiscounts} />
                <span>
                  <strong>Product discounts</strong> — Applies alongside other product-level discounts and free gifts.
                </span>
              </label>
              <label className="cartzen-polaris-check">
                <input type="checkbox" name="orderDiscounts" defaultChecked={icartMeta.discountCombinations.orderDiscounts} />
                <span>
                  <strong>Order discounts</strong> — Applies with order-level discounts; product discounts apply first.
                </span>
              </label>
              <label className="cartzen-polaris-check">
                <input type="checkbox" name="shippingDiscounts" defaultChecked={icartMeta.discountCombinations.shippingDiscounts} />
                <span>
                  <strong>Shipping discounts</strong> — Applies together with free shipping or shipping-level discounts.
                </span>
              </label>
              <div style={{ paddingTop: "4px" }}>
                <s-button type="submit" variant="secondary" disabled={isBusy || undefined}>
                  Save combinations
                </s-button>
              </div>
            </s-stack>
          </Form>
        </s-stack>
      </s-section>

      <div className="cartzen-polaris-spacer" aria-hidden="true" />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
