import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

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
  const [templates, icartMeta] = await Promise.all([
    scope.cartTemplates.list(),
    scope.icartMeta.get(),
  ]);
  const overlay =
    templates.find((t) => t.status === "ACTIVE" && t.cartMode !== "FULL_CART") ??
    templates.find((t) => t.cartMode !== "FULL_CART") ??
    null;

  return {
    design: overlay ? parseCartDesign(overlay.designJson) : DEFAULT_CART_DESIGN,
    stickyCustomCss: icartMeta.stickyCustomCss,
    hasOverlay: Boolean(overlay),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "save-sticky") {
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
    const stickyCustomCss = String(formData.get("stickyCustomCss") ?? "");

    const templates = await scope.cartTemplates.list();
    for (const t of templates) {
      if (t.cartMode === "FULL_CART") continue;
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
    await scope.icartMeta.update({ stickyCustomCss });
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
  const { design, stickyCustomCss } = useLoaderData<typeof loader>();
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
    <s-page heading="Sticky Cart">
      <div className="cfg-stack">
        {actionData && "message" in actionData && actionData.message ? (
          <s-banner tone="success" heading={actionData.message} />
        ) : null}

        <Form method="post" className="cfg-stack">
          <input type="hidden" name="intent" value="save-sticky" />
          <input type="hidden" name="stickyCartEnabled" value={enabled ? "true" : "false"} />
          <input type="hidden" name="stickyCartIconStyle" value={iconStyle} />

          <div className="cfg-page-topbar">
            <div>
              <h2 className="cfg-page-title">Sticky Cart</h2>
              <p className="cfg-page-subtitle">
                Show or hide the floating cart button. When disabled, shoppers open the Cartzen drawer via your theme&apos;s header cart icon.
              </p>
            </div>
            <div className="cfg-inline-actions">
              <span style={{ fontSize: "13px", fontWeight: 600 }}>
                {enabled ? "Sticky cart button enabled" : "Sticky cart button disabled"}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={() => setEnabled((v) => !v)}
                className={`upcart-switch ${enabled ? "is-on" : ""}`}
              >
                <span className="upcart-switch-thumb" />
              </button>
              <s-button type="submit" variant="primary" disabled={isBusy}>Save</s-button>
            </div>
          </div>

          <div className="upcart-two-col">
            <div className="cfg-stack">
              <div className="cfg-card">
                <div>
                  <h3 className="cfg-card-title">Button Design Settings</h3>
                  <p className="cfg-card-desc">Perfect your Sticky Cart design and placement.</p>
                </div>

                <div className="icart-field">
                  <span>Cart Icon</span>
                  <div className="cfg-inline-actions">
                    {(["bag", "tote", "cart"] as StickyIconStyle[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setIconStyle(st)}
                        style={{
                          width: "42px",
                          height: "42px",
                          borderRadius: "8px",
                          border: iconStyle === st ? "2px solid #008060" : "1px solid #d1d5db",
                          background: iconStyle === st ? "#ecfdf5" : "#fff",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: "pointer",
                        }}
                      >
                        {renderIcon(st, "#111827")}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="icart-grid-2">
                  <label className="icart-field">Background Color<input type="color" name="stickyCartBgColor" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="icart-input" /></label>
                  <label className="icart-field">Icon Color<input type="color" name="stickyCartIconColor" value={iconColor} onChange={(e) => setIconColor(e.target.value)} className="icart-input" /></label>
                  <label className="icart-field">Quantity Background Color<input type="color" name="stickyCartBadgeBgColor" value={badgeBg} onChange={(e) => setBadgeBg(e.target.value)} className="icart-input" /></label>
                  <label className="icart-field">Quantity Text Color<input type="color" name="stickyCartBadgeTextColor" value={badgeText} onChange={(e) => setBadgeText(e.target.value)} className="icart-input" /></label>
                </div>

                <div className="icart-grid-2">
                  <label className="icart-field">
                    Sticky Cart Position
                    <select name="stickyCartPosition" value={position} onChange={(e) => setPosition(e.target.value as StickyPosition)} className="icart-select">
                      <option value="bottom-right">Bottom Right</option>
                      <option value="bottom-left">Bottom Left</option>
                      <option value="middle-right">Middle Right</option>
                      <option value="top-right">Top Right</option>
                      <option value="top-left">Top Left</option>
                    </select>
                  </label>
                  <label className="icart-field">
                    Device Settings
                    <select name="stickyCartDevice" value={device} onChange={(e) => setDevice(e.target.value as StickyDevice)} className="icart-select">
                      <option value="all">Show on all devices</option>
                      <option value="desktop">Desktop only</option>
                      <option value="mobile">Mobile only</option>
                    </select>
                  </label>
                </div>
              </div>

              <div className="cfg-card">
                <h3 className="cfg-card-title">Custom CSS</h3>
                <textarea name="stickyCustomCss" rows={4} defaultValue={stickyCustomCss} placeholder=".icart-sticky-bubble { box-shadow: ... }" className="icart-textarea" />
              </div>
            </div>

            <div className="cfg-card" style={{ minHeight: "340px", position: "relative", background: "#f9fafb" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBottom: "10px", borderBottom: "1px solid #e5e7eb" }}>
                <div style={{ display: "flex", gap: "6px" }}>
                  <span style={{ width: "10px", height: "10px", borderRadius: "999px", background: "#e5e7eb" }} />
                  <span style={{ width: "10px", height: "10px", borderRadius: "999px", background: "#e5e7eb" }} />
                  <span style={{ width: "10px", height: "10px", borderRadius: "999px", background: "#e5e7eb" }} />
                </div>
                <span style={{ fontSize: "11.5px", color: "#6b7280", fontWeight: 600 }}>Theme Header Cart Icon 🛍 (1)</span>
              </div>

              {enabled ? (
                <div
                  style={{
                    position: "absolute",
                    ...previewPosStyle,
                    width: "56px",
                    height: "56px",
                    borderRadius: "999px",
                    background: bgColor,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow: "0 8px 20px rgba(0,0,0,.22)",
                  }}
                >
                  {renderIcon(iconStyle, iconColor)}
                  <span style={{ position: "absolute", top: "-4px", right: "-4px", width: "20px", height: "20px", borderRadius: "999px", background: badgeBg, color: badgeText, border: "2px solid #fff", fontSize: "11px", fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    1
                  </span>
                </div>
              ) : (
                <div style={{ margin: "auto", textAlign: "center", color: "#6b7280", fontSize: "13px" }}>
                  Floating Sticky Cart icon is hidden. Customers use your theme&apos;s header cart icon.
                </div>
              )}
            </div>
          </div>
        </Form>
      </div>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
