import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ColorSwatchField } from "../components/icart/ColorSwatchField";
import { EditorChoices } from "../components/icart/EditorFields";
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
    const iconStyleRaw = String(formData.get("stickyCartIconStyle") ?? "bag");
    const iconStyle: StickyIconStyle =
      iconStyleRaw === "tote" || iconStyleRaw === "cart" || iconStyleRaw === "custom"
        ? iconStyleRaw
        : "bag";
    const customIconUrl = String(formData.get("stickyCartCustomIconUrl") ?? "").trim();
    if (customIconUrl && !/^https?:\/\/\S+$/i.test(customIconUrl) && !/^\/\S+$/.test(customIconUrl)) {
      return Response.json(
        { error: "Enter a valid http(s) or relative image URL for the custom sticky icon." },
        { status: 400 },
      );
    }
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
          stickyCartCustomIconUrl: customIconUrl,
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
  const [customIconUrl, setCustomIconUrl] = useState(design.stickyCartCustomIconUrl ?? "");
  const [bgColor, setBgColor] = useState(design.stickyCartBgColor || "#008060");
  const [iconColor, setIconColor] = useState(design.stickyCartIconColor || "#ffffff");
  const [badgeBg, setBadgeBg] = useState(design.stickyCartBadgeBgColor || "#111827");
  const [badgeText, setBadgeText] = useState(design.stickyCartBadgeTextColor || "#ffffff");
  const [position, setPosition] = useState<StickyPosition>(design.stickyCartPosition || "bottom-right");
  const [device, setDevice] = useState<StickyDevice>(design.stickyCartDevice ?? "all");

  const renderIcon = (style: StickyIconStyle, color: string, customUrl?: string) => {
    const cleanUrl = (customUrl ?? "").trim();
    if (style === "custom" && cleanUrl) {
      return (
        <img
          src={cleanUrl}
          alt=""
          className="cartzen-sticky-bubble-img"
        />
      );
    }
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {style === "custom" ? (
          <>
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <path d="m21 15-5-5L5 21" />
          </>
        ) : style === "cart" ? (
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
  };

  const iconChoices: Array<{ value: StickyIconStyle; label: string; illustration: React.ReactNode }> = [
    { value: "bag", label: "Shopping bag", illustration: renderIcon("bag", "#303030") },
    { value: "tote", label: "Minimal tote", illustration: renderIcon("tote", "#303030") },
    { value: "cart", label: "Classic cart", illustration: renderIcon("cart", "#303030") },
    { value: "custom", label: "Custom icon", illustration: renderIcon("custom", "#303030", customIconUrl) },
  ];

  const previewPosStyle: React.CSSProperties =
    position === "bottom-left"
      ? { bottom: "16px", left: "16px" }
      : position === "top-right"
        ? { top: "16px", right: "16px" }
        : position === "top-left"
          ? { top: "16px", left: "16px" }
          : position === "middle-right"
            ? { top: "50%", right: "14px", transform: "translateY(-50%)" }
            : { bottom: "16px", right: "16px" };

  const posLabel =
    position === "bottom-left"
      ? "Bottom Left"
      : position === "top-right"
        ? "Top Right"
        : position === "top-left"
          ? "Top Left"
          : position === "middle-right"
            ? "Middle Right"
            : "Bottom Right";

  const deviceLabel =
    device === "desktop" ? "Desktop only" : device === "mobile" ? "Mobile only" : "All devices";

  return (
    <s-page heading="Sticky cart" inlineSize="large">
      {actionData && "message" in actionData && actionData.message ? (
        <s-banner tone="success" heading={actionData.message} />
      ) : null}
      {actionData && "error" in actionData && actionData.error ? (
        <s-banner tone="critical" heading={actionData.error} />
      ) : null}

      <Form method="post">
        <input type="hidden" name="intent" value="save-sticky" />
        <input type="hidden" name="stickyCartEnabled" value={enabled ? "true" : "false"} />
        <input type="hidden" name="stickyCartIconStyle" value={iconStyle} />

        <s-stack gap="base">
          <s-section accessibilityLabel="Sticky Cart status and save">
            <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
              <s-stack gap="small-100">
                <s-stack direction="inline" gap="small" alignItems="center">
                  <s-heading>Floating sticky cart button</s-heading>
                  <s-badge tone={enabled ? "success" : "neutral"}>
                    {enabled ? "Enabled" : "Disabled"}
                  </s-badge>
                </s-stack>
                <s-text color="subdued">
                  Show a floating cart bubble on your storefront. When disabled, shoppers open Cartzen from your theme&apos;s header cart icon.
                </s-text>
              </s-stack>
              <s-stack direction="inline" gap="small" alignItems="center">
                <label className="cartzen-sticky-switch" title={enabled ? "Enabled on storefront" : "Disabled"}>
                  <input
                    type="checkbox"
                    checked={enabled}
                    aria-label="Floating sticky cart button"
                    onChange={(e) => setEnabled(e.currentTarget.checked)}
                  />
                  <span className="cartzen-sticky-switch-track" aria-hidden="true">
                    <span className="cartzen-sticky-switch-knob" />
                  </span>
                </label>
                <s-button
                  type="submit"
                  variant="primary"
                  loading={isBusy || undefined}
                  disabled={isBusy || undefined}
                >
                  Save
                </s-button>
              </s-stack>
            </s-stack>
          </s-section>

          <div className="cartzen-polaris-split">
            <s-stack gap="base">
              <s-section accessibilityLabel="Button Design Settings">
                <div className="cartzen-sticky-settings-body">
                  <s-stack gap="small-100">
                    <s-heading>Button design settings</s-heading>
                    <s-text color="subdued">
                      Customize the floating icon, colors, corner position, and device visibility.
                    </s-text>
                  </s-stack>

                  <div className="cartzen-sticky-icon-choices">
                    <EditorChoices
                      label="Cart icon"
                      name="stickyCartIconChoice"
                      value={iconStyle}
                      choices={iconChoices}
                      onChange={setIconStyle}
                    />
                  </div>

                  {iconStyle === "custom" ? (
                    <label className="cartzen-polaris-field">
                      <span>Custom icon image URL</span>
                      <input
                        type="url"
                        name="stickyCartCustomIconUrl"
                        value={customIconUrl}
                        onChange={(e) => setCustomIconUrl(e.target.value)}
                        placeholder="https://cdn.shopify.com/.../cart-icon.png"
                        className="cartzen-polaris-input"
                      />
                    </label>
                  ) : (
                    <input type="hidden" name="stickyCartCustomIconUrl" value={customIconUrl} />
                  )}

                  <div className="cartzen-sticky-divider" />

                  <div className="cartzen-polaris-grid-2 cartzen-sticky-colors">
                    <ColorSwatchField
                      label="Background color"
                      name="stickyCartBgColor"
                      defaultValue={bgColor}
                      onChange={setBgColor}
                    />
                    <ColorSwatchField
                      label="Icon color"
                      name="stickyCartIconColor"
                      defaultValue={iconColor}
                      onChange={setIconColor}
                    />
                    <ColorSwatchField
                      label="Quantity badge background"
                      name="stickyCartBadgeBgColor"
                      defaultValue={badgeBg}
                      onChange={setBadgeBg}
                    />
                    <ColorSwatchField
                      label="Quantity badge text"
                      name="stickyCartBadgeTextColor"
                      defaultValue={badgeText}
                      onChange={setBadgeText}
                    />
                  </div>

                  <div className="cartzen-sticky-divider" />

                  <div className="cartzen-polaris-grid-2">
                    <label className="cartzen-polaris-field">
                      <span>Sticky cart position</span>
                      <select
                        name="stickyCartPosition"
                        value={position}
                        onChange={(e) => setPosition(e.target.value as StickyPosition)}
                        className="cartzen-polaris-select"
                      >
                        <option value="bottom-right">Bottom Right</option>
                        <option value="bottom-left">Bottom Left</option>
                        <option value="middle-right">Middle Right</option>
                        <option value="top-right">Top Right</option>
                        <option value="top-left">Top Left</option>
                      </select>
                    </label>
                    <label className="cartzen-polaris-field">
                      <span>Device visibility</span>
                      <select
                        name="stickyCartDevice"
                        value={device}
                        onChange={(e) => setDevice(e.target.value as StickyDevice)}
                        className="cartzen-polaris-select"
                      >
                        <option value="all">Show on all devices</option>
                        <option value="desktop">Desktop only</option>
                        <option value="mobile">Mobile only</option>
                      </select>
                    </label>
                  </div>
                </div>
              </s-section>

              {!canCustomCss ? (
                <ProFeatureGate
                  title="Sticky Cart Custom CSS"
                  requiredPlan="Pro"
                  description="Upgrade to the Pro plan in Settings to add custom CSS overrides to your sticky cart."
                />
              ) : (
                <s-section accessibilityLabel="Sticky Cart Custom CSS">
                  <s-stack gap="small">
                    <s-heading>Custom CSS (Pro)</s-heading>
                    <textarea
                      name="stickyCustomCss"
                      rows={4}
                      defaultValue={stickyCustomCss}
                      placeholder=".icart-sticky-bubble { box-shadow: ... }"
                      className="cartzen-polaris-textarea"
                    />
                  </s-stack>
                </s-section>
              )}
            </s-stack>

            <s-section accessibilityLabel="Sticky Cart Live Preview">
              <s-stack gap="base">
                <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                  <s-heading>Live preview</s-heading>
                  <s-badge tone={enabled ? "success" : "neutral"}>
                    {enabled ? posLabel : "Hidden"}
                  </s-badge>
                </s-stack>
                <div className="cartzen-sticky-stage">
                  <div className="cartzen-sticky-chrome">
                    <div className="upcart-sticky-preview-dots" aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </div>
                    <div className="cartzen-sticky-url">yourstore.myshopify.com</div>
                    <div className="cartzen-sticky-hdr-cart" aria-hidden="true">
                      {renderIcon("bag", "#303030")}
                      <span>1</span>
                    </div>
                  </div>

                  <div className="cartzen-sticky-viewport">
                    <div className="cartzen-sticky-wireframe" aria-hidden="true">
                      <div className="cartzen-sticky-wf-nav">
                        <span className="cartzen-sticky-wf-brand" />
                        <div className="cartzen-sticky-wf-links">
                          <span />
                          <span />
                          <span />
                        </div>
                      </div>
                      <div className="cartzen-sticky-wf-hero" />
                      <div className="cartzen-sticky-wf-grid">
                        <div className="cartzen-sticky-wf-card">
                          <div className="cartzen-sticky-wf-img" />
                          <span />
                          <span className="is-short" />
                        </div>
                        <div className="cartzen-sticky-wf-card">
                          <div className="cartzen-sticky-wf-img" />
                          <span />
                          <span className="is-short" />
                        </div>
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
                        {renderIcon(iconStyle, iconColor, customIconUrl)}
                        <span
                          className="upcart-sticky-preview-badge"
                          style={{ background: badgeBg, color: badgeText }}
                        >
                          1
                        </span>
                      </div>
                    ) : (
                      <div className="cartzen-sticky-disabled-overlay">
                        <span>Floating button is turned off. Shoppers open Cartzen via the header cart icon.</span>
                      </div>
                    )}
                  </div>

                  <div className="cartzen-sticky-stage-foot">
                    <span>{enabled ? `${posLabel} · ${deviceLabel}` : "Storefront bubble hidden"}</span>
                    <span>Cartzen Sticky Cart</span>
                  </div>
                </div>
              </s-stack>
            </s-section>
          </div>
        </s-stack>
      </Form>

      <div className="cartzen-polaris-spacer" aria-hidden="true" />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
