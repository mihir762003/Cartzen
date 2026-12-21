import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ProFeatureGate } from "../components/shared/ProFeatureGate";
import {
  getShopEntitlements,
  validateCustomCss,
} from "../modules/entitlements/entitlements.server";
import {
  DEFAULT_CART_DESIGN,
  parseCartDesign,
  type StickyDevice,
  type StickyIconStyle,
  type StickyPosition,
} from "../modules/icart/shared";
import { syncICartToStorefront } from "../modules/icart/sync-icart.server";
import { requireShop } from "../modules/shops/require-shop.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { scope } = await requireShop(request);
  const [templates, icartMeta, entitlements] = await Promise.all([
    scope.cartTemplates.list(),
    scope.icartMeta.get(),
    getShopEntitlements(scope),
  ]);
  const overlay =
    templates.find((t) => t.status === "ACTIVE") ??
    templates[0] ??
    null;

  return {
    design: overlay ? parseCartDesign(overlay.designJson) : DEFAULT_CART_DESIGN,
    stickyCustomCss: icartMeta.stickyCustomCss,
    canCustomCss: entitlements.can("feature.custom_css"),
    hasOverlay: Boolean(overlay),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "save-sticky") {
    const entitlements = await getShopEntitlements(scope);
    const enabled =
      formData.get("stickyCartEnabled") === "on" ||
      String(formData.get("stickyCartEnabled") ?? "") === "true";
    const iconStyle = String(formData.get("stickyCartIconStyle") ?? "bag") as StickyIconStyle;
    const bg = String(formData.get("stickyCartBgColor") ?? "#008060");
    const iconClr = String(formData.get("stickyCartIconColor") ?? "#ffffff");
    const bdgBg = String(formData.get("stickyCartBadgeBgColor") ?? "#111827");
    const bdgTxt = String(formData.get("stickyCartBadgeTextColor") ?? "#ffffff");
    const pos = String(formData.get("stickyCartPosition") ?? "bottom-right") as StickyPosition;
    const dev = String(formData.get("stickyCartDevice") ?? "all") as StickyDevice;
    const stickyCustomCssRaw = String(formData.get("stickyCustomCss") ?? "");
    const hasCustomCss = formData.has("stickyCustomCss");

    let validatedCss: string | undefined;
    if (hasCustomCss) {
      if (stickyCustomCssRaw.trim().length > 0 && !entitlements.can("feature.custom_css")) {
        return Response.json(
          { error: "Sticky Cart Custom CSS requires the Pro plan." },
          { status: 403 },
        );
      }
      if (entitlements.can("feature.custom_css")) {
        const cssCheck = validateCustomCss(stickyCustomCssRaw);
        if (!cssCheck.ok) {
          return Response.json({ error: cssCheck.error }, { status: 400 });
        }
        validatedCss = cssCheck.css;
      }
    }

    const templates = await scope.cartTemplates.list();
    for (const t of templates) {
      const cur = parseCartDesign(t.designJson);
      await scope.cartTemplates.update(t.id, {
        designJson: {
          ...cur,
          stickyCartEnabled: enabled,
          stickyCartIconStyle: iconStyle,
          stickyCartBgColor: bg,
          stickyCartIconColor: iconClr,
          stickyCartBadgeBgColor: bdgBg,
          stickyCartBadgeTextColor: bdgTxt,
          stickyCartPosition: pos,
          stickyCartDevice: dev,
        } as unknown as Record<string, unknown>,
      });
    }
    if (validatedCss !== undefined) {
      await scope.icartMeta.update({ stickyCustomCss: validatedCss });
    }
    const sync = await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return {
      ok: sync.ok,
      message: enabled
        ? "Sticky Cart saved and enabled on storefront."
        : "Sticky Cart disabled. Default theme header cart icon opens the Cartzen drawer.",
    };
  }

  return { error: "Unsupported sticky cart action." };
};

export default function StickyCartPage() {
  const { design, stickyCustomCss, canCustomCss } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isBusy = navigation.state === "submitting";

  const [enabled, setEnabled] = useState(design.stickyCartEnabled);
  const [iconStyle, setIconStyle] = useState<StickyIconStyle>(design.stickyCartIconStyle ?? "bag");
  const [bgColor, setBgColor] = useState(design.stickyCartBgColor || "#008060");
  const [iconColor, setIconColor] = useState(design.stickyCartIconColor || "#ffffff");
  const [badgeBg, setBadgeBg] = useState(design.stickyCartBadgeBgColor || "#111827");
  const [badgeText, setBadgeText] = useState(design.stickyCartBadgeTextColor || "#ffffff");
  const [position, setPosition] = useState<StickyPosition>(design.stickyCartPosition || "bottom-right");
  const [device, setDevice] = useState<StickyDevice>(design.stickyCartDevice ?? "all");

  const renderIcon = (style: StickyIconStyle, color: string) => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {style === "cart" ? (
        <>
          <circle cx="9" cy="21" r="1" />
          <circle cx="20" cy="21" r="1" />
          <path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6" />
        </>
      ) : style === "tote" ? (
        <>
          <path d="M5 7h14l-1 14H6L5 7Z" />
          <path d="M9 10V6a3 3 0 0 1 6 0v4" />
        </>
      ) : (
        <>
          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
          <path d="M3 6h18" />
          <path d="M16 10a4 4 0 0 1-8 0" />
        </>
      )}
    </svg>
  );

  const previewPosStyle: React.CSSProperties =
    position === "bottom-left"
      ? { bottom: "18px", left: "18px" }
      : position === "top-right"
        ? { top: "54px", right: "18px" }
        : position === "top-left"
          ? { top: "54px", left: "18px" }
          : position === "middle-right"
            ? { top: "50%", right: "14px", transform: "translateY(-50%)" }
            : { bottom: "18px", right: "18px" };

  return (
    <div className="upcart-admin-shell">
      <main className="upcart-admin-main">
        {actionData && "message" in actionData && actionData.message ? (
          <s-banner tone="success" heading={actionData.message} />
        ) : null}
        {actionData && "error" in actionData && actionData.error ? (
          <s-banner tone="critical" heading={actionData.error} />
        ) : null}

        <Form method="post" className="upcart-admin-stack">
          <input type="hidden" name="intent" value="save-sticky" />
          <input type="hidden" name="stickyCartEnabled" value={enabled ? "true" : "false"} />
          <input type="hidden" name="stickyCartIconStyle" value={iconStyle} />

          <header className="upcart-admin-header">
            <div>
              <h1 className="upcart-admin-h1">Sticky Cart</h1>
              <p className="upcart-admin-sub">
                Show or hide the floating cart button. When disabled, shoppers open the Cartzen drawer via your theme&apos;s header cart icon.
              </p>
            </div>
            <div className="upcart-admin-header-actions">
              <span className={`upcart-carts-pill ${enabled ? "upcart-carts-pill--active" : "upcart-carts-pill--draft"}`}>
                <span className="upcart-carts-pill-dot" aria-hidden="true" />
                {enabled ? "Enabled" : "Disabled"}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label="Toggle floating sticky cart button"
                onClick={() => setEnabled((v) => !v)}
                className={`upcart-admin-switch ${enabled ? "is-on" : ""}`}
              >
                <span className="upcart-admin-switch-thumb" />
              </button>
              <button type="submit" className="upcart-carts-btn-primary" disabled={isBusy}>
                Save
              </button>
            </div>
          </header>

          <div className="upcart-sticky-grid">
            <div className="upcart-admin-stack">
              <section className="upcart-admin-card">
                <div>
                  <h2 className="upcart-carts-section-title">Button Design Settings</h2>
                  <p className="upcart-admin-sub">
                    Configure your floating sticky cart icon, colors, position, and device visibility.
                  </p>
                </div>

                <div className="upcart-carts-field">
                  <span>Cart Icon</span>
                  <div className="upcart-sticky-icon-row">
                    {(["bag", "tote", "cart"] as StickyIconStyle[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setIconStyle(st)}
                        aria-label={`Select ${st} icon`}
                        className={`upcart-sticky-icon-choice ${iconStyle === st ? "is-selected" : ""}`}
                      >
                        {renderIcon(st, "#0a0a0a")}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="upcart-admin-grid-2">
                  <label className="upcart-carts-field">
                    <span>Background Color</span>
                    <div className="upcart-sticky-color-box">
                      <input type="color" name="stickyCartBgColor" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="upcart-sticky-color-input" />
                      <span className="upcart-sticky-color-hex">{bgColor.toUpperCase()}</span>
                    </div>
                  </label>
                  <label className="upcart-carts-field">
                    <span>Icon Color</span>
                    <div className="upcart-sticky-color-box">
                      <input type="color" name="stickyCartIconColor" value={iconColor} onChange={(e) => setIconColor(e.target.value)} className="upcart-sticky-color-input" />
                      <span className="upcart-sticky-color-hex">{iconColor.toUpperCase()}</span>
                    </div>
                  </label>
                  <label className="upcart-carts-field">
                    <span>Quantity Background Color</span>
                    <div className="upcart-sticky-color-box">
                      <input type="color" name="stickyCartBadgeBgColor" value={badgeBg} onChange={(e) => setBadgeBg(e.target.value)} className="upcart-sticky-color-input" />
                      <span className="upcart-sticky-color-hex">{badgeBg.toUpperCase()}</span>
                    </div>
                  </label>
                  <label className="upcart-carts-field">
                    <span>Quantity Text Color</span>
                    <div className="upcart-sticky-color-box">
                      <input type="color" name="stickyCartBadgeTextColor" value={badgeText} onChange={(e) => setBadgeText(e.target.value)} className="upcart-sticky-color-input" />
                      <span className="upcart-sticky-color-hex">{badgeText.toUpperCase()}</span>
                    </div>
                  </label>
                </div>

                <div className="upcart-admin-grid-2">
                  <label className="upcart-carts-field">
                    <span>Sticky Cart Position</span>
                    <select name="stickyCartPosition" value={position} onChange={(e) => setPosition(e.target.value as StickyPosition)} className="upcart-carts-select upcart-carts-select--full">
                      <option value="bottom-right">Bottom Right</option>
                      <option value="bottom-left">Bottom Left</option>
                      <option value="middle-right">Middle Right</option>
                      <option value="top-right">Top Right</option>
                      <option value="top-left">Top Left</option>
                    </select>
                  </label>
                  <label className="upcart-carts-field">
                    <span>Device Settings</span>
                    <select name="stickyCartDevice" value={device} onChange={(e) => setDevice(e.target.value as StickyDevice)} className="upcart-carts-select upcart-carts-select--full">
                      <option value="all">Show on all devices</option>
                      <option value="desktop">Desktop only</option>
                      <option value="mobile">Mobile only</option>
                    </select>
                  </label>
                </div>
              </section>

              {!canCustomCss ? (
                <ProFeatureGate
                  title="Sticky Cart Custom CSS"
                  requiredPlan="Pro"
                  description="Upgrade to the Pro plan in Settings to add custom CSS overrides to your sticky cart."
                />
              ) : (
                <section className="upcart-admin-card">
                  <h2 className="upcart-carts-section-title">Custom CSS</h2>
                  <textarea
                    name="stickyCustomCss"
                    rows={4}
                    defaultValue={stickyCustomCss}
                    placeholder=".icart-sticky-bubble { box-shadow: ... }"
                    className="upcart-admin-textarea"
                  />
                </section>
              )}
            </div>

            <aside className="upcart-sticky-preview">
              <div className="upcart-sticky-preview-bar">
                <div className="upcart-sticky-preview-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
                <div className="upcart-sticky-preview-label">
                  <span>Theme Header Cart</span>
                  <span className="upcart-carts-pill upcart-carts-pill--draft">1 item</span>
                </div>
              </div>

              {enabled ? (
                <div
                  className="upcart-sticky-preview-bubble"
                  style={{
                    ...previewPosStyle,
                    background: bgColor,
                  }}
                >
                  {renderIcon(iconStyle, iconColor)}
                  <span
                    className="upcart-sticky-preview-badge"
                    style={{ background: badgeBg, color: badgeText }}
                  >
                    1
                  </span>
                </div>
              ) : (
                <div className="upcart-sticky-preview-empty">
                  Floating Sticky Cart icon is hidden. Customers open Cartzen from your theme&apos;s header cart icon.
                </div>
              )}
            </aside>
          </div>
        </Form>
      </main>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
