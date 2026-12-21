import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, Link, redirect, useActionData, useLoaderData, useNavigate, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import {
  CartLivePreview,
  type PreviewWidget,
} from "../components/icart/CartLivePreview";
import { ColorSwatchField } from "../components/icart/ColorSwatchField";
import { EditorIcon } from "../components/icart/EditorIcons";
import { ThemeEmbedBanner, useThemeEmbedStatus } from "../components/icart/ThemeEmbedStatus";
import {
  WidgetInspectorPanel,
  type EditorModuleKey,
} from "../components/icart/WidgetInspectorPanel";
import { ProFeatureGate } from "../components/shared/ProFeatureGate";
import { checkWidgetPlanLimits } from "../modules/billing/billing.server";
import { getShopEntitlements } from "../modules/entitlements/entitlements.server";
import {
  CART_STATUSES,
  DEFAULT_CART_DESIGN,
  formatMoneyCents,
  GOOGLE_FONT_OPTIONS,
  normalizeGoogleFontFamily,
  parseCartDesign,
  resolveTriggeredDiscountMethod,
  type CartDesignConfig,
  type CartUpsellProductSpec,
  type CartWidgetTypeValue,
} from "../modules/icart/shared";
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
  parseCartTemplateInput,
  parseWidgetType,
  parseWidgetUpdateInput,
} from "../modules/icart/validation.server";
import {
  fetchShopCurrency,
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

  const [productsResult, entitlements, shopCurr, icartMeta] = await Promise.all([
    fetchStoreProductsDetailed(admin, undefined, 40),
    getShopEntitlements(scope),
    fetchShopCurrency(admin),
    scope.icartMeta.get(),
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
    productsError: productsResult.error,
    syncWarning,
    canCustomCss: entitlements.can("feature.custom_css"),
    triggeredDiscounts: icartMeta.triggeredDiscounts,
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const templateId = params.id ?? "";
  const existing = await scope.cartTemplates.find(templateId);
  if (!existing) {
    return Response.json({ error: "Cart template not found." }, { status: 404 });
  }

  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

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
    return redirect("/app/carts");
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
  subtitle: string;
  widgetType?: CartWidgetTypeValue;
}

const SIDEBAR_GROUPS: Array<{ title?: string; items: SidebarItem[] }> = [
  {
    title: "General Settings",
    items: [
      { key: "design", label: "Design", subtitle: "Customize your cart drawer to match your store style." },
      { key: "header", label: "Header", subtitle: "Configure cart drawer title, announcement bar, and close control.", widgetType: "HEADER" },
    ],
  },
  {
    title: "Body",
    items: [
      { key: "announcements", label: "Announcements", subtitle: "Display a reservation timer or promotional callout bar.", widgetType: "COUNTDOWN_TIMER" },
      { key: "tiered_rewards", label: "Tiered Rewards", subtitle: "Set free shipping, discounts, and complimentary gift milestones.", widgetType: "PROGRESS_BAR" },
      { key: "discounts", label: "Discounts", subtitle: "Manage automatic cart-level discount triggers and rules." },
      { key: "recommendations", label: "Empty Cart", subtitle: "Customize empty cart icon, colors, copy, Shop Now CTA, and perks footer.", widgetType: "CART_ITEMS" },
      { key: "subscriptions", label: "Subscriptions", subtitle: "Let shoppers switch cart items to subscribe & save plans.", widgetType: "CHECKOUT_ADDONS" },
      { key: "upsells", label: "You May Also Like", subtitle: "Recommend related products or selected store products inside the cart.", widgetType: "PRODUCT_UPSELL" },
    ],
  },
  {
    title: "Footer",
    items: [
      { key: "addons", label: "Add-ons", subtitle: "Enable terms acceptance and checkout upgrade options.", widgetType: "CHECKOUT_ADDONS" },
      { key: "discount_codes", label: "Discount Codes", subtitle: "Customize the promo code input placeholder and button text.", widgetType: "DISCOUNT_BOX" },
      { key: "express_payments", label: "Express Payments", subtitle: "Control payment gateway display options.", widgetType: "TRUST_BADGES" },
      { key: "trust_badges", label: "Trust Badges", subtitle: "Customize trust messaging and guarantee icons.", widgetType: "TRUST_BADGES" },
      { key: "checkout", label: "Checkout CTA", subtitle: "Personalize checkout button copy and continue shopping button.", widgetType: "CHECKOUT_BUTTON" },
    ],
  },
  {
    title: "WORKSPACE",
    items: [{ key: "settings", label: "Settings", subtitle: "Configure template name, status, and custom CSS." }],
  },
];

export default function VisualCartEditorPage() {
  const { template, allTemplates, storeProducts, currencyCode, productsError, syncWarning, canCustomCss, triggeredDiscounts } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const navigate = useNavigate();
  const isBusy = navigation.state === "submitting";

  const [activeModule, setActiveModule] = useState<EditorModuleKey>("tiered_rewards");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const templateRevisionKey = `${template.id}-${String(template.updatedAt)}`;
  const [liveConfigState, setLiveConfigState] = useState<{
    key: string;
    map: Record<string, Record<string, unknown>>;
  }>({ key: templateRevisionKey, map: {} });
  const liveConfigMap =
    liveConfigState.key === templateRevisionKey ? liveConfigState.map : {};
  const [liveDesignState, setLiveDesignState] = useState<{
    key: string;
    patch: Partial<CartDesignConfig>;
  }>({ key: templateRevisionKey, patch: {} });
  const embedStatus = useThemeEmbedStatus();
  const liveDesignPatch =
    liveDesignState.key === templateRevisionKey ? liveDesignState.patch : {};
  const patchDesign = (patch: Partial<CartDesignConfig>) =>
    setLiveDesignState((prev) => ({
      key: templateRevisionKey,
      patch: {
        ...(prev.key === templateRevisionKey ? prev.patch : {}),
        ...patch,
      },
    }));
  const design = {
    ...parseCartDesign(template.designJson),
    ...liveDesignPatch,
  };

  const previewWidgets: PreviewWidget[] = template.widgets.map((w) => ({
    id: w.id,
    widgetType: w.widgetType as CartWidgetTypeValue,
    title: w.title,
    enabled: w.enabled,
    position: w.position,
    configJson: liveConfigMap[w.id] ?? ((w.configJson ?? {}) as Record<string, unknown>),
  }));

  const findModuleWidget = (mod: EditorModuleKey): PreviewWidget | null => {
    for (const grp of SIDEBAR_GROUPS) {
      const found = grp.items.find((i) => i.key === mod);
      if (found?.widgetType) {
        return previewWidgets.find((w) => w.widgetType === found.widgetType) ?? null;
      }
    }
    return null;
  };

  const activeWidget = findModuleWidget(activeModule);
  const missingWidgetType = (() => {
    for (const grp of SIDEBAR_GROUPS) {
      const f = grp.items.find((i) => i.key === activeModule);
      if (f?.widgetType && !previewWidgets.some((w) => w.widgetType === f.widgetType)) {
        return f.widgetType;
      }
    }
    return null;
  })();

  const isModuleDisabled = (item: SidebarItem): boolean => {
    if (!item.widgetType) return false;
    const w = previewWidgets.find((pw) => pw.widgetType === item.widgetType);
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
      COUNTDOWN_TIMER: "announcements",
      PROGRESS_BAR: "tiered_rewards",
      PRODUCT_UPSELL: "upsells",
      CHECKOUT_ADDONS: "addons",
      DISCOUNT_BOX: "discount_codes",
      TRUST_BADGES: "trust_badges",
      CHECKOUT_BUTTON: "checkout",
    };
    if (map[w.widgetType]) setActiveModule(map[w.widgetType]!);
  };

  const activeSidebarItem =
    SIDEBAR_GROUPS.flatMap((g) => g.items).find((i) => i.key === activeModule) ?? SIDEBAR_GROUPS[0].items[0];

  const hasBanners = Boolean(
    (actionData && "message" in actionData && actionData.message) ||
      (actionData && "error" in actionData && actionData.error) ||
      productsError ||
      (syncWarning && !(actionData && "warning" in actionData && actionData.warning)) ||
      embedStatus.status !== "enabled",
  );
  const hasActiveForm =
    activeModule === "design" || activeModule === "settings" || Boolean(activeWidget);

  return (
    <div className="upcart-editor-page">
      {hasBanners ? (
        <div className="upcart-editor-banners">
          {actionData && "message" in actionData && actionData.message ? (
            <s-banner tone={"warning" in actionData && actionData.warning ? "warning" : "success"} heading={actionData.message} />
          ) : null}
          {actionData && "error" in actionData && actionData.error ? (
            <s-banner tone="critical" heading={actionData.error} />
          ) : null}
          {productsError ? <s-banner tone="warning" heading={`Catalog notice: ${productsError}`} /> : null}
          {syncWarning && !(actionData && "warning" in actionData && actionData.warning) ? (
            <s-banner tone="warning" heading={`Discount sync notice: ${syncWarning}`} />
          ) : null}
          <ThemeEmbedBanner compact />
        </div>
      ) : null}

      <div className="upcart-editor-shell">
        <div className="upcart-topbar">
          <div className="upcart-topbar-left">
            <Link to="/app/carts" className="upcart-back-btn" title="Back to All Carts" aria-label="Back to All Carts">
              <EditorIcon name="arrowLeft" size={15} />
            </Link>
            <select
              className="upcart-top-select"
              aria-label="Switch cart template"
              value={template.id}
              onChange={(e) => navigate(`/app/carts/${e.target.value}`)}
            >
              {allTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.status === "ACTIVE" ? "Live" : "Draft"})
                </option>
              ))}
            </select>
            <span className={`upcart-live-pill ${template.status === "ACTIVE" ? "" : "is-draft"}`}>
              <span className="upcart-live-pill-dot" />
              <span>{template.status === "ACTIVE" ? "Live" : "Draft"}</span>
            </span>
          </div>

          <div className="upcart-topbar-right">

              <div className="upcart-actions-wrap">
                <button
                  type="button"
                  className="upcart-btn-ghost"
                  onClick={() => setActionsOpen((v) => !v)}
                >
                  <EditorIcon name="more" size={14} />
                  <span>Actions</span>
                </button>
                {actionsOpen ? (
                  <div className="upcart-actions-menu">
                    {template.status === "ACTIVE" ? (
                      <Form method="post" onSubmit={() => setActionsOpen(false)}>
                        <input type="hidden" name="intent" value="save-draft" />
                        <button type="submit" className="upcart-actions-item" disabled={isBusy}>
                          Unpublish to Draft
                        </button>
                      </Form>
                    ) : (
                      <Form method="post" onSubmit={() => setActionsOpen(false)}>
                        <input type="hidden" name="intent" value="publish-sync" />
                        <button type="submit" className="upcart-actions-item" disabled={isBusy}>
                          Publish to Storefront
                        </button>
                      </Form>
                    )}
                    <Form method="post" onSubmit={() => setActionsOpen(false)}>
                      <input type="hidden" name="intent" value="toggle-sticky" />
                      <input type="hidden" name="nextSticky" value={design.stickyCartEnabled ? "false" : "true"} />
                      <button type="submit" className="upcart-actions-item" disabled={isBusy}>
                        {design.stickyCartEnabled ? "Hide Floating Icon" : "Show Floating Icon"}
                      </button>
                    </Form>
                    <Form method="post" onSubmit={() => setActionsOpen(false)}>
                      <input type="hidden" name="intent" value="reset-green-design" />
                      <button type="submit" className="upcart-actions-item" disabled={isBusy}>
                        Apply Default Theme
                      </button>
                    </Form>
                    <Form method="post" onSubmit={() => setActionsOpen(false)}>
                      <input type="hidden" name="intent" value="delete-cart" />
                      <button type="submit" className="upcart-actions-item is-danger" disabled={isBusy}>
                        Delete Cart
                      </button>
                    </Form>
                  </div>
                ) : null}
              </div>

              {!hasActiveForm ? (
                <Form id="icart-publish-form" method="post">
                  <input type="hidden" name="intent" value="publish-sync" />
                </Form>
              ) : null}
              <button
                type="submit"
                form={hasActiveForm ? "icart-active-form" : "icart-publish-form"}
                className="upcart-btn-blue upcart-btn-save"
                disabled={isBusy}
              >
                {isBusy ? "Saving..." : "Save"}
              </button>
            </div>
          </div>

          <div className={`upcart-editor-grid ${sidebarCollapsed ? "is-sidebar-collapsed" : ""}`}>
            <aside className={`upcart-sidebar ${sidebarCollapsed ? "is-collapsed" : ""}`}>
              <div className="upcart-sidebar-top">
                <span className="upcart-sidebar-top-label">Sections</span>
                <button
                  type="button"
                  className="upcart-sidebar-toggle"
                  onClick={() => setSidebarCollapsed((v) => !v)}
                  aria-label={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
                  aria-expanded={!sidebarCollapsed}
                  title={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
                >
                  <EditorIcon name="sidebar" size={14} />
                </button>
              </div>
              {SIDEBAR_GROUPS.map((grp, gIdx) => {
                const isBottom = grp.title === "WORKSPACE";
                return (
                  <div key={grp.title ?? `g-${gIdx}`} className={`upcart-nav-group ${isBottom ? "is-bottom" : ""}`}>
                    {grp.title ? (
                      <div className="upcart-nav-heading" aria-hidden={sidebarCollapsed ? "true" : undefined}>
                        <span className="upcart-nav-heading-text">{grp.title}</span>
                      </div>
                    ) : null}
                    {grp.items.map((item) => {
                      const isSel = activeModule === item.key;
                      const isAlwaysOnNav = item.key === "recommendations";
                      const disabled = isModuleDisabled(item);
                      const showLiveDot = Boolean(!isAlwaysOnNav && item.widgetType && !disabled);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          className={`upcart-nav-item ${isSel ? "is-active" : ""}`}
                          onClick={() => setActiveModule(item.key)}
                          title={item.label}
                          aria-label={item.label}
                        >
                          <span className="upcart-nav-label">
                            <span className="upcart-nav-ico">
                              <EditorIcon name={item.key} size={15} />
                            </span>
                            <span className="upcart-nav-text">{item.label}</span>
                          </span>
                          {showLiveDot ? (
                            <span className="upcart-nav-dot" title="Active" />
                          ) : !isAlwaysOnNav && item.widgetType && disabled ? (
                            <span className="upcart-nav-dot is-off" title="Disabled" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </aside>

            {/* CENTER: Active Module Config */}
            <div className="upcart-center-canvas">
              {activeModule === "design" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
                  <div className="upcart-mod-header">
                    <div>
                      <div className="upcart-mod-title-row">
                        <h2 className="upcart-mod-title">Design</h2>
                        <span className="cfg-pill cfg-pill-success">Active</span>
                      </div>
                      <p className="upcart-mod-sub">{activeSidebarItem.subtitle}</p>
                    </div>
                  </div>
                  <Form
                    id="icart-active-form"
                    key={templateRevisionKey}
                    method="post"
                    className="icart-field-stack"
                    style={{ gap: "16px" }}
                  >
                    <input type="hidden" name="intent" value="save-design" />
                    <input type="hidden" name="hasGeneralToggles" value="1" />
                    {design.autoOpenOnAdd ? <input type="hidden" name="autoOpenOnAdd" value="on" /> : null}
                    {design.stickyCartEnabled ? <input type="hidden" name="stickyCartEnabled" value="on" /> : null}
                    <input type="hidden" name="stickyCartPosition" value={design.stickyCartPosition} />
                    <input type="hidden" name="stickyCartBgColor" value={design.stickyCartBgColor} />
                    <input type="hidden" name="stickyCartIconStyle" value={design.stickyCartIconStyle ?? "bag"} />
                    <input type="hidden" name="stickyCartIconColor" value={design.stickyCartIconColor ?? "#ffffff"} />
                    <input type="hidden" name="stickyCartBadgeBgColor" value={design.stickyCartBadgeBgColor ?? "#111827"} />
                    <input type="hidden" name="stickyCartBadgeTextColor" value={design.stickyCartBadgeTextColor ?? "#ffffff"} />
                    <input type="hidden" name="stickyCartDevice" value={design.stickyCartDevice ?? "all"} />

                    <div className="upcart-card">
                      <h3 className="upcart-card-title">General Options</h3>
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
                      <label className="icart-check">
                        <input
                          type="checkbox"
                          name="showStrikethroughPrices"
                          defaultChecked={design.showStrikethroughPrices !== false}
                          onChange={(e) => patchDesign({ showStrikethroughPrices: e.target.checked })}
                        />
                        <span>Show strikethrough prices</span>
                      </label>
                      <label className="icart-check">
                        <input
                          type="checkbox"
                          name="enableSubtotalLine"
                          defaultChecked={design.enableSubtotalLine !== false}
                          onChange={(e) => patchDesign({ enableSubtotalLine: e.target.checked })}
                        />
                        <span>Enable subtotal line</span>
                      </label>
                    </div>

                    <div className="upcart-card">
                      <h3 className="upcart-card-title">Cart Width &amp; Mobile Layout</h3>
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
                    </div>

                    <div className="upcart-card">
                      <h3 className="upcart-card-title">Colors</h3>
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
                    </div>
                  </Form>
                </div>
              ) : activeModule === "discounts" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
                  <div className="upcart-mod-header">
                    <div>
                      <h2 className="upcart-mod-title">Discounts</h2>
                      <p className="upcart-mod-sub">
                        Triggered discounts and promo offers apply automatically across your cart drawer.
                      </p>
                    </div>
                    <Link to="/app/offers" className="upcart-btn-blue" style={{ textDecoration: "none", height: "34px" }}>
                      + Create Discount
                    </Link>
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
                  <div className="upcart-mod-header">
                    <div>
                      <h2 className="upcart-mod-title">Settings</h2>
                      <p className="upcart-mod-sub">{activeSidebarItem.subtitle}</p>
                    </div>
                  </div>
                  <div className="upcart-card">
                    <Form id="icart-active-form" method="post" className="icart-field-stack">
                      <input type="hidden" name="intent" value="update-template" />
                      <input type="hidden" name="cartMode" value="SLIDE_DRAWER" />
                      <label className="icart-field">Cart Name<input type="text" name="name" defaultValue={template.name} className="icart-input" /></label>
                      <label className="icart-field">
                        Status
                        <select name="status" defaultValue={template.status} className="icart-select">
                          {CART_STATUSES.map((s) => (
                            <option key={s} value={s}>{s === "ACTIVE" ? "Active (deactivates other carts)" : "Inactive (Draft)"}</option>
                          ))}
                        </select>
                      </label>
                    </Form>
                  </div>

                  <div className="upcart-card">
                    {!canCustomCss ? (
                      <ProFeatureGate title="Template Custom CSS" requiredPlan="Pro" description="Upgrade to Pro in Settings to add custom CSS overrides." />
                    ) : (
                      <Form method="post" className="icart-field-stack">
                        <input type="hidden" name="intent" value="save-custom-css" />
                        <label className="icart-field">Custom CSS (Pro)<textarea name="customCss" rows={4} defaultValue={template.customCss ?? ""} className="icart-textarea" /></label>
                        <s-button type="submit" variant="secondary" disabled={isBusy}>Save Custom CSS</s-button>
                      </Form>
                    )}
                  </div>
                </div>
              ) : activeWidget ? (
                <WidgetInspectorPanel
                  key={`${activeWidget.id}-${activeModule}`}
                  widget={activeWidget}
                  activeModule={activeModule}
                  storeProducts={storeProducts}
                  currencyCode={currencyCode}
                  isBusy={isBusy}
                  onLiveConfigChange={(wid, cfgJson) =>
                    setLiveConfigState((prev) => ({
                      key: templateRevisionKey,
                      map: {
                        ...(prev.key === templateRevisionKey ? prev.map : {}),
                        [wid]: cfgJson,
                      },
                    }))
                  }
                />
              ) : missingWidgetType ? (
                <div className="upcart-card">
                  <h3 className="upcart-card-title">Module Disabled / Not Added</h3>
                  <p className="upcart-card-desc">Enable this module to add it to your cart template and configure its settings.</p>
                  <Form method="post">
                    <input type="hidden" name="intent" value="add-widget" />
                    <input type="hidden" name="widgetType" value={missingWidgetType} />
                    <s-button type="submit" variant="primary" disabled={isBusy}>Enable Module</s-button>
                  </Form>
                </div>
              ) : null}
            </div>

            {/* RIGHT: Live Customer-Facing Cart Drawer Preview */}
            <CartLivePreview
              templateName={template.name}
              cartMode="SLIDE_DRAWER"
              designRaw={design}
              widgets={previewWidgets}
              storeProducts={storeProducts}
              currencyCode={currencyCode}
              triggeredDiscounts={triggeredDiscounts}
              selectedWidgetId={activeWidget?.id ?? null}
              activeModule={activeModule}
              onSelectWidget={handleSelectWidgetFromPreview}
            />
          </div>
        </div>
      </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
