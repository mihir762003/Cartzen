import { useEffect, useRef, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, Link, redirect, useActionData, useLoaderData, useNavigate, useNavigation, useSubmit } from "react-router";
import { z } from "zod";
import { TitleBar } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";

import {
  CartLivePreview,
  type PreviewWidget,
} from "../components/icart/CartLivePreview";
import { ColorSwatchField } from "../components/icart/ColorSwatchField";
import { EditorRangeField } from "../components/icart/EditorFields";
import { EditorIcon } from "../components/icart/EditorIcons";
import { useWidgetReorder } from "../components/icart/useWidgetReorder";
import { ThemeEmbedBanner } from "../components/icart/ThemeEmbedStatus";
import {
  WidgetInspectorPanel,
  type EditorModuleKey,
} from "../components/icart/WidgetInspectorPanel";
import { ProFeatureGate } from "../components/shared/ProFeatureGate";
import { checkWidgetPlanLimits } from "../modules/billing/billing.server";
import { getShopEntitlements } from "../modules/entitlements/entitlements.server";
import {
  CART_STATUSES,
  CART_WIDGET_META,
  CART_WIDGET_TYPES,
  defaultWidgetConfig,
  DEFAULT_CART_DESIGN,
  GOOGLE_FONT_OPTIONS,
  normalizeGoogleFontFamily,
  parseCartDesign,
  resolveTriggeredDiscountMethod,
  SUBSCRIPTIONS_AVAILABLE,
  type CartDesignConfig,
  type CartUpsellProductSpec,
  type CartWidgetTypeValue,
} from "../modules/icart/shared";
import { formatMoneyCents } from "../components/shared/money";
import {
  applyWidgetToggle,
  DRAWER_WIDGET_TYPES,
  drawerWidgetPosition,
  isWidgetOrder,
  reorderWidgets,
  WIDGET_FEATURES,
  type WidgetFeature,
} from "../modules/icart/editor-draft";
import {
  deleteICartAutomaticDiscounts,
  deleteTriggeredDiscountRule,
  ensureUnifiedDiscountSynced,
  setTemplatesStickyEnabled,
  syncICartToStorefront,
  toggleTriggeredDiscountRule,
} from "../modules/icart/sync-icart.server";
import {
  parseCartDesignInput,
  parseFooterStyleInput,
  parseCartTemplateInput,
  parseWidgetType,
  parseWidgetUpdateInput,
} from "../modules/icart/validation.server";
import {
  fetchShopCurrency,
  fetchShopPaymentMethods,
  fetchShopifyProductsByIds,
  fetchStoreProductsDetailed,
} from "../modules/products/shopify-products.server";
import { requireShop } from "../modules/shops/require-shop.server";

async function clearTemplateShopifyDiscounts(
  admin: Parameters<typeof deleteICartAutomaticDiscounts>[0],
  scope: Awaited<ReturnType<typeof requireShop>>["scope"],
  templateId: string,
  removeSyncRows: boolean,
) {
  const syncs = await scope.cartDiscounts.listForTemplate(templateId);
  const ids = syncs.map((s) => s.shopifyDiscountId).filter((d): d is string => Boolean(d));
  if (ids.length > 0) await deleteICartAutomaticDiscounts(admin, ids);
  if (removeSyncRows) {
    for (const s of syncs) await scope.cartDiscounts.removeById(s.id);
  }
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const templateId = params.id ?? "";
  let syncWarning: string | null = null;
  try {
    const migration = await ensureUnifiedDiscountSynced(admin, scope, shop.shopifyGid ?? null);
    syncWarning = migration.warning ?? null;
  } catch {
    // Non-fatal: manual Save changes can still re-trigger sync
  }
  const [template, allTemplates] = await Promise.all([
    scope.cartTemplates.find(templateId),
    scope.cartTemplates.list(),
  ]);
  if (!template) {
    throw new Response("Cart template not found.", { status: 404 });
  }

  const [productsResult, entitlements, shopCurr, icartMeta, acceptedPayments] = await Promise.all([
    fetchStoreProductsDetailed(admin, undefined, 40),
    getShopEntitlements(scope),
    fetchShopCurrency(admin),
    scope.icartMeta.get(),
    fetchShopPaymentMethods(admin),
  ]);

  const storeProducts: CartUpsellProductSpec[] = productsResult.products.map((p) => ({
    shopifyProductId: p.id,
    title: p.title,
    handle: p.handle,
    imageUrl: p.featuredImageUrl,
    priceCents: p.priceCents,
    compareAtPriceCents: p.compareAtPriceCents,
    variants: p.variants,
  }));

  return {
    template,
    allTemplates: allTemplates.map((t) => ({ id: t.id, name: t.name, status: t.status })),
    storeProducts,
    currencyCode: shopCurr.currencyCode,
    acceptedPayments,
    productsError: productsResult.error,
    syncWarning,
    canCustomCss: entitlements.can("feature.custom_css"),
    triggeredDiscounts: icartMeta.triggeredDiscounts,
  };
};

const editorPayload = z.object({
  forms: z.array(z.object({
    section: z.string(),
    entries: z.array(z.tuple([z.string(), z.string()])),
  })).max(16),
  toggles: z.array(z.object({
    type: z.enum(CART_WIDGET_TYPES),
    enabled: z.boolean(),
    feature: z.enum(["showTrustBar", "showPaymentIcons", "enableSubscriptionUpgrade"]).optional(),
  })).max(16),
  status: z.enum(CART_STATUSES).optional(),
  stickyEnabled: z.boolean().optional(),
  resetDesign: z.boolean(),
  added: z.array(z.enum(CART_WIDGET_TYPES)).max(CART_WIDGET_TYPES.length),
  order: z.array(z.enum(DRAWER_WIDGET_TYPES)).max(DRAWER_WIDGET_TYPES.length).optional(),
});

const SHARED_WIDGET_FIELDS: Partial<Record<EditorModuleKey, string[]>> = {
  recommendations: [
    "showCompareAtPrice",
    "allowVariantChange",
    "showSubtotalSavings",
    "showQuantitySelector",
    "showUnitPrice",
    "imageSizePx",
    "itemSpacingPx",
    "itemTextColor",
    "itemSecondaryColor",
    "itemsHeadingText",
    "freeLabel",
    "complimentaryLabel",
  ],
  empty_cart: [
    "emptyCartText",
    "emptyCartSubtext",
    "emptyCartCta",
    "showEmptyCta",
    "emptyCartCtaAction",
    "emptyCartCtaUrl",
    "emptyCartCtaBgColor",
    "emptyCartCtaTextColor",
    "emptyCartCtaBorderColor",
    "emptyCartCtaRadiusPx",
    "emptyCartIcon",
    "emptyCartCustomIconUrl",
    "emptyCartIconColor",
    "emptyCartIconBgColor",
    "emptyCartBadgeBgColor",
    "showEmptyOrbitalDecor",
    "showEmptyCartBanner",
    "emptyCartBannerText",
    "showEmptyPerks",
    "emptyPerksHeading",
    "emptyCartProducts",
    "emptyCartProductsHeading",
    "emptyCartAutoplay",
    "emptyCartAutoplayIntervalSec",
  ],
  trust_badges: ["badgesText", "presetStyle", "badgeImageUrl", "position", "badges", "belowCheckout", "badgeBackgroundColor", "badgeTextColor", "badgeIconSizePx", "badgeTextSizePx"],
  express_payments: ["paymentGateways", "onlyAcceptedPayments", "expressCheckoutHeading", "autoplayPaymentSlider", "paymentMarqueeMode", "paymentMarqueeSpeedSec"],
  notes: ["enableOrderNote", "noteTitle", "orderNotePlaceholder", "notePlacement"],
  checkout: ["checkoutText", "subtotalLabel", "shippingTaxesNote", "shippingLabel", "freeLabel"],
  secondary: ["showContinueShopping", "continueShoppingText"],
  subscriptions: ["subscriptionDiscountPct", "subscriptionLabel", "overridePlanOptionsText", "preventDowngrades"],
  addons: ["enableProductAddon", "productAddonTitle", "productAddonSubtitle", "productAddonPriceCents", "productAddonVariantId",
    "includeAddonsInCount", "includeAddonTracking", "enableTermsCheckbox", "termsLabel"],
};

function newEditorWidget(type: CartWidgetTypeValue, position: number): PreviewWidget {
  return {
    id: `new-${type}`,
    widgetType: type,
    title: CART_WIDGET_META[type].label,
    enabled: true,
    position,
    configJson: defaultWidgetConfig(type) as unknown as Record<string, unknown>,
  };
}

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const templateId = params.id ?? "";
  const existing = await scope.cartTemplates.find(templateId);
  if (!existing) {
    return Response.json({ error: "Cart template not found." }, { status: 404 });
  }

  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "save-editor") {
    let raw: unknown;
    try {
      raw = JSON.parse(String(formData.get("draft") ?? ""));
    } catch {
      return { error: "Invalid cart changes." };
    }
    const draft = editorPayload.safeParse(raw);
    if (!draft.success) return { error: "Invalid cart changes." };

    const updates: Parameters<typeof scope.cartTemplates.saveEditor>[2] = { status: draft.data.status };
    const baseDesign = draft.data.resetDesign
      ? { ...DEFAULT_CART_DESIGN, drawerWidgetOrder: parseCartDesign(existing.designJson).drawerWidgetOrder }
      : (existing.designJson ?? {}) as Record<string, unknown>;
    const widgets = new Map<CartWidgetTypeValue, PreviewWidget>();
    const changed = new Set<CartWidgetTypeValue>();
    const quotaChecks = new Set<CartWidgetTypeValue>();
    for (const widget of existing.widgets) {
      if (!widgets.has(widget.widgetType)) widgets.set(widget.widgetType, {
        ...widget, configJson: (widget.configJson ?? {}) as Record<string, unknown>,
      });
    }
    for (const type of draft.data.added) {
      if (widgets.has(type)) return { error: "That module already exists. Discard changes and reload the cart." };
      widgets.set(type, newEditorWidget(type, widgets.size));
      changed.add(type);
      quotaChecks.add(type);
    }

    for (const { section, entries } of draft.data.forms) {
      const fields = new FormData();
      for (const [name, value] of entries) fields.append(name, value);
      if (section === "design") {
        const parsed = parseCartDesignInput(fields);
        if (!parsed.ok) return { error: Object.values(parsed.errors)[0] };
        const { enableSubtotalLine, ...general } = parsed.data;
        const current = updates.designJson ?? baseDesign;
        updates.designJson = { ...current, ...general, enableSubtotalLine: current.enableSubtotalLine ?? enableSubtotalLine };
      } else if (section === "footer_style" || section === "discount_rows" || section === "subtotal") {
        const patch = section === "footer_style"
          ? parseFooterStyleInput(fields)
          : section === "subtotal"
            ? { enableSubtotalLine: fields.has("enableSubtotalLine") }
            : { showDiscountRows: fields.has("showDiscountRows") };
        if (!patch) return { error: "Enter valid footer colors." };
        updates.designJson = { ...(updates.designJson ?? baseDesign), ...patch };
      } else if (section === "settings") {
        const parsed = parseCartTemplateInput(fields);
        if (!parsed.ok) return { error: Object.values(parsed.errors)[0] };
        updates.name = parsed.data.name;

      } else if (section === "custom-css") {
        updates.customCss = String(fields.get("customCss") ?? "") || null;
      } else {
        const item = EDITOR_MODULES.find((module) => module.key === section);
        const widget = item?.widgetType ? widgets.get(item.widgetType) : undefined;
        if (!item || !widget) return { error: "A module in this draft is missing." };
        fields.set("title", widget.title);
        const parsed = parseWidgetUpdateInput(widget.widgetType, fields);
        if (!parsed.ok) return { error: Object.values(parsed.errors)[0] };
        const owned = SHARED_WIDGET_FIELDS[item.key];
        const configJson = parsed.data.configJson as Record<string, unknown>;
        const patch = owned ? Object.fromEntries(owned.filter((key) => key in configJson).map((key) => [key, configJson[key]])) : configJson;
        widgets.set(widget.widgetType, {
          ...widget,
          configJson: { ...widget.configJson, ...patch },
          enabled: widget.enabled || (section === "addons" && Boolean(patch.enableProductAddon || patch.enableTermsCheckbox)) || (section === "notes" && Boolean(patch.enableOrderNote)),
        });
        changed.add(widget.widgetType);
        quotaChecks.add(widget.widgetType);
      }
    }

    for (const { type, enabled, feature } of draft.data.toggles) {
      const widget = widgets.get(type);
      if (!widget || (feature && WIDGET_FEATURES[feature].type !== type) || (!feature && type === "CART_ITEMS")) {
        return { error: "Invalid module toggle." };
      }
      widgets.set(type, applyWidgetToggle(widget, enabled, feature));
      changed.add(type);
    }

    if (draft.data.resetDesign || draft.data.stickyEnabled !== undefined) {
      updates.designJson = {
        ...(updates.designJson ?? baseDesign),
        ...(draft.data.stickyEnabled === undefined ? {} : { stickyCartEnabled: draft.data.stickyEnabled }),
      };
      if (updates.designJson.drawerWidgetOrder === undefined) delete updates.designJson.drawerWidgetOrder;
    }

    if (draft.data.order) {
      const expected = DRAWER_WIDGET_TYPES.filter((type) => widgets.has(type));
      if (!isWidgetOrder(draft.data.order, expected)) return { error: "Invalid drawer module order." };
      updates.designJson = {
        ...(updates.designJson ?? baseDesign),
        drawerWidgetOrder: draft.data.order,
      };
    }

    const widgetUpdates = [];
    for (const type of changed) {
      const widget = widgets.get(type)!;
      if (quotaChecks.has(type)) {
        const quota = await checkWidgetPlanLimits(scope, type, widget.configJson);
        if (!quota.allowed) return { error: quota.reason };
      }
      if (type === "PROGRESS_BAR" && widget.enabled) {
        const tiers = Array.isArray(
          (widget.configJson as { tiers?: unknown[] } | undefined)?.tiers,
        )
          ? ((widget.configJson as {
              tiers: Array<{
                rewardType?: string;
                giftProductId?: string | null;
                giftVariantId?: string | null;
                giftTitle?: string | null;
              }>;
            }).tiers)
          : [];
        const giftProductIds = tiers
          .filter((tier) => tier.rewardType === "FREE_GIFT" && tier.giftProductId)
          .map((tier) => String(tier.giftProductId));
        if (giftProductIds.length > 0) {
          const giftLookup = await fetchShopifyProductsByIds(admin, giftProductIds);
          for (const tier of tiers) {
            if (tier.rewardType !== "FREE_GIFT" || !tier.giftProductId) continue;
            const prod = giftLookup.get(tier.giftProductId);
            if (!prod) continue;
            const matchingVariant = tier.giftVariantId
              ? prod.variants.find((v) => v.id === tier.giftVariantId)
              : null;
            const isSoldOut = matchingVariant
              ? matchingVariant.availableForSale === false
              : prod.variants.length > 0 &&
                prod.variants.every((v) => v.availableForSale === false);
            if (isSoldOut) {
              return {
                error: `Sold out product "${tier.giftTitle || prod.title}" cannot be selected as a Free Gift. Please choose an in-stock product.`,
              };
            }
          }
        }
      }
      widgetUpdates.push({
        id: draft.data.added.includes(type) ? undefined : widget.id,
        widgetType: type,
        title: widget.title,
        enabled: widget.enabled,
        configJson: widget.configJson,
      });
    }

    const effectiveStatus = updates.status ?? existing.status;
    if (effectiveStatus === "ACTIVE") {
      const upsellWidget = widgets.get("PRODUCT_UPSELL");
      const upCfg = (upsellWidget?.configJson ?? {}) as {
        sourceMode?: string;
        products?: unknown[];
      };
      if (
        upsellWidget?.enabled &&
        upCfg.sourceMode === "manual" &&
        (!Array.isArray(upCfg.products) || upCfg.products.length === 0)
      ) {
        return {
          error:
            "Product upsell targets a manual product list but has no selected products. Select at least one product or switch to 'Related Products' before publishing.",
        };
      }
    }

    const saved = await scope.cartTemplates.saveEditor(templateId, existing.updatedAt, updates, widgetUpdates);
    if (!saved.ok) return { error: saved.error };
    let warning: string | null = null;
    try {
      if (existing.status === "ACTIVE" && updates.status === "DRAFT") {
        await clearTemplateShopifyDiscounts(admin, scope, templateId, true);
      }
      if (existing.status === "ACTIVE" || updates.status === "ACTIVE") {
        const sync = await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
        warning = sync.warning ?? null;
      }
    } catch (error) {
      console.error("Cart editor saved changes but Shopify sync failed", error);
      warning = "Cart changes saved. Shopify sync failed.";
    }
    return { ok: true, savedEditor: true, warning, message: warning ?? "Cart changes saved." };
  }

  if (intent === "update-template") {
    const parsed = parseCartTemplateInput(formData);
    if (!parsed.ok) return { error: Object.values(parsed.errors)[0] ?? "Invalid template input." };
    await scope.cartTemplates.update(templateId, {
      name: parsed.data.name,
      cartMode: "SLIDE_DRAWER",
      status: parsed.data.status,
      isDefault: parsed.data.status === "ACTIVE",
    });
    const sync = await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, message: `Template settings saved.${sync.warning ? ` (${sync.warning})` : ""}` };
  }

  if (intent === "save-design") {
    const parsed = parseCartDesignInput(formData);
    if (!parsed.ok) return { error: Object.values(parsed.errors)[0] ?? "Invalid design settings." };
    await scope.cartTemplates.update(templateId, {
      designJson: parsed.data as unknown as Record<string, unknown>,
    });
    const sync =
      existing.status === "ACTIVE"
        ? await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null)
        : null;
    return {
      ok: sync ? sync.ok : true,
      warning: sync?.warning ?? null,
      message: sync?.warning
        ? `Cart design settings saved (${sync.warning}).`
        : "Cart design settings saved.",
    };
  }

  if (intent === "toggle-sticky") {
    const nextSticky = String(formData.get("nextSticky") ?? "") === "true";
    const sync = await setTemplatesStickyEnabled(admin, scope, shop.shopifyGid ?? null, [templateId], nextSticky);
    return {
      ok: sync.ok,
      warning: sync.warning ?? null,
      message: nextSticky ? "Floating sticky cart icon enabled." : "Floating sticky cart icon hidden. Header cart icon opens drawer.",
    };
  }

  if (intent === "reset-green-design") {
    await scope.cartTemplates.update(templateId, {
      designJson: DEFAULT_CART_DESIGN as unknown as Record<string, unknown>,
    });
    if (existing.status === "ACTIVE") await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, message: "Applied Clean Green default theme & synced to Shopify." };
  }

  if (intent === "save-custom-css") {
    const css = String(formData.get("customCss") ?? "");
    const saved = await scope.cartTemplates.saveCustomCss(templateId, css);
    if (!saved.ok) {
      if (saved.reason === "PRO_REQUIRED") return Response.json({ error: "Custom CSS requires the Pro plan." }, { status: 403 });
      return Response.json({ error: "Cart template not found." }, { status: 404 });
    }
    if (existing.status === "ACTIVE") await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, message: "Template Custom CSS saved." };
  }

  if (intent === "add-widget") {
    const wt = parseWidgetType(String(formData.get("widgetType") ?? ""));
    if (!wt) return { error: "Invalid widget type." };
    const created = await scope.cartWidgets.add(templateId, wt);
    if (!created) return { error: "Failed to add widget." };
    if (existing.status === "ACTIVE") await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, selectedWidgetId: created.id, message: "Module enabled." };
  }

  if (intent === "toggle-widget") {
    const widgetId = String(formData.get("widgetId") ?? "");
    const nextEnabled = String(formData.get("nextEnabled") ?? "") === "true";
    const subFeature = String(formData.get("subFeature") ?? "");
    const SUB_FEATURE_PAIRS: Record<string, { otherKey: string; label: string; defaultOther: boolean }> = {
      showPaymentIcons: { otherKey: "showTrustBar", label: "Express Payments", defaultOther: true },
      showTrustBar: { otherKey: "showPaymentIcons", label: "Trust Badges", defaultOther: true },
      enableSubscriptionUpgrade: { otherKey: "enableProductAddon", label: "Subscription Upgrades", defaultOther: false },
      enableProductAddon: { otherKey: "enableSubscriptionUpgrade", label: "Add-ons", defaultOther: false },
    };
    const meta = SUB_FEATURE_PAIRS[subFeature];
    if (meta) {
      const curWidget = existing.widgets.find((w) => w.id === widgetId);
      if (!curWidget) return { error: "Module not found." };
      const curCfg = (curWidget.configJson ?? {}) as Record<string, unknown>;
      const otherVal = curCfg[meta.otherKey];
      const otherOn = curWidget.enabled && (meta.defaultOther ? otherVal !== false : Boolean(otherVal));
      const nextCfg = {
        ...curCfg,
        [subFeature]: nextEnabled,
        ...(curWidget.enabled ? {} : { [meta.otherKey]: false }),
      };
      await scope.cartWidgets.update(widgetId, {
        enabled: nextEnabled || otherOn,
        configJson: nextCfg,
      });
      if (existing.status === "ACTIVE") await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
      return { ok: true, selectedWidgetId: widgetId, message: `${meta.label} ${nextEnabled ? "enabled" : "disabled"}.` };
    }
    const curPlain = existing.widgets.find((w) => w.id === widgetId);
    if (!curPlain) return { error: "Module not found." };
    const enforcedEnabled = curPlain.widgetType === "CART_ITEMS" ? true : nextEnabled;
    await scope.cartWidgets.update(widgetId, { enabled: enforcedEnabled });
    if (existing.status === "ACTIVE") await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, selectedWidgetId: widgetId, message: enforcedEnabled ? "Module enabled." : "Module disabled (Draft)." };
  }

  if (intent === "update-widget") {
    const widgetId = String(formData.get("widgetId") ?? "");
    const wt = parseWidgetType(String(formData.get("widgetType") ?? ""));
    if (!wt || !widgetId) return { error: "Missing module identifier." };
    const parsed = parseWidgetUpdateInput(wt, formData);
    if (!parsed.ok) return { error: Object.values(parsed.errors)[0] ?? "Invalid module settings." };
    const quota = await checkWidgetPlanLimits(
      scope,
      wt,
      parsed.data.configJson as Record<string, unknown>,
    );
    if (!quota.allowed) {
      return Response.json({ error: quota.reason }, { status: 403 });
    }
    await scope.cartWidgets.update(widgetId, {
      title: parsed.data.title,
      enabled: parsed.data.enabled,
      configJson: parsed.data.configJson,
    });
    const sync =
      existing.status === "ACTIVE"
        ? await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null)
        : null;
    return {
      ok: sync ? sync.ok : true,
      warning: sync?.warning ?? null,
      selectedWidgetId: widgetId,
      message: sync?.warning
        ? `Saved ${parsed.data.title} (${sync.warning}).`
        : `Saved ${parsed.data.title}.`,
    };
  }

  if (intent === "remove-widget") {
    const widgetId = String(formData.get("widgetId") ?? "");
    await scope.cartWidgets.remove(widgetId);
    if (existing.status === "ACTIVE") await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, message: "Module removed." };
  }

  if (intent === "save-draft") {
    await scope.cartTemplates.update(templateId, { status: "DRAFT", isDefault: false });
    await clearTemplateShopifyDiscounts(admin, scope, templateId, true);
    const sync = await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, warning: sync.warning ?? null, message: `"${existing.name}" unpublished to Draft.` };
  }

  if (intent === "delete-cart") {
    await clearTemplateShopifyDiscounts(admin, scope, templateId, false);
    await scope.cartTemplates.remove(templateId);
    await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return redirect("/app#your-carts");
  }

  if (intent === "publish-sync") {
    await scope.cartTemplates.update(templateId, {
      cartMode: "SLIDE_DRAWER",
      status: "ACTIVE",
      isDefault: true,
    });
    const sync = await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return {
      ok: sync.ok,
      warning: sync.warning ?? null,
      message: sync.ok ? `Published "${existing.name}" to Storefront.` : `Published with note: ${sync.warning}`,
    };
  }

  if (intent === "toggle-discount") {
    const discountId = String(formData.get("discountId") ?? "");
    const res = await toggleTriggeredDiscountRule(admin, scope, shop.shopifyGid ?? null, discountId);
    if (!res.ok && res.warning) {
      return { ok: false, error: res.warning };
    }
    return {
      ok: res.ok,
      warning: res.warning ?? null,
      message:
        res.status === "DRAFT"
          ? "Discount moved to Draft & deactivated in Shopify."
          : "Discount activated & synced to Shopify.",
    };
  }

  if (intent === "delete-discount") {
    const discountId = String(formData.get("discountId") ?? "");
    const res = await deleteTriggeredDiscountRule(admin, scope, shop.shopifyGid ?? null, discountId);
    return {
      ok: true,
      warning: res.warning ?? null,
      message: "Discount deleted from Cartzen & Shopify.",
    };
  }

  return { error: "Unsupported Cart Editor action." };
};

interface SidebarItem {
  key: EditorModuleKey;
  label: string;
  widgetType?: CartWidgetTypeValue;
  subFeature?: WidgetFeature;
  toggle?: boolean;
}

const DRAWER_MODULES: SidebarItem[] = [
  { key: "design", label: "General" },
  { key: "header", label: "Top bar", widgetType: "HEADER", toggle: true },
  { key: "announcements", label: "Timer", widgetType: "COUNTDOWN_TIMER", toggle: true },
  { key: "tiered_rewards", label: "Promotions progress bar", widgetType: "PROGRESS_BAR", toggle: true },
  { key: "recommendations", label: "Products in cart", widgetType: "CART_ITEMS" },
  { key: "upsells", label: "Product upsell", widgetType: "PRODUCT_UPSELL", toggle: true },
  { key: "trust_badges", label: "Trust badges", widgetType: "TRUST_BADGES", toggle: true, subFeature: "showTrustBar" },
];

const FOOTER_MODULES: SidebarItem[] = [
  { key: "footer_style", label: "Footer style" },
  { key: "addons", label: "Upsell toggle", widgetType: "CHECKOUT_ADDONS" },
  { key: "notes", label: "Order notes", widgetType: "CHECKOUT_ADDONS" },
  { key: "discount_codes", label: "Discount code", widgetType: "DISCOUNT_BOX", toggle: true },
  { key: "discount_rows", label: "Discounts row" },
  { key: "subtotal", label: "Subtotal row" },
  { key: "checkout", label: "Checkout button", widgetType: "CHECKOUT_BUTTON", toggle: true },
  { key: "express_payments", label: "Payment methods", widgetType: "TRUST_BADGES", toggle: true, subFeature: "showPaymentIcons" },
  { key: "secondary", label: "Secondary button", widgetType: "CHECKOUT_BUTTON" },
];

const ADDITIONAL_MODULES: SidebarItem[] = [
  { key: "discounts", label: "Automatic discount rules" },
  { key: "settings", label: "Cart settings" },
];

const EMPTY_CART_MODULE: SidebarItem = {
  key: "empty_cart",
  label: "Empty cart",
  widgetType: "CART_ITEMS",
};

const EDITOR_MODULES = [...DRAWER_MODULES, EMPTY_CART_MODULE, ...FOOTER_MODULES, ...ADDITIONAL_MODULES,
  { key: "subscriptions", label: "Subscriptions", widgetType: "CHECKOUT_ADDONS", toggle: true, subFeature: "enableSubscriptionUpgrade" } satisfies SidebarItem,
];

function EditorModuleSwitch({
  label, enabled, disabled, onToggle,
}: {
  label: string;
  enabled: boolean;
  disabled: boolean;
  onToggle: (enabled: boolean) => void;
}) {
  const switchRef = useRef<HTMLElementTagNameMap["s-switch"]>(null);
  useEffect(() => {
    const control = switchRef.current;
    if (!control) return;
    if (customElements.get("s-switch")) control.checked = enabled;
    const change = () => {
      if (!disabled) onToggle(control.checked);
    };
    control.addEventListener("change", change);
    return () => control.removeEventListener("change", change);
  }, [disabled, enabled, onToggle]);

  return (
    <s-switch ref={switchRef} label={`Enable ${label}`} labelAccessibilityVisibility="exclusive"
      checked={enabled || undefined} disabled={disabled || undefined} />
  );
}

export default function VisualCartEditorPage() {
  const { template, allTemplates, storeProducts, currencyCode, acceptedPayments, productsError, syncWarning, canCustomCss, triggeredDiscounts } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const navigate = useNavigate();
  const isBusy = navigation.state !== "idle";
  const saving = navigation.formData?.get("intent") === "save-editor";

  const submit = useSubmit();
  const editorRef = useRef<HTMLDivElement>(null);
  const [activeModule, setActiveModule] = useState<EditorModuleKey | null>(null);
  const [openedModules, setOpenedModules] = useState<EditorModuleKey[]>([]);
  const [footerOpen, setFooterOpen] = useState(false);
  const [designTab, setDesignTab] = useState<"settings" | "style">("settings");
  const [editRevision, setEditRevision] = useState(0);
  const [dirtySections, setDirtySections] = useState<string[]>([]);
  const [compactView, setCompactView] = useState<"settings" | "preview">("settings");
  const [liveConfig, setLiveConfig] = useState<Record<string, Record<string, unknown>>>({});
  const [liveDesign, setLiveDesign] = useState<Partial<CartDesignConfig>>({});
  const [added, setAdded] = useState<CartWidgetTypeValue[]>([]);
  const [toggles, setToggles] = useState<z.infer<typeof editorPayload>["toggles"]>([]);
  const [draftStatus, setDraftStatus] = useState<typeof template.status>();
  const [draftSticky, setDraftSticky] = useState<boolean>();
  const [resetDesign, setResetDesign] = useState(false);
  const [designRevision, setDesignRevision] = useState(0);
  const [draftOrder, setDraftOrder] = useState<CartWidgetTypeValue[]>();
  const hasEdits = Boolean(dirtySections.length || added.length || toggles.length || draftOrder || draftStatus || draftSticky !== undefined || resetDesign);
  const savedDesign = parseCartDesign(template.designJson);

  function discardEdits() {
    setLiveConfig({});
    setLiveDesign({});
    setDirtySections([]);
    setToggles([]);
    setAdded([]);
    setDraftOrder(undefined);
    setDraftStatus(undefined);
    setDraftSticky(undefined);
    setResetDesign(false);
    setOpenedModules(activeModule ? [activeModule] : []);
    setEditRevision((revision) => revision + 1);
  }

  const [previousAction, setPreviousAction] = useState(actionData);
  if (previousAction !== actionData) {
    setPreviousAction(actionData);
    if (actionData && "savedEditor" in actionData && actionData.savedEditor) discardEdits();
  }

  function markDirty(section: string) {
    setDirtySections((previous) => previous.includes(section) ? previous : [...previous, section]);
  }

  const patchDesign = (patch: Partial<CartDesignConfig>, section = "design") => {
    markDirty(section);
    setLiveDesign((previous) => ({ ...previous, ...patch }));
  };

  const nextPosition = Math.max(-1, ...template.widgets.map((widget) => widget.position)) + 1;
  const baseWidgets: PreviewWidget[] = [
    ...template.widgets.map((widget) => ({
      ...widget, configJson: (widget.configJson ?? {}) as Record<string, unknown>,
    })),
    ...added.map((type, index) => newEditorWidget(type, nextPosition + index)),
  ];
  const bodyTypes = DRAWER_WIDGET_TYPES.filter((type) => baseWidgets.some((widget) => widget.widgetType === type));
  const bodyOrder = draftOrder ?? savedDesign.drawerWidgetOrder;
  const orderedBodyTypes: CartWidgetTypeValue[] = [
    ...(bodyOrder ?? baseWidgets.map((widget) => widget.widgetType)).filter((type) => bodyTypes.some((bodyType) => bodyType === type)),
    ...bodyTypes,
  ].filter((type, index, types) => types.indexOf(type) === index);

  // Legacy after-products timers were rendered as part of the items block.
  const timer = baseWidgets.find((widget) => widget.widgetType === "COUNTDOWN_TIMER");
  const displayedBodyOrder = !bodyOrder && timer && (liveConfig[timer.id]?.position ?? timer.configJson.position) === "after_products"
    ? reorderWidgets(orderedBodyTypes, "COUNTDOWN_TIMER", "CART_ITEMS", true)
    : orderedBodyTypes;
  const design = {
    ...(resetDesign ? DEFAULT_CART_DESIGN : savedDesign),
    ...liveDesign,
    ...(draftSticky === undefined ? {} : { stickyCartEnabled: draftSticky }),
    ...(bodyOrder ? { drawerWidgetOrder: displayedBodyOrder } : {}),
  };

  const previewWidgets: PreviewWidget[] = baseWidgets.map((widget) => {
    const configJson = { ...widget.configJson, ...liveConfig[widget.id] };
    const edited = {
      ...widget, configJson,
      enabled: widget.enabled || (widget.widgetType === "CHECKOUT_ADDONS" && Boolean(liveConfig[widget.id]) &&
        Boolean(configJson.enableProductAddon || configJson.enableTermsCheckbox || configJson.enableOrderNote)),
      position: bodyOrder ? drawerWidgetPosition(widget.widgetType, displayedBodyOrder, widget.position) : widget.position,
    };
    return toggles.filter((toggle) => toggle.type === widget.widgetType)
      .reduce((current, toggle) => applyWidgetToggle(current, toggle.enabled, toggle.feature), edited);
  });
  const widgetFor = (item: SidebarItem) => previewWidgets.find((widget) => widget.widgetType === item.widgetType);
  const activeItem = EDITOR_MODULES.find((item) => item.key === activeModule);
  const activeWidget = activeItem ? widgetFor(activeItem) : undefined;
  const canLeaveEditor = () => !hasEdits || window.confirm("Discard your unsaved cart changes?");

  const openModule = (next: EditorModuleKey | null) => {
    setActiveModule(next);
    if (next) setOpenedModules((previous) => previous.includes(next) ? previous : [...previous, next]);
    if (FOOTER_MODULES.some((item) => item.key === next)) setFooterOpen(true);
    setCompactView("settings");
    return true;
  };

  const moveWidget = (source: CartWidgetTypeValue, target: CartWidgetTypeValue, after: boolean) => {
    const next = reorderWidgets(displayedBodyOrder, source, target, after);
    if (next !== displayedBodyOrder) setDraftOrder(next);
  };

  const reorder = useWidgetReorder(displayedBodyOrder, moveWidget);

  function saveEditor() {
    if (isBusy || !hasEdits) return;
    const forms = [];
    for (const section of dirtySections) {
      const form = editorRef.current?.querySelector<HTMLFormElement>(`form[data-editor-section="${section}"]`);
      if (!form) continue;
      if (!form.checkValidity()) {
        openModule(section === "custom-css" ? "settings" : section as EditorModuleKey);
        requestAnimationFrame(() => form.reportValidity());
        return;
      }
      forms.push({ section, entries: Array.from(new FormData(form), ([name, value]) => [name, String(value)]) });
    }
    void submit({
      intent: "save-editor",
      draft: JSON.stringify({
        forms, added, toggles, status: draftStatus, stickyEnabled: draftSticky, resetDesign,
        order: draftOrder || (bodyOrder && added.some((type) => displayedBodyOrder.includes(type))) ? displayedBodyOrder : undefined,
      }),
    }, { method: "post" });
  }

  const isModuleDisabled = (item: SidebarItem): boolean => {
    if (!item.widgetType) return false;
    const w = widgetFor(item);
    if (!w || !w.enabled) return true;
    const c = w.configJson as Record<string, unknown>;
    if (item.key === "subscriptions") return !c.enableSubscriptionUpgrade;
    if (item.key === "notes") return c.enableOrderNote === false;
    if (item.key === "addons") return !c.enableProductAddon && !c.enableTermsCheckbox;
    if (item.key === "trust_badges") return c.showTrustBar === false;
    if (item.key === "express_payments") return c.showPaymentIcons === false;
    return false;
  };

  const handleSelectWidgetFromPreview = (wid: string) => {
    const w = previewWidgets.find((x) => x.id === wid);
    if (!w) return;
    const map: Partial<Record<CartWidgetTypeValue, EditorModuleKey>> = {
      HEADER: "header",
      CART_ITEMS: "recommendations",
      COUNTDOWN_TIMER: "announcements",
      PROGRESS_BAR: "tiered_rewards",
      PRODUCT_UPSELL: "upsells",
      CHECKOUT_ADDONS: "addons",
      DISCOUNT_BOX: "discount_codes",
      TRUST_BADGES: "trust_badges",
      CHECKOUT_BUTTON: "checkout",
    };
    const module = map[w.widgetType];
    if (module && openModule(module)) {
      requestAnimationFrame(() => {
        document.getElementById(`cartzen-module-${module}`)?.scrollIntoView({ block: "nearest" });
      });
    }
  };

  const hasBanners = Boolean(
    (actionData && "message" in actionData && actionData.message) ||
      (actionData && "error" in actionData && actionData.error) ||
      productsError ||
      (syncWarning && !(actionData && "warning" in actionData && actionData.warning)),
  );

  function renderModuleBody(activeItem: SidebarItem) {
    const activeModule = activeItem.key;
    const activeWidget = widgetFor(activeItem);
    const missingWidgetType = activeWidget ? undefined : activeItem.widgetType;
    return activeModule === "footer_style" ? (
      <form data-editor-section={activeModule} className="cartzen-editor-fields">
        <div className="icart-grid-2">
          <ColorSwatchField label="Background" name="footerBgColor" defaultValue={design.footerBgColor ?? design.cardColor} onChange={(footerBgColor) => patchDesign({ footerBgColor }, "footer_style")} />
          <ColorSwatchField label="Text" name="footerTextColor" defaultValue={design.footerTextColor ?? design.headingColor} onChange={(footerTextColor) => patchDesign({ footerTextColor }, "footer_style")} />
        </div>
        <EditorRangeField name="footerSpacingPx" label="Vertical spacing" min={0} max={50} value={design.footerSpacingPx ?? 10} onChange={(footerSpacingPx) => patchDesign({ footerSpacingPx }, "footer_style")} />
      </form>
    ) : activeModule === "discount_rows" || activeModule === "subtotal" ? (
      <form data-editor-section={activeModule} className="cartzen-editor-fields">
        {activeModule === "subtotal" ? (
          <label className="icart-check"><input type="checkbox" name="enableSubtotalLine" checked={design.enableSubtotalLine !== false}
            onChange={(event) => patchDesign({ enableSubtotalLine: event.currentTarget.checked }, "subtotal")} /> Show subtotal row</label>
        ) : (
          <label className="icart-check"><input type="checkbox" name="showDiscountRows" checked={design.showDiscountRows !== false}
            onChange={(event) => patchDesign({ showDiscountRows: event.currentTarget.checked }, "discount_rows")} /> Show discounts row</label>
        )}
      </form>
    ) : activeModule === "design" ? (
      <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
        <form
          key={designRevision}
          data-editor-section="design"
          className="icart-field-stack"
          style={{ gap: "16px" }}
        >
          <input type="hidden" name="hasGeneralToggles" value="1" />
          {design.stickyCartEnabled ? <input type="hidden" name="stickyCartEnabled" value="on" /> : null}
          <input type="hidden" name="stickyCartPosition" value={design.stickyCartPosition} />
          <input type="hidden" name="stickyCartBgColor" value={design.stickyCartBgColor} />
          <input type="hidden" name="stickyCartIconStyle" value={design.stickyCartIconStyle ?? "bag"} />
          <input type="hidden" name="stickyCartCustomIconUrl" value={design.stickyCartCustomIconUrl ?? ""} />
          <input type="hidden" name="stickyCartIconColor" value={design.stickyCartIconColor ?? "#ffffff"} />
          <input type="hidden" name="stickyCartBadgeBgColor" value={design.stickyCartBadgeBgColor ?? "#111827"} />
          <input type="hidden" name="stickyCartBadgeTextColor" value={design.stickyCartBadgeTextColor ?? "#ffffff"} />
          <input type="hidden" name="stickyCartDevice" value={design.stickyCartDevice ?? "all"} />

          <div className="cartzen-editor-segment" role="group" aria-label="Drawer design view">
            <button type="button" aria-pressed={designTab === "settings"} onClick={() => setDesignTab("settings")}><EditorIcon name="settings" /> Settings</button>
            <button type="button" aria-pressed={designTab === "style"} onClick={() => setDesignTab("style")}><EditorIcon name="palette" /> Style</button>
          </div>
          <div className="cartzen-editor-fields" hidden={designTab !== "settings"}>
            <s-section heading="Cart behavior">
              <label className="icart-check">
                <input
                  type="checkbox"
                  name="autoOpenOnAdd"
                  defaultChecked={design.autoOpenOnAdd}
                  onChange={(event) => patchDesign({ autoOpenOnAdd: event.target.checked })}
                />
                <span>Open the drawer when a product is added</span>
              </label>
            </s-section>
          <s-section heading="Prices and subtotal">
            <s-stack gap="base">
              <label className="icart-check">
                <input
                  type="checkbox"
                  name="showStrikethroughPrices"
                  defaultChecked={design.showStrikethroughPrices !== false}
                  onChange={(e) => patchDesign({ showStrikethroughPrices: e.target.checked })}
                />
                <span>Show strikethrough prices</span>
              </label>

            </s-stack>
          </s-section>
          </div>
          <div className="cartzen-editor-fields" hidden={designTab !== "style"}>
          <s-section heading="Typography">
            <s-stack gap="base">
              <label className="icart-check">
                <input
                  type="checkbox"
                  name="inheritThemeFonts"
                  defaultChecked={Boolean(design.inheritThemeFonts)}
                  onChange={(e) => patchDesign({ inheritThemeFonts: e.target.checked })}
                />
                <span>Inherit fonts from theme</span>
              </label>
              <label className="icart-field">
                Font Family (Google Fonts)
                <select
                  name="fontFamily"
                  defaultValue={normalizeGoogleFontFamily(design.fontFamily)}
                  className="icart-select"
                  onChange={(e) => patchDesign({ fontFamily: normalizeGoogleFontFamily(e.target.value) })}
                >
                  {GOOGLE_FONT_OPTIONS.map((font) => (
                    <option key={font} value={font}>
                      {font}
                    </option>
                  ))}
                </select>
              </label>
            </s-stack>
          </s-section>
          <s-section heading="Drawer layout">
            <s-stack gap="base">
              <div className="icart-grid-2">
                <label className="icart-field">
                  Desktop Width
                  <select
                    name="desktopWidthMode"
                    defaultValue={design.desktopWidthMode ?? "default"}
                    className="icart-select"
                    onChange={(e) => {
                      const mode = e.target.value as CartDesignConfig["desktopWidthMode"];
                      const drawerWidthPx = mode === "narrow" ? 380 : mode === "wide" ? 520 : 460;
                      patchDesign({ desktopWidthMode: mode, drawerWidthPx });
                    }}
                  >
                    <option value="default">Default (460px)</option>
                    <option value="narrow">Narrow (380px)</option>
                    <option value="wide">Wide (520px)</option>
                  </select>
                </label>
                <label className="icart-field">
                  Mobile Width
                  <select
                    name="mobileWidthMode"
                    defaultValue={design.mobileWidthMode ?? "full"}
                    className="icart-select"
                    onChange={(e) =>
                      patchDesign({
                        mobileWidthMode: e.target.value === "compact" ? "compact" : "full",
                      })
                    }
                  >
                    <option value="full">Full (100%)</option>
                    <option value="compact">Compact (92%)</option>
                  </select>
                </label>
              </div>
              <label className="icart-field">
                Mobile Cart Style
                <select
                  name="mobileDrawerPosition"
                  defaultValue={design.mobileDrawerPosition ?? "drawer"}
                  className="icart-select"
                  onChange={(e) =>
                    patchDesign({
                      mobileDrawerPosition: e.target.value === "bottom" ? "bottom" : "drawer",
                    })
                  }
                >
                  <option value="drawer">Slide Drawer (Default)</option>
                  <option value="bottom">Bottom Sheet</option>
                </select>
              </label>
            </s-stack>
          </s-section>

          <s-section heading="Colors">
            <div className="icart-grid-2">
              <ColorSwatchField label="Background Color" name="backgroundColor" defaultValue={design.backgroundColor} onChange={(backgroundColor) => patchDesign({ backgroundColor })} />
              <ColorSwatchField label="Heading Color" name="headingColor" defaultValue={design.headingColor} onChange={(headingColor) => patchDesign({ headingColor })} />
              <ColorSwatchField label="Cart Accent Color" name="accentColor" defaultValue={design.accentColor} onChange={(accentColor) => patchDesign({ accentColor })} />
              <ColorSwatchField label="Cart Text Color" name="textColor" defaultValue={design.textColor} onChange={(textColor) => patchDesign({ textColor })} />
              <ColorSwatchField label="Savings Text Color" name="savingsTextColor" defaultValue={design.savingsTextColor ?? "#008060"} onChange={(savingsTextColor) => patchDesign({ savingsTextColor })} />
              <ColorSwatchField label="Checkout Button Color" name="buttonBgColor" defaultValue={design.buttonBgColor} onChange={(buttonBgColor) => patchDesign({ buttonBgColor })} />
              <ColorSwatchField label="Button Text Color" name="buttonTextColor" defaultValue={design.buttonTextColor} onChange={(buttonTextColor) => patchDesign({ buttonTextColor })} />
              <ColorSwatchField label="Cart Surface Color" name="cardColor" defaultValue={design.cardColor} onChange={(cardColor) => patchDesign({ cardColor })} />
              <ColorSwatchField label="Borders" name="borderColor" defaultValue={design.borderColor} onChange={(borderColor) => patchDesign({ borderColor })} />
            </div>
          </s-section>
          </div>
        </form>
      </div>
    ) : activeModule === "discounts" ? (
      <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
        <div className="upcart-mod-header">
          <div>
            <s-heading>Discounts</s-heading>
            <p className="upcart-mod-sub">
              Triggered discounts and promo offers apply automatically across your cart drawer.
            </p>
          </div>
          <s-button href="/app/offers" icon="plus">Create discount</s-button>
        </div>
        {triggeredDiscounts.length === 0 ? (
          <div style={{ background: "#f7f7f7", border: "1px solid #e5e5e5", borderRadius: "8px", padding: "36px 24px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: "10px", color: "#525252" }}>
            <EditorIcon name="discounts" size={20} />
            <span style={{ fontSize: "13px" }}>No triggered discount rules configured yet.</span>
          </div>
        ) : (
          <div className="icart-field-stack">
            {triggeredDiscounts.map((d) => {
              const method = resolveTriggeredDiscountMethod(d);
              const rewardSummary =
                d.rewardType === "FREE_SHIPPING"
                  ? "Free shipping"
                  : d.rewardType === "FREE_GIFT"
                    ? "Free gift"
                    : d.rewardType === "PERCENTAGE"
                      ? `${d.rewardValue}% off`
                      : `${formatMoneyCents(d.rewardValue, currencyCode)} off`;
              return (
                <div key={d.id} className="upcart-ladder-card" style={{ cursor: "default", flexWrap: "wrap" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: "180px", flex: "1 1 200px" }}>
                    <strong>{d.code} · {d.title}</strong>
                    <span style={{ fontSize: "12px", color: "#525252" }}>
                      {method === "CODE" ? "Promo Code" : "Automatic"} · {rewardSummary} · Min {formatMoneyCents(d.triggerMinCents, currencyCode)}
                      {method === "CODE" ? (d.shopifyDiscountId ? " · Synced in Shopify Admin" : " · Pending Shopify sync") : " · Via Cartzen Rewards"}
                    </span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span className={`cfg-pill ${d.status === "ACTIVE" ? "cfg-pill-success" : "cfg-pill-muted"}`}>{d.status}</span>
                    <Form method="post">
                      <input type="hidden" name="intent" value="toggle-discount" />
                      <input type="hidden" name="discountId" value={d.id} />
                      <button type="submit" className="upcart-carts-btn-outline" disabled={isBusy}>
                        {d.status === "ACTIVE" ? "Move to Draft" : "Activate"}
                      </button>
                    </Form>
                    <Form method="post">
                      <input type="hidden" name="intent" value="delete-discount" />
                      <input type="hidden" name="discountId" value={d.id} />
                      <button
                        type="submit"
                        className="upcart-carts-btn-outline upcart-carts-btn-danger"
                        disabled={isBusy}
                      >
                        Delete
                      </button>
                    </Form>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    ) : activeModule === "settings" ? (
      <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        <s-section heading="Cart details">
          <form data-editor-section="settings" className="icart-field-stack">
            <input type="hidden" name="cartMode" value="SLIDE_DRAWER" />
            <label className="icart-field">Cart Name<input type="text" name="name" defaultValue={template.name} className="icart-input" /></label>
            <label className="icart-field">
              Status
              <select name="status" value={draftStatus ?? template.status} className="icart-select" onChange={(event) => {
                const status = event.target.value === "ACTIVE" ? "ACTIVE" : "DRAFT";
                setDraftStatus(status === template.status ? undefined : status);
              }}>
                {CART_STATUSES.map((s) => (
                  <option key={s} value={s}>{s === "ACTIVE" ? "Active (deactivates other carts)" : "Inactive (Draft)"}</option>
                ))}
              </select>
            </label>
          </form>
        </s-section>

        <s-section heading="Custom CSS">
          {!canCustomCss ? (
            <ProFeatureGate title="Template Custom CSS" requiredPlan="Pro" description="Upgrade to Pro in Settings to add custom CSS overrides." />
          ) : (
            <form data-editor-section="custom-css" className="icart-field-stack">
              <label className="icart-field">Custom CSS (Pro)<textarea name="customCss" rows={4} defaultValue={template.customCss ?? ""} className="icart-textarea" /></label>
            </form>
          )}
        </s-section>
      </div>
    ) : activeWidget && activeItem ? (
      <WidgetInspectorPanel
        key={`${activeWidget.id}-${activeModule}`}
        widget={activeWidget}
        activeModule={activeItem.key}
        title={activeItem.label}
        storeProducts={storeProducts}
        currencyCode={currencyCode}
        acceptedPayments={acceptedPayments}
        useDrawerOrder={Boolean(bodyOrder)}
        design={design}
        onLiveConfigChange={(wid, cfgJson) => {
          markDirty(activeModule);
          setLiveConfig((previous) => ({ ...previous, [wid]: { ...previous[wid], ...cfgJson } }));
        }}
      />
    ) : missingWidgetType && activeItem ? (
      <s-section accessibilityLabel={activeItem.label}>
        <s-stack gap="base">
          <s-text color="subdued">Add this section to configure it for this cart.</s-text>
          <s-button variant="primary" disabled={isBusy || undefined} onClick={() => {
            setAdded((previous) => previous.includes(missingWidgetType) ? previous : [...previous, missingWidgetType]);
          }}>Add section</s-button>
        </s-stack>
      </s-section>
    ) : null;
  }

  function renderModule(item: SidebarItem, inline = false) {
    const expanded = activeModule === item.key;
    const widget = widgetFor(item);
    const type = item.widgetType;
    const orderIndex = type && !inline && item.key !== "empty_cart" ? displayedBodyOrder.indexOf(type) : -1;
    const movable = Boolean(widget && orderIndex >= 0);
    return (
      <section key={item.key} className="cartzen-editor-module" data-expanded={expanded} data-inline={inline} data-footer-style={item.key === "footer_style" || undefined}
        data-movable={movable || undefined}
      >
        <div className="cartzen-editor-module-header">
          {movable && type ? (
            <button type="button" className="cartzen-editor-drag-handle" disabled={isBusy}
              aria-label={`Reorder ${item.label}, position ${orderIndex + 1} of ${displayedBodyOrder.length}`}
              aria-keyshortcuts="ArrowUp ArrowDown"
              onPointerDown={(event) => reorder.start(event, type)}
              onPointerMove={reorder.move}
              onPointerUp={(event) => reorder.finish(true, event.pointerId, event.clientY)}
              onPointerCancel={(event) => reorder.finish(false, event.pointerId)}
              onLostPointerCapture={(event) => reorder.finish(false, event.pointerId)}
              onKeyDown={(event) => {
                if (event.key === "Escape") reorder.finish(false);
                if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                event.preventDefault();
                const after = event.key === "ArrowDown";
                const target = displayedBodyOrder[orderIndex + (after ? 1 : -1)];
                if (target) {
                  moveWidget(type, target, after);
                  const handle = event.currentTarget;
                  requestAnimationFrame(() => handle.focus());
                }
              }}
            >
              <span aria-hidden="true">⠿</span>
            </button>
          ) : null}
          <h2>
            <button
              type="button"
              className="cartzen-editor-module-trigger"
              aria-expanded={expanded}
              aria-controls={`cartzen-module-${item.key}`}
              disabled={isBusy}
              onClick={() => openModule(expanded ? null : item.key)}
            >
              <span className="cartzen-editor-chevron" aria-hidden="true" />
              <span className="cartzen-editor-module-icon">
                <EditorIcon name={item.key === "design" ? "settings" : item.key} size={17} />
              </span>
              {item.label}
            </button>
          </h2>
          {widget && item.toggle ? (
            <EditorModuleSwitch
              label={item.label}
              enabled={!isModuleDisabled(item)}
              disabled={isBusy}
              onToggle={(enabled) => {
                setToggles((previous) => [
                  ...previous.filter((toggle) => toggle.type !== widget.widgetType || toggle.feature !== item.subFeature),
                  { type: widget.widgetType, enabled, feature: item.subFeature },
                ]);
              }}
            />
          ) : null}
          {item.key === "design" ? (
            <button type="button" className="cartzen-editor-pill" onClick={() => {
              if (openModule("design")) setDesignTab("style");
            }} disabled={isBusy}>
              <EditorIcon name="palette" /> Brand colors
            </button>
          ) : null}
        </div>
        <div id={`cartzen-module-${item.key}`} hidden={!expanded}>
          {openedModules.includes(item.key) ? (
            <div
              key={editRevision}
              className="cartzen-editor-module-body"
              onChange={(event) => {
                if (!(event.target instanceof HTMLElement)) return;
                const section = event.target.closest<HTMLFormElement>("form[data-editor-section]")?.dataset.editorSection;
                if (section && !(event.target instanceof HTMLSelectElement && event.target.name === "status")) markDirty(section);
              }}
              onSubmit={(event) => {
                if (event.target instanceof HTMLFormElement && event.target.dataset.editorSection) event.preventDefault();
              }}
            >
              <fieldset className="cartzen-editor-fields-container" disabled={saving}>
                {renderModuleBody(item)}
              </fieldset>
            </div>
          ) : null}
        </div>
      </section>
    );
  }

  const availableModules = EDITOR_MODULES.filter((item) => item.widgetType && !widgetFor(item));
  const isPublished = (draftStatus ?? template.status) === "ACTIVE";
  const publication = isPublished
    ? {
        label: "Live",
        pendingLabel: "Publish on save",
        description: "This cart is published.",
        pendingDescription: "Save changes to publish this cart.",
      }
    : {
        label: "Draft",
        pendingLabel: "Draft on save",
        description: "Shoppers can’t see this cart on your storefront.",
        pendingDescription: "Save changes to take this cart offline.",
      };
  const publicationLabel = draftStatus
    ? publication.pendingLabel
    : publication.label;
  const publicationDescription = draftStatus
    ? publication.pendingDescription
    : publication.description;
  const saveControls = (
    <>
      <button type="button" className="cartzen-editor-pill" disabled={!hasEdits || isBusy} onClick={discardEdits}>
        Discard changes
      </button>
      <button
        type="button"
        onClick={saveEditor}
        className="cartzen-editor-pill cartzen-editor-primary"
        disabled={!hasEdits || isBusy}
      >
        {saving ? "Saving…" : "Save"}
      </button>
    </>
  );

  return (
    <div className="cartzen-config-editor" ref={editorRef}>
      <TitleBar title={template.name}>
        <button
          type="button"
          variant="breadcrumb"
          onClick={() => {
            if (canLeaveEditor()) navigate("/app#your-carts");
          }}
        >
          Your carts
        </button>
        <button
          type="button"
          variant="primary"
          disabled={!hasEdits || isBusy}
          onClick={saveEditor}
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          disabled={!hasEdits || isBusy}
          onClick={discardEdits}
        >
          Discard changes
        </button>
        <section {...({ label: "Cart actions" } as Record<string, string>)}>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setDraftSticky(!design.stickyCartEnabled)}
          >
            {design.stickyCartEnabled ? "Hide floating icon" : "Show floating icon"}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              setResetDesign(true);
              setDraftSticky(undefined);
              setLiveDesign({});
              setDirtySections((previous) => previous.filter((section) => section !== "design"));
              setDesignRevision((revision) => revision + 1);
            }}
          >
            Apply default theme
          </button>
          <button
            type="button"
            {...({ tone: "critical" } as Record<string, string>)}
            disabled={isBusy}
            onClick={() => {
              if (window.confirm(`Delete “${template.name}”?`)) {
                void submit({ intent: "delete-cart" }, { method: "post" });
              }
            }}
          >
            Delete cart
          </button>
        </section>
      </TitleBar>

      <div className="cartzen-editor-view-switch cartzen-editor-segment" role="group" aria-label="Editor view">
        <button type="button" aria-pressed={compactView === "settings"} onClick={() => setCompactView("settings")}>Settings</button>
        <button type="button" aria-pressed={compactView === "preview"} onClick={() => setCompactView("preview")}>Preview</button>
      </div>

      <div className="cartzen-editor-workspace" data-compact-view={compactView}>
        <div className="cartzen-editor-settings-pane" aria-label="Cart configuration">
          <div className="cartzen-editor-sections">
            <ThemeEmbedBanner compact />
            {hasBanners ? (
              <div className="cartzen-editor-messages">
                {actionData && "message" in actionData && actionData.message ? (
                  <s-banner tone={"warning" in actionData && actionData.warning ? "warning" : "success"} heading={actionData.message} />
                ) : null}
                {actionData && "error" in actionData && actionData.error ? <s-banner tone="critical" heading={actionData.error} /> : null}
                {productsError ? <s-banner tone="warning" heading={`Catalog notice: ${productsError}`} /> : null}
                {syncWarning && !(actionData && "warning" in actionData && actionData.warning) ? (
                  <s-banner tone="warning" heading={`Discount sync notice: ${syncWarning}`} />
                ) : null}
              </div>
            ) : null}

            <div className="cartzen-editor-cart-heading">
              <Link to="/app#your-carts" className="cartzen-editor-icon-button" aria-label="Back to Your carts" onClick={(event) => {
                if (!canLeaveEditor()) event.preventDefault();
              }}>
                <EditorIcon name="arrowLeft" size={18} />
              </Link>
              <h1>{template.name}</h1>
              <button type="button" className="cartzen-editor-icon-button" aria-label="Edit cart name" onClick={() => {
                if (openModule("settings")) requestAnimationFrame(() => editorRef.current?.querySelector<HTMLInputElement>('[data-editor-section="settings"] [name="name"]')?.focus());
              }}>
                <s-icon type="edit" />
              </button>
              <span className="cartzen-editor-heading-divider" />
              <div className="cartzen-editor-publication">
                <s-clickable
                  accessibilityLabel={`Cart status: ${publicationLabel}`}
                  borderRadius="base"
                  commandFor="cartzen-publication"
                  command="--toggle"
                  disabled={isBusy || undefined}
                  type="button"
                >
                  <span
                    className="cartzen-editor-publication-pill"
                    data-live={isPublished && !draftStatus}
                  >
                    <span
                      className="cartzen-editor-publication-dot"
                      aria-hidden="true"
                    />
                    {publicationLabel}
                    <s-icon type="chevron-down" size="small" />
                  </span>
                </s-clickable>
                <s-popover
                  id="cartzen-publication"
                  inlineSize="352px"
                  maxInlineSize="100%"
                >
                  <s-box padding="base">
                    <s-stack gap="small">
                      <s-stack
                        direction="inline"
                        gap="small-200"
                        alignItems="center"
                      >
                        <EditorModuleSwitch
                          label="cart"
                          enabled={isPublished}
                          disabled={isBusy}
                          onToggle={(enabled) => {
                            const status = enabled ? "ACTIVE" : "DRAFT";
                            setDraftStatus(
                              status === template.status ? undefined : status,
                            );
                          }}
                        />
                        <s-heading>
                          {isPublished ? "Cart is enabled" : "Cart is disabled"}
                        </s-heading>
                      </s-stack>
                      <s-text color="subdued">{publicationDescription}</s-text>
                    </s-stack>
                  </s-box>
                </s-popover>
              </div>
            </div>

            {DRAWER_MODULES.filter((item) => !item.widgetType || item.widgetType === "HEADER").map((item) => renderModule(item))}
            <div className="cartzen-editor-widget-list">
              {[
                ...displayedBodyOrder.map((type) => DRAWER_MODULES.find((item) => item.widgetType === type)!),
                ...DRAWER_MODULES.filter((item) => item.widgetType && item.widgetType !== "HEADER" && !widgetFor(item)),
              ].map((item) => renderModule(item))}
            </div>

            {renderModule(EMPTY_CART_MODULE)}

            <section className="cartzen-editor-module" data-expanded={footerOpen}>
              <div className="cartzen-editor-module-header">
                <h2>
                  <button type="button" className="cartzen-editor-module-trigger" aria-expanded={footerOpen} aria-controls="cartzen-editor-footer" onClick={() => {
                    if (footerOpen && FOOTER_MODULES.some((item) => item.key === activeModule) && !openModule(null)) return;
                    setFooterOpen(!footerOpen);
                  }}>
                    <span className="cartzen-editor-chevron" aria-hidden="true" />
                    <span className="cartzen-editor-module-icon"><EditorIcon name="sidebar" size={17} /></span>
                    Footer
                  </button>
                </h2>
              </div>
              <div className="cartzen-editor-module-body cartzen-editor-footer" id="cartzen-editor-footer" hidden={!footerOpen}>
                {FOOTER_MODULES.map((item) => renderModule(item, true))}
              </div>
            </section>

            {EDITOR_MODULES.filter((item) => SUBSCRIPTIONS_AVAILABLE && item.key === "subscriptions").map((item) => renderModule(item))}
            {ADDITIONAL_MODULES.map((item) => renderModule(item))}
            {availableModules.length ? (
              <div className="cartzen-editor-add-module">
                <s-button commandFor="cartzen-add-module" icon="plus-circle" disabled={isBusy || undefined}>Add module</s-button>
                <s-popover id="cartzen-add-module">
                  <s-box padding="small">
                    <s-stack gap="small">
                      {availableModules.map((item) => (
                        <s-button key={item.key} variant="tertiary" commandFor="cartzen-add-module" command="--hide" onClick={() => {
                          if (openModule(item.key)) requestAnimationFrame(() => document.getElementById(`cartzen-module-${item.key}`)?.scrollIntoView({ block: "nearest" }));
                        }}>
                          {item.label}
                        </s-button>
                      ))}
                    </s-stack>
                  </s-box>
                </s-popover>
              </div>
            ) : null}
          </div>
          <div className="cartzen-editor-actions cartzen-editor-bottom-actions">{saveControls}</div>
        </div>

        <CartLivePreview
          key={template.id}
          templateName={template.name}
          cartMode="SLIDE_DRAWER"
          designRaw={design}
          widgets={previewWidgets}
          storeProducts={storeProducts}
          currencyCode={currencyCode}
          acceptedPayments={acceptedPayments}
          triggeredDiscounts={triggeredDiscounts}
          selectedWidgetId={activeWidget?.id ?? null}
          isEditingEmptyCart={activeModule === "empty_cart"}
          onSelectWidget={handleSelectWidgetFromPreview}
          templatePicker={(
            <select className="cartzen-editor-pill" aria-label="Switch cart template" value={template.id} disabled={isBusy} onChange={(event) => {
              if (!canLeaveEditor()) return;
              if (hasEdits) discardEdits();
              setActiveModule(null);
              setOpenedModules([]);
              setFooterOpen(false);
              navigate(`/app/carts/${event.target.value}`);
            }}>
              {allTemplates.map((cart) => (
                <option key={cart.id} value={cart.id}>{cart.name} ({cart.status === "ACTIVE" ? "Active" : "Draft"})</option>
              ))}
            </select>
          )}
        />
      </div>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
