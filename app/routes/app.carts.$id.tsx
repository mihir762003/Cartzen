import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, redirect, useActionData, useLoaderData, useNavigate, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import {
  CartLivePreview,
  type PreviewWidget,
} from "../components/icart/CartLivePreview";
import { ColorSwatchField } from "../components/icart/ColorSwatchField";
import { EditorIcon } from "../components/icart/EditorIcons";
import {
  WidgetInspectorPanel,
  type EditorModuleKey,
} from "../components/icart/WidgetInspectorPanel";
import { ProFeatureGate } from "../components/shared/ProFeatureGate";
import { getShopEntitlements } from "../modules/entitlements/entitlements.server";
import {
  CART_MODES,
  CART_MODE_LABELS,
  CART_STATUSES,
  DEFAULT_CART_DESIGN,
  parseCartDesign,
  type CartModeValue,
  type CartUpsellProductSpec,
  type CartWidgetTypeValue,
} from "../modules/icart/shared";
import {
  deleteICartAutomaticDiscounts,
  setTemplatesStickyEnabled,
  syncICartToStorefront,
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
  const { admin, scope } = await requireShop(request);
  const templateId = params.id ?? "";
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
      cartMode: parsed.data.cartMode,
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
    if (existing.status === "ACTIVE") await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, message: "Cart design settings saved." };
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
    const updated = await scope.cartWidgets.update(widgetId, { enabled: nextEnabled });
    if (!updated) return { error: "Module not found." };
    if (existing.status === "ACTIVE") await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, selectedWidgetId: widgetId, message: nextEnabled ? "Module enabled." : "Module disabled (Draft)." };
  }

  if (intent === "update-widget") {
    const widgetId = String(formData.get("widgetId") ?? "");
    const wt = parseWidgetType(String(formData.get("widgetType") ?? ""));
    if (!wt || !widgetId) return { error: "Missing module identifier." };
    const parsed = parseWidgetUpdateInput(wt, formData);
    if (!parsed.ok) return { error: Object.values(parsed.errors)[0] ?? "Invalid module settings." };
    await scope.cartWidgets.update(widgetId, {
      title: parsed.data.title,
      enabled: parsed.data.enabled,
      configJson: parsed.data.configJson,
    });
    if (existing.status === "ACTIVE") await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, selectedWidgetId: widgetId, message: `Saved ${parsed.data.title}.` };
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
    await scope.cartTemplates.update(templateId, { status: "ACTIVE", isDefault: true });
    const sync = await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return {
      ok: sync.ok,
      warning: sync.warning ?? null,
      message: sync.ok ? `Published "${existing.name}" to Storefront.` : `Published with note: ${sync.warning}`,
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
      { key: "recommendations", label: "Recommendations", subtitle: "Show fallback product suggestions when the cart is empty.", widgetType: "PRODUCT_UPSELL" },
      { key: "subscriptions", label: "Subscription Upgrades", subtitle: "Let shoppers switch cart items to subscribe & save plans.", widgetType: "CHECKOUT_ADDONS" },
      { key: "upsells", label: "Upsells", subtitle: "Configure slider layout, autoplay interval, and upsell catalog.", widgetType: "PRODUCT_UPSELL" },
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
    items: [{ key: "settings", label: "Settings", subtitle: "Configure template name, display mode, status, and custom CSS." }],
  },
];

export default function VisualCartEditorPage() {
  const { template, allTemplates, storeProducts, currencyCode, productsError, canCustomCss, triggeredDiscounts } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const navigate = useNavigate();
  const isBusy = navigation.state === "submitting";

  const [activeModule, setActiveModule] = useState<EditorModuleKey>("design");
  const design = parseCartDesign(template.designJson);

  const previewWidgets: PreviewWidget[] = template.widgets.map((w) => ({
    id: w.id,
    widgetType: w.widgetType as CartWidgetTypeValue,
    title: w.title,
    enabled: w.enabled,
    position: w.position,
    configJson: (w.configJson ?? {}) as Record<string, unknown>,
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

  return (
    <s-page inlineSize="large" heading={`Cart Editor · ${template.name}`}>
      <div className="cfg-stack">
        {actionData && "message" in actionData && actionData.message ? (
          <s-banner tone={"warning" in actionData && actionData.warning ? "warning" : "success"} heading={actionData.message} />
        ) : null}
        {actionData && "error" in actionData && actionData.error ? (
          <s-banner tone="critical" heading={actionData.error} />
        ) : null}
        {productsError ? <s-banner tone="warning" heading={`Catalog notice: ${productsError}`} /> : null}

        <div className="icart-editor-topbar">
          <div className="icart-module-head">
            <span className="icart-module-badge">
              <EditorIcon name={activeModule} size={18} />
            </span>
            <div>
              <h2 className="icart-module-title">{activeSidebarItem.label}</h2>
              <p className="icart-module-sub">{activeSidebarItem.subtitle}</p>
            </div>
          </div>

          <div className="cfg-inline-actions">
            <s-button href="/app/carts" variant="secondary">← All Carts</s-button>
            <select
              className="icart-select"
              style={{ width: "auto", minWidth: "180px" }}
              value={template.id}
              onChange={(e) => navigate(`/app/carts/${e.target.value}`)}
            >
              {allTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.status === "ACTIVE" ? "● " : "○ "}
                  {t.name}
                </option>
              ))}
            </select>
            <span className={`cfg-pill ${template.status === "ACTIVE" ? "cfg-pill-success" : "cfg-pill-muted"}`}>
              {template.status === "ACTIVE" ? "Live" : "Draft"}
            </span>
            {template.cartMode !== "FULL_CART" ? (
              <Form method="post">
                <input type="hidden" name="intent" value="toggle-sticky" />
                <input type="hidden" name="nextSticky" value={design.stickyCartEnabled ? "false" : "true"} />
                <s-button type="submit" variant="secondary" disabled={isBusy}>
                  {design.stickyCartEnabled ? "Hide Floating Icon" : "Show Floating Icon"}
                </s-button>
              </Form>
            ) : null}
            {template.status === "ACTIVE" ? (
              <Form method="post">
                <input type="hidden" name="intent" value="save-draft" />
                <s-button type="submit" variant="secondary" disabled={isBusy}>Unpublish</s-button>
              </Form>
            ) : (
              <Form method="post">
                <input type="hidden" name="intent" value="publish-sync" />
                <s-button type="submit" variant="primary" disabled={isBusy}>Publish to Storefront</s-button>
              </Form>
            )}
            <Form method="post">
              <input type="hidden" name="intent" value="delete-cart" />
              <s-button type="submit" variant="secondary" tone="critical" disabled={isBusy}>Delete</s-button>
            </Form>
          </div>
        </div>

        <div className="upcart-editor-grid">
          <aside className="upcart-sidebar">
            {SIDEBAR_GROUPS.map((grp, gIdx) => (
              <div key={grp.title ?? `g-${gIdx}`} className="upcart-nav-group">
                {grp.title ? <div className="upcart-nav-heading">{grp.title}</div> : null}
                {grp.items.map((item) => {
                  const isSel = activeModule === item.key;
                  const disabled = isModuleDisabled(item);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className={`upcart-nav-item ${isSel ? "is-active" : ""}`}
                      onClick={() => setActiveModule(item.key)}
                    >
                      <span className="upcart-nav-label">
                        <span className="upcart-nav-ico">
                          <EditorIcon name={item.key} size={15} />
                        </span>
                        <span>{item.label}</span>
                      </span>
                      {item.widgetType && disabled ? (
                        <span className="upcart-eye-off" title="Disabled">∅</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </aside>

          {/* CENTER: Active Module Config */}
          <div>
            {activeModule === "design" ? (
              <div className="icart-panel">
                <div className="cfg-card-header" style={{ paddingBottom: "8px" }}>
                  <span className="icart-panel-title">
                    <span className="icart-panel-title-ico">
                      <EditorIcon name="palette" size={16} />
                    </span>
                    <strong>Design Style</strong>
                  </span>
                  <Form method="post">
                    <input type="hidden" name="intent" value="reset-green-design" />
                    <button type="submit" className="icart-btn-secondary" disabled={isBusy}>
                      Apply Green Default
                    </button>
                  </Form>
                </div>
                <Form
                  key={`${design.backgroundColor}-${design.accentColor}-${design.textColor}-${design.savingsTextColor}-${design.buttonBgColor}-${design.buttonTextColor}-${design.cardColor}-${design.borderColor}-${design.stickyCartEnabled}-${design.inheritThemeFonts}-${design.showStrikethroughPrices}-${design.enableSubtotalLine}-${design.desktopWidthMode}-${design.mobileWidthMode}`}
                  method="post"
                  className="icart-field-stack"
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

                  <div className="icart-subcard">
                    <strong className="icart-subcard-title">General Options</strong>
                    <label className="icart-check">
                      <input type="checkbox" name="inheritThemeFonts" defaultChecked={Boolean(design.inheritThemeFonts)} />
                      <span>Inherit fonts from theme</span>
                    </label>
                    <label className="icart-check">
                      <input type="checkbox" name="showStrikethroughPrices" defaultChecked={design.showStrikethroughPrices !== false} />
                      <span>Show strikethrough prices</span>
                    </label>
                    <label className="icart-check">
                      <input type="checkbox" name="enableSubtotalLine" defaultChecked={design.enableSubtotalLine !== false} />
                      <span>Enable subtotal line</span>
                    </label>
                  </div>

                  <div className="icart-subcard">
                    <strong className="icart-subcard-title">Cart Width</strong>
                    <div className="icart-grid-2">
                      <label className="icart-field">
                        Desktop
                        <select name="desktopWidthMode" defaultValue={design.desktopWidthMode ?? "default"} className="icart-select">
                          <option value="default">Default (420px)</option>
                          <option value="narrow">Narrow (360px)</option>
                          <option value="wide">Wide (500px)</option>
                        </select>
                      </label>
                      <label className="icart-field">
                        Mobile
                        <select name="mobileWidthMode" defaultValue={design.mobileWidthMode ?? "full"} className="icart-select">
                          <option value="full">Full (100%)</option>
                          <option value="compact">Compact (92%)</option>
                        </select>
                      </label>
                    </div>
                  </div>

                  <div className="icart-subcard">
                    <strong className="icart-subcard-title">Colors</strong>
                    <div className="icart-grid-2">
                      <ColorSwatchField label="Background Color" name="backgroundColor" defaultValue={design.backgroundColor} />
                      <ColorSwatchField label="Cart Accent Color" name="accentColor" defaultValue={design.accentColor} />
                      <ColorSwatchField label="Cart Text Color" name="textColor" defaultValue={design.textColor} />
                      <ColorSwatchField label="Savings Text Color" name="savingsTextColor" defaultValue={design.savingsTextColor ?? "#008060"} />
                      <ColorSwatchField label="Checkout Button Color" name="buttonBgColor" defaultValue={design.buttonBgColor} />
                      <ColorSwatchField label="Button Text Color" name="buttonTextColor" defaultValue={design.buttonTextColor} />
                      <ColorSwatchField label="Cart Surface Color" name="cardColor" defaultValue={design.cardColor} />
                      <ColorSwatchField label="Borders" name="borderColor" defaultValue={design.borderColor} />
                    </div>
                  </div>

                  <div className="icart-ready-bar">
                    <div className="icart-ready-info">
                      <span className="icart-ready-dot">
                        <EditorIcon name="check" size={15} />
                      </span>
                      <div>
                        <strong>Your design is ready!</strong>
                        <span>Click Save Changes to apply.</span>
                      </div>
                    </div>
                    <button type="submit" className="icart-btn-primary" disabled={isBusy}>
                      {isBusy ? "Saving..." : "Save Changes"}
                    </button>
                  </div>
                </Form>
              </div>
            ) : activeModule === "discounts" ? (
              <div className="icart-panel">
                <div className="cfg-card-header" style={{ paddingBottom: "10px", borderBottom: "1px solid #e5e7eb" }}>
                  <span className="icart-panel-title">
                    <span className="icart-panel-title-ico"><EditorIcon name="discounts" size={16} /></span>
                    <strong>Discounts</strong>
                  </span>
                  <s-button href="/app/offers" variant="secondary">Manage all discounts ↗</s-button>
                </div>
                <p className="cfg-card-desc">
                  Triggered discounts and promo offers apply automatically across your cart drawer. Create, publish, or combine discounts in the Discounts manager.
                </p>
                {triggeredDiscounts.length === 0 ? (
                  <div className="cfg-card" style={{ background: "#f9fafb" }}>
                    <span className="cfg-card-desc">No triggered discount rules configured yet.</span>
                    <div><s-button href="/app/offers" variant="primary">+ Create Discount</s-button></div>
                  </div>
                ) : (
                  <div className="icart-field-stack">
                    {triggeredDiscounts.map((d) => (
                      <div key={d.id} className="cfg-card" style={{ padding: "10px 12px" }}>
                        <div className="cfg-card-header">
                          <strong>{d.code} · {d.title}</strong>
                          <span className={`cfg-pill ${d.status === "ACTIVE" ? "cfg-pill-success" : "cfg-pill-muted"}`}>{d.status}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : activeModule === "settings" ? (
              <div className="icart-panel">
                <strong style={{ fontSize: "15px" }}>⚙ Cart Settings</strong>
                <Form method="post" className="icart-field-stack">
                  <input type="hidden" name="intent" value="update-template" />
                  <label className="icart-field">Cart Name<input type="text" name="name" defaultValue={template.name} className="icart-input" /></label>
                  <label className="icart-field">
                    Cart Mode
                    <select name="cartMode" defaultValue={template.cartMode} className="icart-select">
                      {CART_MODES.map((m) => <option key={m} value={m}>{CART_MODE_LABELS[m]}</option>)}
                    </select>
                  </label>
                  <label className="icart-field">
                    Status
                    <select name="status" defaultValue={template.status} className="icart-select">
                      {CART_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                  <s-button type="submit" variant="primary" disabled={isBusy}>Update Template Settings</s-button>
                </Form>

                <div style={{ borderTop: "1px solid #e5e7eb", paddingTop: "10px" }}>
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
              />
            ) : missingWidgetType ? (
              <div className="icart-panel">
                <strong style={{ fontSize: "15px" }}>Module Disabled / Not Added</strong>
                <p className="cfg-card-desc">Enable this module to add it to your cart template and configure its settings.</p>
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
            cartMode={template.cartMode as CartModeValue}
            designRaw={template.designJson}
            widgets={previewWidgets}
            storeProducts={storeProducts}
            currencyCode={currencyCode}
            selectedWidgetId={activeWidget?.id ?? null}
            onSelectWidget={handleSelectWidgetFromPreview}
          />
        </div>
      </div>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
