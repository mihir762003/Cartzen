import { useState } from "react";

import {
  DEFAULT_CART_DESIGN,
  DEFAULT_TRUST_BADGES,
  UPSELL_STYLE_COLORS,
  type CartDesignConfig,
  type CartItemsWidgetConfig,
  type CartUpsellProductSpec,
  type CheckoutAddonsWidgetConfig,
  type CheckoutButtonWidgetConfig,
  type CountdownTimerWidgetConfig,
  type DiscountBoxWidgetConfig,
  type EmptyCartIconType,
  type HeaderWidgetConfig,
  type ProductUpsellWidgetConfig,
  type ProgressBarWidgetConfig,
  type ProgressTierSpec,
  type TrustBadgesWidgetConfig,
} from "../../modules/icart/shared";
import { formatMoneyCents, getCurrencySymbol } from "../shared/money";
import type { PreviewWidget } from "./CartLivePreview";
import { ColorSwatchField } from "./ColorSwatchField";
import { EditorChoices, EditorRangeField, EditorTokenField } from "./EditorFields";
import { EditorIcon, EmptyCartGlyph } from "./EditorIcons";
import { TrustBadgeEditor } from "./TrustBadgeEditor";
import { PaymentIconBadge } from "./PaymentIconBadge";
import { TierGiftPickerModal } from "./TierGiftPickerModal";
import { UpsellProductPickerModal } from "./UpsellProductPickerModal";

export type EditorModuleKey =
  | "design"
  | "header"
  | "announcements"
  | "tiered_rewards"
  | "discounts"
  | "recommendations"
  | "empty_cart"
  | "subscriptions"
  | "upsells"
  | "notes"
  | "addons"
  | "discount_codes"
  | "express_payments"
  | "trust_badges"
  | "footer_style"
  | "discount_rows"
  | "subtotal"
  | "secondary"
  | "checkout"
  | "settings";

interface WidgetInspectorPanelProps {
  widget: PreviewWidget;
  activeModule: EditorModuleKey;
  title: string;
  storeProducts: CartUpsellProductSpec[];
  currencyCode?: string;
  acceptedPayments?: string[];
  useDrawerOrder: boolean;
  design: CartDesignConfig;
  onLiveConfigChange?: (widgetId: string, configJson: Record<string, unknown>) => void;
}

const EXPRESS_GATEWAYS = [
  "Shop Pay",
  "Apple Pay",
  "Google Pay",
  "PayPal",
  "Amazon Pay",
  "Meta Pay",
  "Visa",
  "Mastercard",
  "Amex",
] as const;

export function WidgetInspectorPanel({
  widget,
  activeModule,
  title,
  storeProducts,
  currencyCode,
  acceptedPayments = [],
  useDrawerOrder,
  design,
  onLiveConfigChange,
}: WidgetInspectorPanelProps) {
  const cfg = widget.configJson;
  const [panelTab, setPanelTab] = useState<"settings" | "style">("settings");
  const pbCfg = cfg as unknown as ProgressBarWidgetConfig;
  const [tiers, setTiers] = useState<ProgressTierSpec[]>(pbCfg.tiers ?? []);
  const [calcMode, setCalcMode] = useState<ProgressBarWidgetConfig["calculationMode"]>(
    pbCfg.calculationMode ?? "CART_TOTAL",
  );
  const [showOnEmptyCart, setShowOnEmptyCart] = useState<boolean>(Boolean(pbCfg.showOnEmptyCart));
  const [autoAddFreeGift, setAutoAddFreeGift] = useState<boolean>(pbCfg.autoAddFreeGift !== false);
  const [completionText, setCompletionText] = useState<string>(
    pbCfg.completionText ?? "Success! You've unlocked all rewards.",
  );
  const [trackColor, setTrackColor] = useState<string>(pbCfg.trackColor ?? "#E5E7EB");
  const [barColor, setBarColor] = useState<string>(pbCfg.barColor ?? "#008060");
  const [completeIconColor, setCompleteIconColor] = useState<string>(pbCfg.completeIconColor ?? "#008060");
  const [incompleteIconColor, setIncompleteIconColor] = useState<string>(pbCfg.incompleteIconColor ?? "#4D4949");
  const [activeTierIdx, setActiveTierIdx] = useState(0);
  const [giftPickerTierIdx, setGiftPickerTierIdx] = useState<number | null>(null);

  const upCfg = cfg as unknown as ProductUpsellWidgetConfig;
  const [upsellSourceMode, setUpsellSourceMode] = useState<"related" | "manual">(
    upCfg.sourceMode === "manual" ? "manual" : "related",
  );
  const [upsellShowInEmptyCart, setUpsellShowInEmptyCart] = useState<boolean>(
    upCfg.sourceMode === "manual" && Boolean(upCfg.showInEmptyCart),
  );
  const [upsellProducts, setUpsellProducts] = useState<CartUpsellProductSpec[]>(
    Array.isArray(upCfg.products) ? upCfg.products : [],
  );
  const [upsellPickerOpen, setUpsellPickerOpen] = useState(false);
  const hCfg = cfg as unknown as HeaderWidgetConfig;
  const ciCfg = cfg as unknown as CartItemsWidgetConfig;
  const [emptyCartProducts, setEmptyCartProducts] = useState<CartUpsellProductSpec[]>(
    Array.isArray(ciCfg.emptyCartProducts) ? ciCfg.emptyCartProducts : [],
  );
  const [emptyPickerOpen, setEmptyPickerOpen] = useState(false);
  const [emptyAutoplay, setEmptyAutoplay] = useState<boolean>(ciCfg.emptyCartAutoplay !== false);
  const [headerTitleMode, setHeaderTitleMode] = useState<HeaderWidgetConfig["titleMode"]>(
    hCfg.titleMode ?? "inherit",
  );
  const [empIcon, setEmpIcon] = useState<EmptyCartIconType>(ciCfg.emptyCartIcon ?? "bag");
  const [empCtaRadius, setEmpCtaRadius] = useState<number>(
    Math.max(0, Math.min(99, ciCfg.emptyCartCtaRadiusPx ?? 99)),
  );
  const [empCustomColorOn, setEmpCustomColorOn] = useState<boolean>(
    Boolean(ciCfg.emptyCartIconColor || ciCfg.emptyCartIconBgColor || ciCfg.emptyCartBadgeBgColor),
  );

  const tbCfg = cfg as unknown as TrustBadgesWidgetConfig;
  const [gateways, setGateways] = useState<string[]>(
    Array.isArray(tbCfg.paymentGateways) ? tbCfg.paymentGateways : acceptedPayments,
  );

  const emitLive = (patch: Record<string, unknown>) => {
    onLiveConfigChange?.(widget.id, patch);
  };

  const emitLiveProgress = (patch: Partial<ProgressBarWidgetConfig>) => {
    if (widget.widgetType !== "PROGRESS_BAR" || !onLiveConfigChange) return;
    onLiveConfigChange(widget.id, {
      ...pbCfg,
      tiers,
      calculationMode: calcMode,
      showOnEmptyCart,
      autoAddFreeGift,
      completionText,
      trackColor,
      barColor,
      completeIconColor,
      incompleteIconColor,
      ...patch,
    });
  };

  const updateTier = (idx: number, patch: Partial<ProgressTierSpec>) => {
    const next = tiers.map((t, i) => (i === idx ? { ...t, ...patch } : t));
    setTiers(next);
    emitLiveProgress({ tiers: next });
  };

  const addTier = () => {
    if (tiers.length >= 4) return;
    const nextIdx = tiers.length;
    const next: ProgressTierSpec[] = [
      ...tiers,
      {
        id: `tier-${Date.now().toString(36)}`,
        title: nextIdx === 1 ? "Free Gift" : "Free Shipping",
        rewardType: nextIdx === 1 ? "FREE_GIFT" : "FREE_SHIPPING",
        thresholdType: calcMode === "QUANTITY" ? "QUANTITY" : "SUBTOTAL",
        thresholdValue: calcMode === "QUANTITY" ? nextIdx + 2 : (nextIdx + 2) * 5000,
        discountValue: 0,
        rewardDescription: "",
        titleBeforeAchieving: "",
      },
    ];
    setTiers(next);
    emitLiveProgress({ tiers: next });
    setActiveTierIdx(nextIdx);
  };

  const removeTier = (idx: number) => {
    const next = tiers.filter((_, i) => i !== idx);
    setTiers(next);
    emitLiveProgress({ tiers: next });
    setActiveTierIdx((i) => Math.max(0, Math.min(i, next.length - 1)));
  };

  const toggleGateway = (name: string) => {
    const next = gateways.includes(name)
      ? gateways.filter((g) => g !== name)
      : [...gateways, name];
    setGateways(next);
    emitLive({ paymentGateways: next });
  };

  const renderCheckHiddenInputs = (ca: Partial<CheckoutAddonsWidgetConfig>, omit: Array<keyof CheckoutAddonsWidgetConfig>) => {
    const keep = (k: keyof CheckoutAddonsWidgetConfig) => !omit.includes(k);
    return (
      <>
        {keep("enableProductAddon") && widget.enabled && ca.enableProductAddon ? <input type="hidden" name="enableProductAddon" value="on" /> : null}
        {keep("productAddonTitle") ? <input type="hidden" name="productAddonTitle" value={ca.productAddonTitle ?? "Priority Handling"} /> : null}
        {keep("productAddonPriceCents") ? <input type="hidden" name="productAddonPriceDollars" value={((ca.productAddonPriceCents ?? 499) / 100).toFixed(2)} /> : null}
        {keep("productAddonVariantId") ? <input type="hidden" name="productAddonVariantId" value={ca.productAddonVariantId ?? ""} /> : null}
        {keep("includeAddonsInCount") && ca.includeAddonsInCount ? <input type="hidden" name="includeAddonsInCount" value="on" /> : null}
        {keep("includeAddonTracking") && ca.includeAddonTracking ? <input type="hidden" name="includeAddonTracking" value="on" /> : null}
        {keep("enableSubscriptionUpgrade") && widget.enabled && ca.enableSubscriptionUpgrade ? <input type="hidden" name="enableSubscriptionUpgrade" value="on" /> : null}
        {keep("subscriptionDiscountPct") ? <input type="hidden" name="subscriptionDiscountPct" value={String(ca.subscriptionDiscountPct ?? 20)} /> : null}
        {keep("subscriptionLabel") ? <input type="hidden" name="subscriptionLabel" value={ca.subscriptionLabel ?? "Upgrade to {{selling_plan_group_name}}"} /> : null}
        {keep("overridePlanOptionsText") && ca.overridePlanOptionsText ? <input type="hidden" name="overridePlanOptionsText" value="on" /> : null}
        {keep("preventDowngrades") && ca.preventDowngrades ? <input type="hidden" name="preventDowngrades" value="on" /> : null}
        {keep("enableOrderNote") && widget.enabled && ca.enableOrderNote ? <input type="hidden" name="enableOrderNote" value="on" /> : null}
        {keep("noteTitle") ? <input type="hidden" name="noteTitle" value={ca.noteTitle ?? ""} /> : null}
        {keep("orderNotePlaceholder") ? <input type="hidden" name="orderNotePlaceholder" value={ca.orderNotePlaceholder ?? "Add delivery instructions..."} /> : null}
        {keep("notePlacement") ? <input type="hidden" name="notePlacement" value={ca.notePlacement ?? "top_footer"} /> : null}
        {keep("enableTermsCheckbox") && widget.enabled && ca.enableTermsCheckbox ? <input type="hidden" name="enableTermsCheckbox" value="on" /> : null}
        {keep("termsLabel") ? <input type="hidden" name="termsLabel" value={ca.termsLabel ?? "I agree to the terms & conditions"} /> : null}
      </>
    );
  };

  const renderSettingsTabs = () => (
    <div className="cartzen-editor-segment" role="group" aria-label={`${title} view`}>
      <button type="button" aria-pressed={panelTab === "settings"} onClick={() => setPanelTab("settings")}>
        <EditorIcon name="settings" /> Settings
      </button>
      <button type="button" aria-pressed={panelTab === "style"} onClick={() => setPanelTab("style")}>
        <EditorIcon name="palette" /> Style
      </button>
    </div>
  );

  const renderModuleFields = () => {
    const wt = widget.widgetType;

    if (wt === "HEADER") {
      const h = cfg as unknown as HeaderWidgetConfig;
      const updateTitleStyle = (patch: Partial<HeaderWidgetConfig>) => {
        if (headerTitleMode !== "logo") setHeaderTitleMode("custom");
        emitLive({ ...patch, ...(headerTitleMode !== "logo" ? { titleMode: "custom" } : {}) });
      };
      return (
        <>
          {renderSettingsTabs()}
          <input type="hidden" name="titleMode" value={headerTitleMode} />
          <div className="cartzen-editor-fields" hidden={panelTab !== "settings"} onInvalid={() => setPanelTab("settings")}>
            <EditorChoices appearance="inline" label="Show" name="headerContent" value={headerTitleMode === "logo" ? "logo" : "text"}
              choices={[{ value: "text", label: "Text" }, { value: "logo", label: "Logo" }]}
              onChange={(choice) => {
                const titleMode = choice === "logo" ? "logo" : h.headerTitleSizePx || h.headerTitleColor ? "custom" : "inherit";
                setHeaderTitleMode(titleMode);
                emitLive({ titleMode });
              }} />
            <div hidden={headerTitleMode === "logo"}>
              <EditorTokenField label="Text" name="heading" value={h.heading ?? "Your Shopping Cart"} token="{{cart_quantity}}" onChange={(heading) => emitLive({ heading })} />
            </div>
            <label className="icart-field" hidden={headerTitleMode !== "logo"}>
              Logo image URL
              <input type={headerTitleMode === "logo" ? "url" : "hidden"} name="brandLogoUrl" className="icart-input"
                value={h.brandLogoUrl ?? ""} onChange={(event) => emitLive({ brandLogoUrl: event.currentTarget.value })} />
            </label>
            <details className="cartzen-editor-subsection">
              <summary>Additional settings</summary>
              <div className="cartzen-editor-fields">
                <label className="icart-check">
                  <input type="checkbox" name="showItemCount" defaultChecked={h.showItemCount !== false} onChange={(e) => emitLive({ showItemCount: e.target.checked })} />
                  <span>Show item count</span>
                </label>
                <label className="icart-field">
                  Announcement
                  <input type="text" name="announcementText" defaultValue={h.announcementText ?? ""} className="icart-input" onChange={(e) => emitLive({ announcementText: e.target.value })} />
                </label>
              </div>
            </details>
          </div>
          <div className="cartzen-editor-fields" hidden={panelTab !== "style"} onInvalid={() => setPanelTab("style")}>
            <div className="cartzen-editor-split-fields">
              <EditorChoices appearance="inline" label="Alignment" name="alignment" value={h.alignment ?? "side"}
                choices={[{ value: "side", label: "Left" }, { value: "center", label: "Center" }, { value: "right", label: "Right" }]}
                onChange={(alignment) => emitLive({ alignment })} />
              <EditorRangeField label="Text size" name="headerTitleSizePx" min={12} max={36} value={h.headerTitleSizePx ?? 16}
                onChange={(headerTitleSizePx) => updateTitleStyle({ headerTitleSizePx })} />
            </div>
            <div className="icart-grid-2">
              <ColorSwatchField label="Background" name="headerBgColor" defaultValue={h.headerBgColor ?? "#ffffff"} onChange={(headerBgColor) => emitLive({ headerBgColor })} />
              <ColorSwatchField label="Text and icon" name="headerTitleColor" defaultValue={h.headerTitleColor || DEFAULT_CART_DESIGN.headingColor}
                onChange={(headerTitleColor) => updateTitleStyle({ headerTitleColor, closeIconColor: headerTitleColor })} />
            </div>
            <details className="cartzen-editor-subsection">
              <summary>Additional style</summary>
              <div className="cartzen-editor-fields">
                <div className="icart-grid-2">
                  <label className="icart-field">Height
                    <select name="height" defaultValue={h.height ?? "tall"} className="icart-select" onChange={(e) => emitLive({ height: e.target.value })}>
                      <option value="slim">Slim</option><option value="tall">Tall</option>
                    </select>
                  </label>
                  <label className="icart-field">Bottom border
                    <select name="bottomBorder" defaultValue={h.bottomBorder ?? "thin"} className="icart-select" onChange={(e) => emitLive({ bottomBorder: e.target.value })}>
                      <option value="none">None</option><option value="thin">Thin</option>
                    </select>
                  </label>
                  <label className="icart-field">Heading element
                    <select name="headingElement" defaultValue={h.headingElement ?? "h3"} className="icart-select" onChange={(e) => emitLive({ headingElement: e.target.value })}>
                      <option value="h2">H2</option><option value="h3">H3</option><option value="h4">H4</option>
                    </select>
                  </label>
                  <label className="icart-field">Close button position
                    <select name="closeButtonLocation" defaultValue={h.closeButtonLocation ?? "right"} className="icart-select" onChange={(e) => emitLive({ closeButtonLocation: e.target.value })}>
                      <option value="left">Left</option><option value="right">Right</option>
                    </select>
                  </label>
                  <ColorSwatchField label="Close button background" name="closeBgColor" defaultValue={h.closeBgColor ?? "#f2f4f2"} onChange={(closeBgColor) => emitLive({ closeBgColor })} />
                  <ColorSwatchField label="Close icon color" name="closeIconColor" defaultValue={h.closeIconColor ?? "#191c1b"} onChange={(closeIconColor) => emitLive({ closeIconColor })} />
                </div>
              </div>
            </details>
          </div>
        </>
      );
    }

    if (wt === "COUNTDOWN_TIMER") {
      const ct = cfg as unknown as CountdownTimerWidgetConfig;
      return (
        <>
          {renderSettingsTabs()}
          <div className="cartzen-editor-fields" hidden={panelTab !== "settings"} onInvalid={() => setPanelTab("settings")}>
            <div hidden={useDrawerOrder}>
              <label className="icart-field">
                Position
                <select name="position" defaultValue={ct.position ?? "before_products"} className="icart-select" onChange={(e) => emitLive({ position: e.target.value })}>
                  <option value="before_products">Before products</option>
                  <option value="after_products">After products</option>
                </select>
              </label>
            </div>
            <div className="cartzen-editor-timer-fields">
              <div className="icart-field">
                <label htmlFor="cartzen-timer-minutes">Timer</label>
                <div className="cartzen-editor-number">
                  <input type="number" id="cartzen-timer-minutes" name="minutes" min="0" max="120" defaultValue={ct.minutes ?? 10} className="icart-input" onChange={(e) => emitLive({ minutes: Number(e.target.value) || 0 })} />
                  <span>min</span>
                </div>
              </div>
              <EditorTokenField label="Text" name="messageTemplate" value={ct.messageTemplate ?? "Your products are reserved for {TIMER} minutes!"}
                token="{{timer}}" onChange={(messageTemplate) => emitLive({ messageTemplate })} />
            </div>
            <input type="hidden" name="timerBehavior" value="1" />
            <label className="icart-check"><input type="checkbox" name="clearCartOnExpiry" defaultChecked={ct.clearCartOnExpiry === true}
              onChange={(event) => emitLive({ clearCartOnExpiry: event.currentTarget.checked })} />Remove all cart items when timer ends</label>
            <label className="icart-check"><input type="checkbox" name="resetOnAdd" defaultChecked={ct.resetOnAdd !== false}
              onChange={(event) => emitLive({ resetOnAdd: event.currentTarget.checked })} />Reset timer when products are added to cart</label>
          </div>
          <div className="cartzen-editor-fields" hidden={panelTab !== "style"} onInvalid={() => setPanelTab("style")}>
            <EditorChoices label="Type" name="appearance" value={ct.appearance ?? "classic"} onChange={(appearance) => emitLive({ appearance })}
              choices={[
                { value: "classic", label: "Classic", illustration: <span className="cartzen-editor-timer-sample"><i /><b>08:59</b></span> },
                { value: "flip", label: "Flip", illustration: <span className="cartzen-editor-timer-sample is-flip"><i /><b>08:59</b></span> },
              ]} />
            <div className="cartzen-editor-style-group">
              <h3>Colors</h3>
              <div className="icart-grid-2">
                <ColorSwatchField label="Text" name="textColor" defaultValue={ct.textColor || design.accentColor} onChange={(textColor) => emitLive({ textColor })} />
                <ColorSwatchField label="Background" name="bgColor" defaultValue={ct.bgColor ?? "#CDF0F0"} onChange={(bgColor) => emitLive({ bgColor })} />
              </div>
            </div>
            <details className="cartzen-editor-subsection">
              <summary>Additional style</summary>
              <div className="cartzen-editor-fields">
                <div className="icart-grid-2">
                  <label className="icart-field">Height
                    <select name="height" defaultValue={ct.height ?? "normal"} className="icart-select" onChange={(e) => emitLive({ height: e.target.value })}>
                      <option value="slim">Slim</option><option value="normal">Normal</option><option value="thick">Thick</option>
                    </select>
                  </label>
                  <EditorRangeField label="Text size" name="fontSizePx" min={10} max={24} value={ct.fontSizePx ?? 13} onChange={(fontSizePx) => emitLive({ fontSizePx })} />
                </div>
                <ColorSwatchField label="Border" name="borderColor" defaultValue={ct.borderColor ?? "#C5F6FD"} onChange={(borderColor) => emitLive({ borderColor })} />
              </div>
            </details>
          </div>
        </>
      );
    }

    if (wt === "PROGRESS_BAR") {
      const activeTier = tiers[activeTierIdx] ?? null;
      const showSettings = panelTab === "settings";
      const showAppearance = panelTab === "style";

      return (
        <>
          <input type="hidden" name="tiersJson" value={JSON.stringify(tiers)} />
          <input type="hidden" name="calculationMode" value={calcMode ?? "CART_TOTAL"} />
          <input type="hidden" name="progressAppearance" value={pbCfg.appearance ?? "classic"} />
          <input type="hidden" name="defaultMessage" value={pbCfg.defaultMessage ?? ""} />
          <input type="hidden" name="unlockedMessage" value={pbCfg.unlockedMessage ?? ""} />
          {pbCfg.showIcons !== false ? <input type="hidden" name="showProgressIcons" value="on" /> : null}
          {pbCfg.showEmojis ? <input type="hidden" name="showProgressEmojis" value="on" /> : null}
          <input type="hidden" name="progressIconSizePx" value={pbCfg.iconSizePx ?? 34} />
          <input type="hidden" name="completionText" value={completionText} />
          <input type="hidden" name="trackColor" value={trackColor} />
          <input type="hidden" name="barColor" value={barColor} />
          <input type="hidden" name="completeIconColor" value={completeIconColor} />
          <input type="hidden" name="incompleteIconColor" value={incompleteIconColor} />
          {showOnEmptyCart ? <input type="hidden" name="showOnEmptyCart" value="on" /> : null}
          {autoAddFreeGift ? <input type="hidden" name="autoAddFreeGift" value="on" /> : null}

          {renderSettingsTabs()}

          {showSettings ? (
            <>
              <div className="upcart-card">
                <div>
                  <h3 className="upcart-card-title">Behavior &amp; triggers</h3>
                  <p className="upcart-card-desc">Control when the rewards bar appears and how gifts are fulfilled.</p>
                </div>

                <div className="upcart-toggle-row" role="presentation" onClick={() => {
                  const next = !showOnEmptyCart;
                  setShowOnEmptyCart(next);
                  emitLiveProgress({ showOnEmptyCart: next });
                }}>
                  <div>
                    <span className="upcart-toggle-row-title">Show rewards on empty cart</span>
                    <span className="upcart-toggle-row-sub">Display the progress bar even when the customer has 0 items in their cart.</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showOnEmptyCart}
                    aria-label="Show rewards on empty cart"
                    className={`upcart-switch ${showOnEmptyCart ? "is-on" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const next = !showOnEmptyCart;
                      setShowOnEmptyCart(next);
                      emitLiveProgress({ showOnEmptyCart: next });
                    }}
                  >
                    <span className="upcart-switch-thumb" />
                  </button>
                </div>

                <div className="upcart-toggle-row" role="presentation" onClick={() => {
                  const next = !autoAddFreeGift;
                  setAutoAddFreeGift(next);
                  emitLiveProgress({ autoAddFreeGift: next });
                }}>
                  <div>
                    <span className="upcart-toggle-row-title">Auto-add unlocked Free Gift</span>
                    <span className="upcart-toggle-row-sub">Automatically add the complimentary gift SKU when the customer hits the threshold.</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoAddFreeGift}
                    aria-label="Auto-add unlocked Free Gift"
                    className={`upcart-switch ${autoAddFreeGift ? "is-on" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const next = !autoAddFreeGift;
                      setAutoAddFreeGift(next);
                      emitLiveProgress({ autoAddFreeGift: next });
                    }}
                  >
                    <span className="upcart-switch-thumb" />
                  </button>
                </div>

                <div className="icart-grid-2">
                  <label className="icart-field">
                    Rewards calculation
                    <select
                      value={calcMode}
                      onChange={(e) => {
                        const next = e.target.value as ProgressBarWidgetConfig["calculationMode"];
                        setCalcMode(next);
                        const mapped: ProgressTierSpec[] = tiers.map((t) => ({
                          ...t,
                          thresholdType: next === "QUANTITY" ? "QUANTITY" : "SUBTOTAL",
                          thresholdValue:
                            next === "QUANTITY" && t.thresholdType !== "QUANTITY"
                              ? Math.max(1, Math.round(t.thresholdValue / 1000) || 2)
                              : next !== "QUANTITY" && t.thresholdType === "QUANTITY"
                                ? Math.max(100, t.thresholdValue * 2500)
                                : t.thresholdValue,
                        }));
                        setTiers(mapped);
                        emitLiveProgress({ calculationMode: next, tiers: mapped });
                      }}
                      className="icart-select"
                    >
                      <option value="CART_TOTAL">Cart total ({currencyCode})</option>
                      <option value="SUBTOTAL_BEFORE_DISCOUNT">Subtotal before discounts</option>
                      <option value="QUANTITY">Cart item quantity</option>
                    </select>
                  </label>
                  <label className="icart-field">
                    All promotions unlocked text
                    <input
                      type="text"
                      value={completionText}
                      onChange={(e) => {
                        setCompletionText(e.target.value);
                        emitLiveProgress({ completionText: e.target.value });
                      }}
                      className="icart-input"
                    />
                  </label>
                </div>
                <EditorTokenField label="Default text" name="defaultMessagePreview" value={pbCfg.defaultMessage ?? ""} token="{{progress_needed}}"
                  onChange={(defaultMessage) => emitLiveProgress({ defaultMessage })} />
                <EditorTokenField label="Unlocked text" name="unlockedMessagePreview" value={pbCfg.unlockedMessage ?? ""} token="{{unlocked_promo_title}}"
                  onChange={(unlockedMessage) => emitLiveProgress({ unlockedMessage })} />
              </div>
            </>
          ) : null}

          {showSettings ? (
            <>
              <h3 className="upcart-card-title">Default tiers</h3>
              <div className="upcart-tier-bar">
                <div className="upcart-tier-pills">
                  {tiers.map((t, i) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`upcart-tier-pill ${activeTierIdx === i ? "is-active" : ""}`}
                      onClick={() => setActiveTierIdx(i)}
                    >
                      <span>Tier {i + 1} · {t.title || "Reward"}</span>
                    </button>
                  ))}
                  {tiers.length < 4 ? (
                    <button type="button" className="upcart-tier-pill is-add" onClick={addTier}>
                      + Add tier
                    </button>
                  ) : null}
                </div>
                <span className="upcart-tier-count">{tiers.length} of 4 tiers used</span>
              </div>

              {activeTier ? (
                <div className="upcart-card">
                  <div className="upcart-card-head">
                    <div>
                      <h3 className="upcart-card-title">Tier {activeTierIdx + 1} configuration</h3>
                      <p className="upcart-card-desc">Define the threshold and customer facing copy for this milestone.</p>
                    </div>
                    {tiers.length > 1 ? (
                      <button type="button" className="upcart-remove-btn" onClick={() => removeTier(activeTierIdx)}>
                        <EditorIcon name="trash" size={14} />
                        <span>Remove</span>
                      </button>
                    ) : null}
                  </div>

                  <div className="icart-grid-2">
                    <label className="icart-field">
                      Reward type
                      <select
                        className="icart-select"
                        value={activeTier.rewardType}
                        onChange={(e) => {
                          const rewardType = e.target.value as ProgressTierSpec["rewardType"];
                          // A discount tier needs a value, so start it at 10% or 10.00 instead of an invalid 0.
                          const discountValue = rewardType === "PERCENTAGE" ? 10 : rewardType === "FIXED_AMOUNT" ? 1000 : 0;
                          updateTier(activeTierIdx, { rewardType, discountValue });
                        }}
                      >
                        <option value="FREE_SHIPPING">Free shipping</option>
                        <option value="PERCENTAGE">Percentage discount (%)</option>
                        <option value="FIXED_AMOUNT">Fixed discount ({currencyCode})</option>
                        <option value="FREE_GIFT">Product (Free Gift)</option>
                      </select>
                    </label>
                    <label className="icart-field">
                      {activeTier.thresholdType === "QUANTITY" ? "Minimum quantity" : `Minimum amount (${currencyCode})`}
                      <div className="upcart-prefix-input">
                        <span className="upcart-prefix-symbol">{activeTier.thresholdType === "QUANTITY" ? "#" : getCurrencySymbol(currencyCode) || "$"}</span>
                        <input
                          key={`thresh-${activeTier.id}-${activeTier.thresholdType}`}
                          type="number"
                          min="1"
                          step={activeTier.thresholdType === "QUANTITY" ? "1" : "0.01"}
                          defaultValue={activeTier.thresholdType === "QUANTITY" ? activeTier.thresholdValue : (activeTier.thresholdValue / 100).toFixed(2)}
                          onChange={(e) => {
                            const num = Number.parseFloat(e.target.value || "0");
                            if (Number.isNaN(num)) return;
                            updateTier(activeTierIdx, {
                              thresholdValue:
                                activeTier.thresholdType === "QUANTITY"
                                  ? Math.max(1, Math.round(num || 1))
                                  : Math.max(100, Math.round((num || 1) * 100)),
                            });
                          }}
                        />
                      </div>
                    </label>
                  </div>

                  <div className="icart-grid-2">
                    <label className="icart-field">
                      Milestone label
                      <input
                        type="text"
                        className="icart-input"
                        value={activeTier.title}
                        onChange={(e) => updateTier(activeTierIdx, { title: e.target.value })}
                      />
                    </label>
                    <label className="icart-field">
                      Description below icon
                      <input
                        type="text"
                        className="icart-input"
                        value={
                          activeTier.rewardDescription &&
                          activeTier.rewardDescription.trim().toLowerCase() !== activeTier.title.trim().toLowerCase()
                            ? activeTier.rewardDescription
                            : ""
                        }
                        placeholder={
                          activeTier.thresholdType === "QUANTITY"
                            ? `${activeTier.thresholdValue} item${activeTier.thresholdValue === 1 ? "" : "s"}`
                            : formatMoneyCents(activeTier.thresholdValue, currencyCode)
                        }
                        onChange={(e) => updateTier(activeTierIdx, { rewardDescription: e.target.value })}
                      />
                    </label>
                  </div>

                  <label className="icart-field">
                    Pre unlock progress message
                    <input
                      type="text"
                      className="icart-input"
                      value={activeTier.titleBeforeAchieving ?? ""}
                      placeholder={`Add {AMOUNT} more to unlock ${activeTier.title || "this reward"}`}
                      onChange={(e) => updateTier(activeTierIdx, { titleBeforeAchieving: e.target.value })}
                    />
                    <span className="upcart-helper-text">
                      Use <code>{"{AMOUNT}"}</code> to dynamically show the remaining spend.
                    </span>
                  </label>

                  {activeTier.rewardType === "PERCENTAGE" || activeTier.rewardType === "FIXED_AMOUNT" ? (
                    <label className="icart-field">
                      {activeTier.rewardType === "PERCENTAGE" ? "Discount (%)" : `Discount (${currencyCode})`}
                      <input
                        key={`disc-${activeTier.id}-${activeTier.rewardType}`}
                        type="number"
                        min="1"
                        step={activeTier.rewardType === "PERCENTAGE" ? "1" : "0.01"}
                        className="icart-input"
                        defaultValue={activeTier.rewardType === "PERCENTAGE" ? activeTier.discountValue : (activeTier.discountValue / 100).toFixed(2)}
                        onChange={(e) => {
                          const num = Number.parseFloat(e.target.value || "0");
                          if (Number.isNaN(num)) return;
                          updateTier(activeTierIdx, {
                            discountValue:
                              activeTier.rewardType === "PERCENTAGE"
                                ? Math.max(1, Math.min(95, Math.round(num || 0)))
                                : Math.max(1, Math.round((num || 0) * 100)),
                          });
                        }}
                      />
                    </label>
                  ) : null}

                  {activeTier.rewardType === "FREE_GIFT" ? (
                    <div className="icart-field">
                      <span>Gift Product</span>
                      <div className="icart-gift-selected-card">
                        <div className="icart-gift-selected-info">
                          {activeTier.giftImageUrl ? (
                            <img
                              src={activeTier.giftImageUrl}
                              alt={activeTier.giftTitle || "Selected gift"}
                              className="icart-picker-thumb"
                            />
                          ) : null}
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: "12.5px", fontWeight: 600, color: "#111827", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                              {activeTier.giftTitle || "No gift product chosen"}
                            </div>
                            {activeTier.giftVariantId && storeProducts.some((p) => p.variants.some((v) => v.id === activeTier.giftVariantId && v.availableForSale === false)) ? (
                              <div role="alert" style={{ fontSize: "11px", color: "#b91c1c" }}>
                                Sold out: customers will not receive this gift. Change the product.
                              </div>
                            ) : activeTier.giftVariantId ? (() => {
                              const giftVariant = storeProducts
                                .flatMap((p) => p.variants)
                                .find((v) => v.id === activeTier.giftVariantId);
                              const giftTooExpensive =
                                activeTier.thresholdType !== "QUANTITY" &&
                                activeTier.thresholdValue > 0 &&
                                giftVariant &&
                                giftVariant.priceCents > activeTier.thresholdValue;
                              return giftTooExpensive ? (
                                <div role="alert" style={{ fontSize: "11px", color: "#b45309", fontWeight: 500 }}>
                                  Warning: Gift price ({formatMoneyCents(giftVariant.priceCents, currencyCode)}) exceeds the unlock threshold ({formatMoneyCents(activeTier.thresholdValue, currencyCode)}). Confirm margin and active discount rule before publishing.
                                </div>
                              ) : (
                                <div style={{ fontSize: "11px", color: "#6b7280" }}>
                                  Complimentary reward item
                                </div>
                              );
                            })() : null}
                          </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                          {activeTier.giftVariantId ? (
                            <button
                              type="button"
                              className="icart-icon-btn"
                              onClick={() =>
                                updateTier(activeTierIdx, {
                                  giftProductId: null,
                                  giftVariantId: null,
                                  giftTitle: null,
                                  giftImageUrl: null,
                                })
                              }
                            >
                              Remove
                            </button>
                          ) : null}
                          <button type="button" className="icart-icon-btn" onClick={() => setGiftPickerTierIdx(activeTierIdx)}>
                            {activeTier.giftVariantId ? "Change product" : "+ Add product"}
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}

          {showAppearance ? (
            <div className="cartzen-editor-fields">
              <EditorChoices label="Type" name="progressStylePreview" value={pbCfg.appearance ?? "classic"} onChange={(appearance) => emitLiveProgress({ appearance })}
                choices={[
                  { value: "classic", label: "Classic", illustration: <span className="cartzen-editor-progress-sample"><i /><i /><i /></span> },
                  { value: "bubbles", label: "Bubbles", illustration: <span className="cartzen-editor-progress-sample is-bubbles"><i /><i /><i /></span> },
                  { value: "journey", label: "Journey", illustration: <span className="cartzen-editor-progress-sample is-journey"><i /><i /><i /></span> },
                ]} />
              <EditorRangeField label="Icon size" name="progressIconSizePreview" min={20} max={56} value={pbCfg.iconSizePx ?? 34}
                onChange={(iconSizePx) => emitLiveProgress({ iconSizePx })} />
              <div className="cartzen-editor-style-group"><h3>Colors</h3>
              <div className="icart-grid-2">
                <ColorSwatchField
                  label="Bar background color"
                  name="trackColor"
                  defaultValue={trackColor}
                  onChange={(hex) => {
                    setTrackColor(hex);
                    emitLiveProgress({ trackColor: hex });
                  }}
                />
                <ColorSwatchField
                  label="Bar foreground color"
                  name="barColor"
                  defaultValue={barColor}
                  onChange={(hex) => {
                    setBarColor(hex);
                    emitLiveProgress({ barColor: hex });
                  }}
                />
                <ColorSwatchField
                  label="Complete tier icon color"
                  name="completeIconColor"
                  defaultValue={completeIconColor}
                  onChange={(hex) => {
                    setCompleteIconColor(hex);
                    emitLiveProgress({ completeIconColor: hex });
                  }}
                />
                <ColorSwatchField
                  label="Incomplete tier icon color"
                  name="incompleteIconColor"
                  defaultValue={incompleteIconColor}
                  onChange={(hex) => {
                    setIncompleteIconColor(hex);
                    emitLiveProgress({ incompleteIconColor: hex });
                  }}
                />
              </div>
              </div>
              <div className="icart-grid-2 cartzen-editor-style-group">
                <label className="icart-check"><input type="checkbox" checked={pbCfg.showIcons !== false} onChange={(event) => emitLiveProgress({ showIcons: event.currentTarget.checked })} /> Show icons</label>
                <label className="icart-check"><input type="checkbox" checked={Boolean(pbCfg.showEmojis)} onChange={(event) => emitLiveProgress({ showEmojis: event.currentTarget.checked })} /> Show emojis</label>
              </div>
            </div>
          ) : null}
        </>
      );
    }

    if (wt === "PRODUCT_UPSELL") {
      if (activeModule === "recommendations") {
        return (
          <>
            <input type="hidden" name="productsJson" value={JSON.stringify(upsellProducts)} />
            <input type="hidden" name="sourceMode" value={upsellSourceMode} />
            {upsellSourceMode === "manual" && upsellShowInEmptyCart ? (
              <input type="hidden" name="showInEmptyCart" value="on" />
            ) : null}
            <input type="hidden" name="heading" value={upCfg.heading || "You May Also Like"} />
            <input type="hidden" name="layout" value={upCfg.layout ?? "carousel"} />
            <input type="hidden" name="hasUpsellAutoplay" value="1" />
            {upCfg.autoplaySlider !== false ? <input type="hidden" name="autoplaySlider" value="on" /> : null}
            <input type="hidden" name="autoplayIntervalSec" value={String(upCfg.autoplayIntervalSec ?? 3)} />
            <input type="hidden" name="ctaLabel" value={upCfg.ctaLabel ?? "+ Add"} />
            {upCfg.hideIfInCart !== false ? <input type="hidden" name="hideIfInCart" value="on" /> : null}
            <input type="hidden" name="minCartDollars" value={((upCfg.minCartCents ?? 0) / 100).toFixed(2)} />
            <input type="hidden" name="maxItemsToShow" value={String(upCfg.maxItemsToShow ?? 4)} />
            <input type="hidden" name="defaultOpen" value={upCfg.defaultOpen === false ? "false" : "true"} />

            <p className="cfg-card-desc" style={{ marginTop: 0 }}>
              <strong>Recommendations settings</strong> · Displays when cart is empty.
            </p>
            <label className="icart-field">
              Edit header text
              <input type="text" name="emptyHeaderText" defaultValue={upCfg.emptyHeaderText ?? "Add your favourite items to your cart."} className="icart-input" />
            </label>
            <label className="icart-check">
              <input type="checkbox" name="enableShopNowButton" defaultChecked={Boolean(upCfg.enableShopNowButton)} />
              <span>Enable &lsquo;Shop now&rsquo; button</span>
            </label>
            <div className="icart-grid-2">
              <label className="icart-field">
                Edit button text
                <input type="text" name="shopNowText" defaultValue={upCfg.shopNowText ?? "Shop Now"} className="icart-input" />
              </label>
              <label className="icart-field">
                Edit button URL
                <input type="text" name="shopNowUrl" defaultValue={upCfg.shopNowUrl ?? "/collections"} className="icart-input" />
              </label>
            </div>
            <label className="icart-field">
              Product recommendations header text
              <input type="text" name="recsHeading" defaultValue={upCfg.recsHeading ?? "You may also like"} className="icart-input" />
            </label>
            <label className="icart-field">
              Maximum number of recommendations to display
              <input type="number" min="1" max="12" name="recsMaxItems" defaultValue={upCfg.recsMaxItems ?? 3} className="icart-input" />
            </label>
          </>
        );
      }

      return (
        <>
          <input type="hidden" name="productsJson" value={JSON.stringify(upsellProducts)} />
          <input type="hidden" name="emptyHeaderText" value={upCfg.emptyHeaderText ?? "Add your favourite items to your cart."} />
          {upCfg.enableShopNowButton ? <input type="hidden" name="enableShopNowButton" value="on" /> : null}
          <input type="hidden" name="shopNowText" value={upCfg.shopNowText ?? "Shop Now"} />
          <input type="hidden" name="shopNowUrl" value={upCfg.shopNowUrl ?? "/collections"} />
          <input type="hidden" name="recsHeading" value={upCfg.recsHeading ?? "You may also like"} />
          <input type="hidden" name="recsMaxItems" value={String(upCfg.recsMaxItems ?? 3)} />
          <input type="hidden" name="hasUpsellAutoplay" value="1" />
          <input type="hidden" name="hasUpsellStyle" value="1" />
          {renderSettingsTabs()}
          <div className="cartzen-editor-fields" hidden={panelTab !== "style"} onInvalid={() => setPanelTab("style")}>
            <fieldset className="cartzen-editor-layout-options">
              <legend>Layout</legend>
              {([
                ["carousel", "Carousel"],
                ["grid", "Grid"],
                ["list", "List"],
              ] as const).map(([layout, label]) => (
                <label key={layout} className="cartzen-editor-layout-option" data-layout={layout}>
                  <input type="radio" name="layout" value={layout} checked={(upCfg.layout ?? "carousel") === layout} onChange={() => emitLive({ layout })} />
                  <span className="cartzen-editor-layout-thumbnail" aria-hidden="true"><i /><i /><i /></span>
                  {label}
                </label>
              ))}
            </fieldset>
            <div className="cartzen-editor-style-group">
              <h3>Title</h3>
              <div className="cartzen-editor-split-fields">
                <EditorChoices appearance="inline" label="Alignment" name="titleAlignment" value={upCfg.titleAlignment ?? "left"}
                  choices={[{ value: "left", label: "Left" }, { value: "center", label: "Center" }, { value: "right", label: "Right" }]}
                  onChange={(titleAlignment) => emitLive({ titleAlignment })} />
                <EditorRangeField label="Font size" name="titleSizePx" min={10} max={32} value={upCfg.titleSizePx ?? 16} onChange={(titleSizePx) => emitLive({ titleSizePx })} />
              </div>
              <ColorSwatchField label="Title" name="titleColor" defaultValue={upCfg.colors?.titleColor || design.headingColor}
                onChange={(titleColor) => emitLive({ colors: { ...upCfg.colors, titleColor } })} />
            </div>
            {([["Button", UPSELL_STYLE_COLORS.slice(1, 3)], ["Colors", UPSELL_STYLE_COLORS.slice(3)]] as const).map(([group, fields]) => (
              <div className="cartzen-editor-style-group" key={group}>
                <h3>{group}</h3>
                <div className="icart-grid-2">
                  {fields.map(([key, label]) => {
                    const defaults = {
                      titleColor: design.headingColor, buttonColor: design.buttonBgColor, buttonTextColor: design.buttonTextColor,
                      backgroundColor: design.cardColor, textColor: design.headingColor, secondaryColor: design.textColor,
                      arrowsColor: design.headingColor, badgeColor: "#ea580c", badgeTextColor: "#ffffff",
                    };
                    return <ColorSwatchField key={key} label={label} name={key} defaultValue={upCfg.colors?.[key] || defaults[key]}
                      onChange={(color) => emitLive({ colors: { ...upCfg.colors, [key]: color } })} />;
                  })}
                </div>
              </div>
            ))}
          <div className="icart-grid-2" style={{ alignItems: "center" }}>
            <label className="icart-check">
              <input type="checkbox" name="autoplaySlider" defaultChecked={upCfg.autoplaySlider !== false} onChange={(e) => emitLive({ autoplaySlider: e.target.checked })} />
              <span>Autoplay slider</span>
            </label>
            <label className="icart-field">
              Slide interval (sec)
              <input type="number" min="2" max="15" name="autoplayIntervalSec" defaultValue={upCfg.autoplayIntervalSec ?? 3} className="icart-input" onChange={(e) => emitLive({ autoplayIntervalSec: Number(e.target.value) || 3 })} />
            </label>
          </div>
          </div>
          <div className="cartzen-editor-fields" hidden={panelTab !== "settings"} onInvalid={() => setPanelTab("settings")}>
          <label className="icart-field">
            Section Heading
            <input type="text" name="heading" defaultValue={upCfg.heading || "You May Also Like"} className="icart-input" onChange={(e) => emitLive({ heading: e.target.value })} />
          </label>
          <label className="icart-check">
            <input type="checkbox" name="showSavingsBadge" defaultChecked={upCfg.showSavingsBadge !== false} onChange={(event) => emitLive({ showSavingsBadge: event.currentTarget.checked })} />
            <span>Show savings badge</span>
          </label>
          <label className="icart-field">
            Product Source
            <select
              name="sourceMode"
              value={upsellSourceMode}
              className="icart-select"
              onChange={(e) => {
                const nextMode = e.target.value === "manual" ? "manual" : "related";
                setUpsellSourceMode(nextMode);
                const nextEmpty = nextMode === "manual" ? upsellShowInEmptyCart : false;
                if (nextMode !== "manual") setUpsellShowInEmptyCart(false);
                emitLive({
                  sourceMode: nextMode,
                  showInEmptyCart: nextEmpty,
                  products: upsellProducts,
                });
              }}
            >
              <option value="related">Related Products (auto from cart items)</option>
              <option value="manual">Select Product List</option>
            </select>
          </label>
          {upsellSourceMode === "manual" ? (
            <div className="icart-field-stack" style={{ padding: "12px", borderRadius: "10px", border: "1px solid #e5e7eb", background: "#f9fafb" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                <span style={{ fontSize: "12.5px", fontWeight: 600, color: "#111827" }}>
                  Selected Products ({upsellProducts.length})
                </span>
                <button
                  type="button"
                  className="icart-icon-btn"
                  onClick={() => setUpsellPickerOpen(true)}
                >
                  {upsellProducts.length > 0 ? "Edit products" : "+ Select products"}
                </button>
              </div>
              {upsellProducts.length === 0 ? (
                <p role="alert" className="cfg-card-desc" style={{ margin: 0, color: "#b45309", fontWeight: 500 }}>
                  Warning: &quot;Select Product List&quot; is active with 0 products selected. Select at least one product or switch to &quot;Related Products&quot; before publishing.
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {upsellProducts.map((prod) => (
                    <div
                      key={prod.shopifyProductId}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "8px",
                        padding: "6px 8px",
                        borderRadius: "8px",
                        background: "#ffffff",
                        border: "1px solid #e5e7eb",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                        {prod.imageUrl ? (
                          <img
                            src={prod.imageUrl}
                            alt={prod.title}
                            style={{ width: "30px", height: "30px", borderRadius: "6px", objectFit: "cover", flexShrink: 0 }}
                          />
                        ) : null}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: "12.5px", fontWeight: 600, color: "#111827", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {prod.title}
                          </div>
                          <div style={{ fontSize: "11px", color: "#6b7280" }}>
                            {formatMoneyCents(prod.priceCents, currencyCode)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="icart-icon-btn"
                        aria-label={`Remove ${prod.title}`}
                        onClick={() => {
                          const nextList = upsellProducts.filter(
                            (p) => p.shopifyProductId !== prod.shopifyProductId,
                          );
                          setUpsellProducts(nextList);
                          emitLive({ products: nextList });
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <label className="icart-check">
                <input
                  type="checkbox"
                  name="showInEmptyCart"
                  checked={upsellShowInEmptyCart}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setUpsellShowInEmptyCart(checked);
                    emitLive({ showInEmptyCart: checked });
                  }}
                />
                <span>Show selected products in empty cart</span>
              </label>
            </div>
          ) : null}
          <label className="icart-field">
            Button text
            <input type="text" name="ctaLabel" defaultValue={upCfg.ctaLabel ?? "+ Add"} className="icart-input" onChange={(e) => emitLive({ ctaLabel: e.target.value })} />
          </label>
          <div className="icart-grid-2">
            <label className="icart-field">
              Min Cart Value ({currencyCode})
              <input type="number" min="0" step="0.01" name="minCartDollars" defaultValue={((upCfg.minCartCents ?? 0) / 100).toFixed(2)} className="icart-input" onChange={(e) => emitLive({ minCartCents: Math.max(0, Math.round((Number.parseFloat(e.target.value || "0") || 0) * 100)) })} />
            </label>
            <label className="icart-field">
              Max Items
              <input type="number" min="1" max="12" name="maxItemsToShow" defaultValue={upCfg.maxItemsToShow ?? 4} className="icart-input" onChange={(e) => emitLive({ maxItemsToShow: Math.max(1, Math.min(12, Number(e.target.value) || 4)) })} />
            </label>
          </div>
          <label className="icart-field">
            Default Accordion State
            <select
              name="defaultOpen"
              defaultValue={upCfg.defaultOpen === false ? "false" : "true"}
              className="icart-select"
              onChange={(e) => emitLive({ defaultOpen: e.target.value !== "false" })}
            >
              <option value="true">Open by default</option>
              <option value="false">Closed by default</option>
            </select>
          </label>
          <label className="icart-check">
            <input type="checkbox" name="hideIfInCart" defaultChecked={upCfg.hideIfInCart !== false} onChange={(e) => emitLive({ hideIfInCart: e.target.checked })} />
            <span>Hide item if already in cart</span>
          </label>
          <p className="cfg-card-desc" style={{ margin: "2px 0 0", padding: "10px 12px", borderRadius: "9px", border: "1px solid #e5e7eb", background: "#f9fafb" }}>
            {upsellSourceMode === "manual" ? (
              <>Displays your selected product list from the dashboard. Toggle <strong>Show selected products in empty cart</strong> above if you also want these products visible when the cart is empty.</>
            ) : (
              <>Related products are automatically fetched from Shopify for the items currently in the customer&apos;s cart (matching your theme&apos;s product page recommendations). Related products are not shown when the cart is empty.</>
            )}
          </p>
          </div>
        </>
      );
    }

    if (wt === "CHECKOUT_ADDONS") {
      const ca = cfg as unknown as CheckoutAddonsWidgetConfig;
      if (activeModule === "subscriptions") {
        return (
          <>
            {renderCheckHiddenInputs(ca, ["enableSubscriptionUpgrade", "subscriptionLabel", "subscriptionDiscountPct", "overridePlanOptionsText", "preventDowngrades"])}

            <label className="icart-field">
              Button text
              <input type="text" name="subscriptionLabel" defaultValue={ca.subscriptionLabel ?? "Upgrade to {{selling_plan_group_name}}"} className="icart-input" onChange={(e) => emitLive({ subscriptionLabel: e.target.value })} />
              <span style={{ fontSize: "11px", color: "#6b7280" }}>
                Use {"{{selling_plan_group_name}}"} to show the selling plan name. Preview uses &ldquo;Subscribe &amp; Save {ca.subscriptionDiscountPct ?? 20}%&rdquo;.
              </span>
            </label>
            <label className="icart-field">
              Subscription Savings (%)
              <input type="number" min="1" max="50" name="subscriptionDiscountPct" defaultValue={ca.subscriptionDiscountPct ?? 20} className="icart-input" onChange={(e) => emitLive({ subscriptionDiscountPct: Number(e.target.value) || 20 })} />
            </label>
            <label className="icart-check">
              <input type="checkbox" name="overridePlanOptionsText" defaultChecked={Boolean(ca.overridePlanOptionsText)} onChange={(e) => emitLive({ overridePlanOptionsText: e.target.checked })} />
              <span>Override subscription plan options text</span>
            </label>
            <label className="icart-check">
              <input type="checkbox" name="preventDowngrades" defaultChecked={Boolean(ca.preventDowngrades)} onChange={(e) => emitLive({ preventDowngrades: e.target.checked })} />
              <span>Prevent downgrades (lock subscription to prevent switching back to one-time)</span>
            </label>
          </>
        );
      }
      if (activeModule === "notes") {
        return (
          <>
            {renderCheckHiddenInputs(ca, ["enableOrderNote", "noteTitle", "orderNotePlaceholder", "notePlacement"])}
            <label className="icart-check">
              <input type="checkbox" name="enableOrderNote" defaultChecked={Boolean(ca.enableOrderNote)} onChange={(event) => emitLive({ enableOrderNote: event.currentTarget.checked })} />
              <span>Show order notes</span>
            </label>
            <label className="icart-field">
              Title
              <input type="text" name="noteTitle" defaultValue={ca.noteTitle ?? ""} className="icart-input" onChange={(event) => emitLive({ noteTitle: event.currentTarget.value })} />
            </label>
            <label className="icart-field">
              Notes placeholder
              <input type="text" name="orderNotePlaceholder" defaultValue={ca.orderNotePlaceholder ?? "Add delivery instructions or gift message..."} className="icart-input" onChange={(event) => emitLive({ orderNotePlaceholder: event.currentTarget.value })} />
            </label>
            <label className="icart-field">
              Notes placement
              <select name="notePlacement" defaultValue={ca.notePlacement ?? "top_footer"} className="icart-select" onChange={(event) => emitLive({ notePlacement: event.currentTarget.value })}>
                <option value="top_footer">Top of footer</option>
                <option value="below_items">Below cart items</option>
                <option value="bottom_footer">Bottom of footer</option>
              </select>
            </label>
          </>
        );
      }
      return (
        <>
          {renderCheckHiddenInputs(ca, ["enableProductAddon", "productAddonTitle", "productAddonPriceCents", "productAddonVariantId", "includeAddonsInCount", "includeAddonTracking", "enableTermsCheckbox", "termsLabel"])}
          <label className="icart-check">
            <input type="checkbox" name="enableProductAddon" defaultChecked={Boolean(ca.enableProductAddon)} onChange={(e) => emitLive({ enableProductAddon: e.target.checked })} />
            <span>Product add-on toggle</span>
          </label>
          <div className="icart-grid-2">
            <label className="icart-field">
              Product Add-on Title
              <input type="text" name="productAddonTitle" defaultValue={ca.productAddonTitle ?? "Priority Handling"} className="icart-input" onChange={(e) => emitLive({ productAddonTitle: e.target.value })} />
            </label>
            <label className="icart-field">
              Price ({currencyCode})
              <input type="number" step="0.01" min="0" name="productAddonPriceDollars" defaultValue={((ca.productAddonPriceCents ?? 499) / 100).toFixed(2)} className="icart-input" onChange={(e) => emitLive({ productAddonPriceCents: Math.max(0, Math.round((Number.parseFloat(e.target.value || "0") || 0) * 100)) })} />
            </label>
          </div>
          <label className="icart-field">
            Product Add-on Subtitle
            <input type="text" name="productAddonSubtitle" defaultValue={ca.productAddonSubtitle ?? "Expedited dispatch & insured care"} className="icart-input" onChange={(e) => emitLive({ productAddonSubtitle: e.target.value })} />
          </label>
          <label className="icart-field">
            Checkout Add-on Product Variant
            <select
              name="productAddonVariantId"
              defaultValue={ca.productAddonVariantId ?? ""}
              className="icart-select"
              onChange={(e) => emitLive({ productAddonVariantId: e.target.value || null })}
            >
              <option value="">Auto-create &amp; sync in Shopify on Save</option>
              {ca.productAddonVariantId &&
              !storeProducts.some((p) => p.variants.some((v) => v.id === ca.productAddonVariantId)) ? (
                <option value={ca.productAddonVariantId}>
                  Synced Shopify Variant ({ca.productAddonTitle ?? "Priority Handling"})
                </option>
              ) : null}
              {storeProducts.flatMap((p) =>
                p.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {p.title}
                    {v.title && v.title !== "Default Title" ? ` — ${v.title}` : ""} (
                    {formatMoneyCents(v.priceCents, currencyCode)})
                  </option>
                )),
              )}
            </select>
            <span className="icart-muted" style={{ fontSize: "11px" }}>
              Required for Shopify Checkout to charge this add-on. Auto-created when saved if left unset.
            </span>
          </label>

          <div style={{ borderTop: "1px solid #e5e7eb", paddingTop: "8px", display: "flex", flexDirection: "column", gap: "6px" }}>
            <strong style={{ fontSize: "12px" }}>Advanced settings</strong>
            <label className="icart-check">
              <input type="checkbox" name="includeAddonsInCount" defaultChecked={Boolean(ca.includeAddonsInCount)} onChange={(e) => emitLive({ includeAddonsInCount: e.target.checked })} />
              <span>Include addons in cart item count</span>
            </label>
            <label className="icart-check">
              <input type="checkbox" name="includeAddonTracking" defaultChecked={ca.includeAddonTracking !== false} onChange={(e) => emitLive({ includeAddonTracking: e.target.checked })} />
              <span>Include addon tracking on orders</span>
            </label>
            <label className="icart-check">
              <input type="checkbox" name="enableTermsCheckbox" defaultChecked={Boolean(ca.enableTermsCheckbox)} onChange={(e) => emitLive({ enableTermsCheckbox: e.target.checked })} />
              <span>Require Terms &amp; Conditions checkbox</span>
            </label>
            <input type="text" name="termsLabel" defaultValue={ca.termsLabel ?? "I agree to the terms & conditions"} className="icart-input" onChange={(e) => emitLive({ termsLabel: e.target.value })} />
          </div>
        </>
      );
    }

    if (wt === "DISCOUNT_BOX") {
      const dbx = cfg as unknown as DiscountBoxWidgetConfig;
      return (
        <>
          <label className="icart-field">
            Discount section heading
            <input type="text" name="headingText" defaultValue={dbx.headingText ?? "Add a discount code"} className="icart-input" onChange={(e) => emitLive({ headingText: e.target.value })} />
          </label>
          <label className="icart-field">
            Discount input placeholder
            <input type="text" name="placeholder" defaultValue={dbx.placeholder ?? "Discount code"} className="icart-input" onChange={(e) => emitLive({ placeholder: e.target.value })} />
          </label>
          <label className="icart-field">
            Discount apply button text
            <input type="text" name="applyButtonText" defaultValue={dbx.applyButtonText ?? "Apply"} className="icart-input" onChange={(e) => emitLive({ applyButtonText: e.target.value })} />
          </label>
          <label className="icart-field">
            Default Accordion State
            <select
              name="defaultOpen"
              defaultValue={dbx.defaultOpen ? "true" : "false"}
              className="icart-select"
              onChange={(e) => emitLive({ defaultOpen: e.target.value === "true" })}
            >
              <option value="false">Closed by default</option>
              <option value="true">Open by default</option>
            </select>
          </label>
        </>
      );
    }

    if (wt === "TRUST_BADGES") {
      const tb = cfg as unknown as TrustBadgesWidgetConfig;
      if (activeModule === "express_payments") {
        return (
          <>
            <input type="hidden" name="hasTrustBarField" value="1" />
            <input type="hidden" name="hasPaymentGatewaysField" value="1" />
            <input type="hidden" name="hasPaymentMarqueeField" value="1" />
            <input type="hidden" name="hasOnlyAcceptedPaymentsField" value="1" />
            {widget.enabled && tb.showTrustBar !== false ? <input type="hidden" name="showTrustBar" value="on" /> : null}
            <input type="hidden" name="badgesText" value={tb.badgesText ?? "Verified & Secure Checkout"} />
            <input type="hidden" name="presetStyle" value={tb.presetStyle ?? "benefits_bar"} />
            <input type="hidden" name="badgeImageUrl" value={tb.badgeImageUrl ?? ""} />
            <input type="hidden" name="position" value={tb.position ?? "top"} />
            <input type="hidden" name="customHtml" value={tb.customHtml ?? ""} />

            <label className="icart-field">
              Section heading
              <input type="text" name="expressCheckoutHeading" defaultValue={tb.expressCheckoutHeading ?? "EXPRESS CHECKOUT"} className="icart-input" onChange={(e) => emitLive({ expressCheckoutHeading: e.target.value })} />
            </label>
            <label className="icart-check">
              <input type="checkbox" name="onlyAcceptedPayments" defaultChecked={tb.onlyAcceptedPayments !== false} onChange={(e) => emitLive({ onlyAcceptedPayments: e.target.checked })} />
              <span>Only show payment methods accepted by Shopify</span>
            </label>
            {acceptedPayments.length > 0 ? (
              <p className="upcart-helper-text" style={{ margin: 0 }}>
                Store accepted methods: {acceptedPayments.join(", ")}
              </p>
            ) : null}
            <label className="icart-check">
              <input type="checkbox" name="autoplayPaymentSlider" defaultChecked={tb.autoplayPaymentSlider !== false} onChange={(e) => emitLive({ autoplayPaymentSlider: e.target.checked })} />
              <span>Autoplay marquee slider when many icons</span>
            </label>
            <div className="icart-grid-2">
              <label className="icart-field">
                Marquee Behavior
                <select
                  name="paymentMarqueeMode"
                  defaultValue={tb.paymentMarqueeMode ?? "auto"}
                  className="icart-select"
                  onChange={(e) => emitLive({ paymentMarqueeMode: e.target.value })}
                >
                  <option value="auto">Auto marquee (&gt; 4 icons)</option>
                  <option value="marquee">Always marquee slider</option>
                  <option value="grid">Static grid (wrap rows)</option>
                </select>
              </label>
              <label className="icart-field">
                Marquee Speed (sec)
                <input
                  type="number"
                  min={6}
                  max={40}
                  name="paymentMarqueeSpeedSec"
                  defaultValue={tb.paymentMarqueeSpeedSec ?? 14}
                  className="icart-input"
                  onChange={(e) => emitLive({ paymentMarqueeSpeedSec: Math.max(6, Math.min(40, Number(e.target.value) || 14)) })}
                />
              </label>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <strong style={{ fontSize: "12px" }}>Payment gateways</strong>
              <div className="cartzen-gateway-grid">
                {EXPRESS_GATEWAYS.map((gw) => (
                  <label key={gw} className="icart-check cartzen-gateway-item">
                    <span className="cartzen-gateway-label">
                      <input type="checkbox" name="paymentGateways" value={gw} checked={gateways.includes(gw)} onChange={() => toggleGateway(gw)} />
                      <span>{gw}</span>
                    </span>
                    <PaymentIconBadge name={gw} />
                  </label>
                ))}
              </div>
            </div>
          </>
        );
      }
      return (
        <>
          <input type="hidden" name="hasTrustBarField" value="1" />
          <input type="hidden" name="hasPaymentGatewaysField" value="1" />
          <input type="hidden" name="hasPaymentMarqueeField" value="1" />
          <input type="hidden" name="hasOnlyAcceptedPaymentsField" value="1" />
          {tb.onlyAcceptedPayments !== false ? <input type="hidden" name="onlyAcceptedPayments" value="on" /> : null}
          <input type="hidden" name="expressCheckoutHeading" value={tb.expressCheckoutHeading ?? "EXPRESS CHECKOUT"} />
          {tb.autoplayPaymentSlider !== false ? <input type="hidden" name="autoplayPaymentSlider" value="on" /> : null}
          <input type="hidden" name="paymentMarqueeMode" value={tb.paymentMarqueeMode ?? "auto"} />
          <input type="hidden" name="paymentMarqueeSpeedSec" value={String(tb.paymentMarqueeSpeedSec ?? 14)} />
          {gateways.map((gw) => (
            <input key={gw} type="hidden" name="paymentGateways" value={gw} />
          ))}
          {widget.enabled && tb.showPaymentIcons !== false ? <input type="hidden" name="showPaymentIcons" value="on" /> : null}
          <input type="hidden" name="badgesJson" value={JSON.stringify(tb.badges ?? DEFAULT_TRUST_BADGES)} />
          {renderSettingsTabs()}
          <div className="cartzen-editor-fields" hidden={panelTab !== "settings"}>
            <label className="icart-check">
              <input type="checkbox" name="belowCheckout" checked={tb.belowCheckout === true} onChange={(event) => emitLive({ belowCheckout: event.currentTarget.checked })} />
              <span>Show under checkout button</span>
            </label>
            <TrustBadgeEditor badges={tb.badges} onChange={(badges) => emitLive({ badges })} />
            <details className="cartzen-editor-subsection">
              <summary>Additional settings</summary>
              <div className="cartzen-editor-fields">
                <label className="icart-field">Payment methods position
                  <select name="position" defaultValue={tb.position ?? "top"} className="icart-select" onChange={(e) => emitLive({ position: e.target.value })}>
                    <option value="top">Top of checkout footer</option><option value="bottom">Bottom of checkout footer</option>
                  </select>
                </label>
                <label className="icart-field">Guarantee copy
                  <input type="text" name="badgesText" defaultValue={tb.badgesText ?? "Verified & Secure Checkout"} className="icart-input" onChange={(e) => emitLive({ badgesText: e.target.value })} />
                </label>
              </div>
            </details>
          </div>
          <div className="cartzen-editor-fields" hidden={panelTab !== "style"} onInvalid={() => setPanelTab("style")}>
            <EditorChoices label="Type" name="presetStyle" value={tb.presetStyle ?? "benefits_bar"} onChange={(presetStyle) => emitLive({ presetStyle })}
              choices={[
                { value: "benefits_bar", label: "Classic", illustration: <EditorIcon name="truck" size={25} /> },
                { value: "payment_pills", label: "Compact", illustration: <EditorIcon name="trust_badges" size={25} /> },
                ...(tb.presetStyle === "custom" ? [{ value: "custom" as const, label: "Custom" }] : []),
              ]} />
            <div className="icart-grid-2 cartzen-editor-style-group">
              <ColorSwatchField label="Background" name="badgeBackgroundColor" defaultValue={tb.badgeBackgroundColor || design.cardColor} onChange={(badgeBackgroundColor) => emitLive({ badgeBackgroundColor })} />
              <ColorSwatchField label="Text" name="badgeTextColor" defaultValue={tb.badgeTextColor || design.headingColor} onChange={(badgeTextColor) => emitLive({ badgeTextColor })} />
              <EditorRangeField label="Icon size" name="badgeIconSizePx" min={12} max={48} value={tb.badgeIconSizePx ?? 25} onChange={(badgeIconSizePx) => emitLive({ badgeIconSizePx })} />
              <EditorRangeField label="Text size" name="badgeTextSizePx" min={10} max={24} value={tb.badgeTextSizePx ?? 13} onChange={(badgeTextSizePx) => emitLive({ badgeTextSizePx })} />
            </div>
            <label className="icart-field">Custom badge image URL
              <input type="url" name="badgeImageUrl" defaultValue={tb.badgeImageUrl ?? ""} placeholder="https://…" className="icart-input" onChange={(e) => emitLive({ badgeImageUrl: e.target.value })} />
            </label>
          </div>
        </>
      );
    }

    if (wt === "CART_ITEMS") {
      const ci = cfg as unknown as CartItemsWidgetConfig;
      const ICON_CHOICES: Array<{ id: EmptyCartIconType; label: string }> = [
        { id: "bag", label: "Bag" },
        { id: "cart", label: "Cart" },
        { id: "gift", label: "Gift" },
        { id: "sparkles", label: "Sparkles" },
        { id: "heart", label: "Heart" },
        { id: "package", label: "Package" },
        { id: "tag", label: "Tag" },
        { id: "custom", label: "Custom" },
      ];
      if (activeModule === "empty_cart") {
        return (
          <>
            <input type="hidden" name="hasEmptyCartFields" value="1" />
            <input type="hidden" name="hasEmptyCartProducts" value="1" />
            <input type="hidden" name="emptyCartProductsJson" value={JSON.stringify(emptyCartProducts)} />
            <input type="hidden" name="emptyCartIcon" value={empIcon} />
            {renderSettingsTabs()}
            <div className="cartzen-editor-fields" hidden={panelTab !== "settings"} onInvalid={() => setPanelTab("settings")}>
              <label className="icart-field">
                Empty cart headline
                <input
                  type="text"
                  name="emptyCartText"
                  defaultValue={ci.emptyCartText ?? "Your cart is empty"}
                  className="icart-input"
                  onChange={(e) => emitLive({ emptyCartText: e.target.value })}
                />
              </label>
              <label className="icart-field">
                Subtitle
                <input
                  type="text"
                  name="emptyCartSubtext"
                  defaultValue={ci.emptyCartSubtext ?? "Add your favourite items to your cart."}
                  className="icart-input"
                  onChange={(e) => emitLive({ emptyCartSubtext: e.target.value })}
                />
              </label>

              <div className="cartzen-editor-style-group">
                <h3>Action button</h3>
                <label className="icart-check">
                  <input
                    type="checkbox"
                    name="showEmptyCta"
                    defaultChecked={ci.showEmptyCta !== false}
                    onChange={(e) => emitLive({ showEmptyCta: e.target.checked })}
                  />
                  <span>Show primary Shop Now button</span>
                </label>
                <div className="icart-grid-2">
                  <label className="icart-field">
                    Button text
                    <input
                      type="text"
                      name="emptyCartCta"
                      defaultValue={!ci.emptyCartCta || /^continue shopping$/i.test(ci.emptyCartCta.trim()) ? "Shop Now" : ci.emptyCartCta}
                      className="icart-input"
                      onChange={(e) => emitLive({ emptyCartCta: e.target.value })}
                    />
                  </label>
                  <label className="icart-field">
                    Button action
                    <select
                      name="emptyCartCtaAction"
                      defaultValue={ci.emptyCartCtaAction ?? "link"}
                      className="icart-select"
                      onChange={(e) => emitLive({ emptyCartCtaAction: e.target.value })}
                    >
                      <option value="link">Go to URL</option>
                      <option value="close">Close Cart Drawer</option>
                    </select>
                  </label>
                </div>
                <label className="icart-field">
                  Button URL
                  <input
                    type="text"
                    name="emptyCartCtaUrl"
                    defaultValue={ci.emptyCartCtaUrl ?? "/collections"}
                    className="icart-input"
                    onChange={(e) => emitLive({ emptyCartCtaUrl: e.target.value })}
                  />
                </label>
              </div>

              <div className="cartzen-editor-style-group">
                <h3>Top strip &amp; cart perks</h3>
                <label className="icart-check">
                  <input
                    type="checkbox"
                    name="showEmptyCartBanner"
                    defaultChecked={ci.showEmptyCartBanner !== false}
                    onChange={(e) => emitLive({ showEmptyCartBanner: e.target.checked })}
                  />
                  <span>Show top announcement strip on empty cart</span>
                </label>
                <label className="icart-field">
                  Empty cart top strip text
                  <input
                    type="text"
                    name="emptyCartBannerText"
                    defaultValue={ci.emptyCartBannerText ?? "FREE SHIPPING & GIFTS UNLOCK AS YOU SHOP!"}
                    className="icart-input"
                    onChange={(e) => emitLive({ emptyCartBannerText: e.target.value })}
                  />
                </label>
                <label className="icart-check">
                  <input
                    type="checkbox"
                    name="showEmptyPerks"
                    defaultChecked={ci.showEmptyPerks !== false}
                    onChange={(e) => emitLive({ showEmptyPerks: e.target.checked })}
                  />
                  <span>Show Cart Perks cards at bottom</span>
                </label>
                <label className="icart-field">
                  Cart Perks heading
                  <input
                    type="text"
                    name="emptyPerksHeading"
                    defaultValue={ci.emptyPerksHeading ?? "CART PERKS"}
                    className="icart-input"
                    onChange={(e) => emitLive({ emptyPerksHeading: e.target.value })}
                  />
                </label>
              </div>

              <div className="cartzen-editor-style-group">
                <h3>Empty cart product slider</h3>
                <p style={{ margin: 0, fontSize: "12px", lineHeight: "17px", color: "#616161" }}>
                  Select products to display in an autoplay slider when the cart is empty. Leave empty to hide.
                </p>
                <label className="icart-field">
                  Slider heading
                  <input
                    type="text"
                    name="emptyCartProductsHeading"
                    defaultValue={ci.emptyCartProductsHeading ?? "You May Also Like"}
                    className="icart-input"
                    onChange={(e) => emitLive({ emptyCartProductsHeading: e.target.value })}
                  />
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="cartzen-editor-pill"
                    onClick={() => setEmptyPickerOpen(true)}
                  >
                    {emptyCartProducts.length > 0
                      ? `Select products (${emptyCartProducts.length})`
                      : "+ Select products"}
                  </button>
                  {emptyCartProducts.length > 0 ? (
                    <button
                      type="button"
                      className="cartzen-editor-pill"
                      onClick={() => {
                        setEmptyCartProducts([]);
                        emitLive({ emptyCartProducts: [] });
                      }}
                    >
                      Clear all
                    </button>
                  ) : null}
                </div>
                {emptyCartProducts.length > 0 ? (
                  <div className="cartzen-empty-prods-list">
                    {emptyCartProducts.map((prod) => (
                      <div key={prod.shopifyProductId} className="cartzen-empty-prod-chip">
                        <div className="cartzen-empty-prod-info">
                          {prod.imageUrl ? (
                            <img src={prod.imageUrl} alt={prod.title} className="cartzen-empty-prod-img" />
                          ) : (
                            <span className="cartzen-empty-prod-img" />
                          )}
                          <span className="cartzen-empty-prod-title">{prod.title}</span>
                        </div>
                        <button
                          type="button"
                          className="cartzen-empty-prod-remove"
                          aria-label={`Remove ${prod.title}`}
                          onClick={() => {
                            const next = emptyCartProducts.filter(
                              (item) => item.shopifyProductId !== prod.shopifyProductId,
                            );
                            setEmptyCartProducts(next);
                            emitLive({ emptyCartProducts: next });
                          }}
                        >
                          &times;
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
                <div className="icart-grid-2">
                  <label className="icart-check">
                    <input
                      type="checkbox"
                      name="emptyCartAutoplay"
                      checked={emptyAutoplay}
                      onChange={(e) => {
                        setEmptyAutoplay(e.target.checked);
                        emitLive({ emptyCartAutoplay: e.target.checked });
                      }}
                    />
                    <span>Autoplay slider</span>
                  </label>
                  <label className="icart-field">
                    Slide speed (sec)
                    <input
                      type="number"
                      min={2}
                      max={15}
                      name="emptyCartAutoplayIntervalSec"
                      defaultValue={ci.emptyCartAutoplayIntervalSec ?? 3}
                      className="icart-input"
                      onChange={(e) =>
                        emitLive({
                          emptyCartAutoplayIntervalSec: Math.max(
                            2,
                            Math.min(15, Number(e.target.value) || 3),
                          ),
                        })
                      }
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="cartzen-editor-fields" hidden={panelTab !== "style"} onInvalid={() => setPanelTab("style")}>
              <div className="cartzen-editor-fields">
                <strong style={{ fontSize: "13px" }}>Icon &amp; illustration</strong>
                <div className="cartzen-empty-icon-grid">
                  {ICON_CHOICES.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`cartzen-empty-icon-btn${empIcon === opt.id ? " is-selected" : ""}`}
                      onClick={() => {
                        setEmpIcon(opt.id);
                        emitLive({ emptyCartIcon: opt.id });
                      }}
                    >
                      <span className="cartzen-empty-icon-preview" aria-hidden="true">
                        <EmptyCartGlyph icon={opt.id} customUrl={ci.emptyCartCustomIconUrl} size={18} />
                      </span>
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
                {empIcon === "custom" ? (
                  <label className="icart-field">
                    Custom Icon Image / SVG URL
                    <input
                      type="url"
                      name="emptyCartCustomIconUrl"
                      defaultValue={ci.emptyCartCustomIconUrl ?? ""}
                      placeholder="https://cdn.shopify.com/.../icon.svg"
                      className="icart-input"
                      onChange={(e) => emitLive({ emptyCartCustomIconUrl: e.target.value })}
                    />
                  </label>
                ) : (
                  <input type="hidden" name="emptyCartCustomIconUrl" value={ci.emptyCartCustomIconUrl ?? ""} />
                )}
                <label className="icart-check">
                  <input
                    type="checkbox"
                    name="showEmptyOrbitalDecor"
                    defaultChecked={ci.showEmptyOrbitalDecor !== false}
                    onChange={(e) => emitLive({ showEmptyOrbitalDecor: e.target.checked })}
                  />
                  <span>Show orbital rings &amp; sparkles</span>
                </label>
                <label className="icart-check">
                  <input
                    type="checkbox"
                    checked={empCustomColorOn}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setEmpCustomColorOn(next);
                      if (!next) {
                        emitLive({
                          emptyCartIconColor: "",
                          emptyCartIconBgColor: "",
                          emptyCartBadgeBgColor: "",
                        });
                      }
                    }}
                  />
                  <span>Customize empty cart icon colors</span>
                </label>
                {empCustomColorOn ? (
                  <div className="icart-grid-2">
                    <ColorSwatchField label="Icon color" name="emptyCartIconColor" defaultValue={ci.emptyCartIconColor || DEFAULT_CART_DESIGN.accentColor} onChange={(emptyCartIconColor) => emitLive({ emptyCartIconColor })} />
                    <ColorSwatchField label="Orbital box tint" name="emptyCartIconBgColor" defaultValue={ci.emptyCartIconBgColor || "#DDE5DB"} onChange={(emptyCartIconBgColor) => emitLive({ emptyCartIconBgColor })} />
                    <ColorSwatchField label="Center circle bg" name="emptyCartBadgeBgColor" defaultValue={ci.emptyCartBadgeBgColor || "#FFFFFF"} onChange={(emptyCartBadgeBgColor) => emitLive({ emptyCartBadgeBgColor })} />
                  </div>
                ) : (
                  <>
                    <input type="hidden" name="emptyCartIconColor" value="" />
                    <input type="hidden" name="emptyCartIconBgColor" value="" />
                    <input type="hidden" name="emptyCartBadgeBgColor" value="#ffffff" />
                  </>
                )}
              </div>

              <div className="cartzen-editor-style-group">
                <h3>Button style</h3>
                <EditorRangeField
                  label="Button border radius"
                  name="emptyCartCtaRadiusPx"
                  min={0}
                  max={99}
                  value={empCtaRadius}
                  onChange={(val) => {
                    setEmpCtaRadius(val);
                    emitLive({ emptyCartCtaRadiusPx: val });
                  }}
                />
                <div className="icart-grid-2">
                  <ColorSwatchField label="Button bg" name="emptyCartCtaBgColor" defaultValue={ci.emptyCartCtaBgColor || DEFAULT_CART_DESIGN.buttonBgColor} onChange={(emptyCartCtaBgColor) => emitLive({ emptyCartCtaBgColor })} />
                  <ColorSwatchField label="Button text" name="emptyCartCtaTextColor" defaultValue={ci.emptyCartCtaTextColor || DEFAULT_CART_DESIGN.buttonTextColor} onChange={(emptyCartCtaTextColor) => emitLive({ emptyCartCtaTextColor })} />
                  <ColorSwatchField label="Button border" name="emptyCartCtaBorderColor" defaultValue={ci.emptyCartCtaBorderColor || ci.emptyCartCtaBgColor || DEFAULT_CART_DESIGN.buttonBgColor} onChange={(emptyCartCtaBorderColor) => emitLive({ emptyCartCtaBorderColor })} />
                </div>
              </div>
            </div>
          </>
        );
      }
      return (
        <>
          <input type="hidden" name="hasItemAppearance" value="1" />
          {ci.showSubtotalSavings !== false ? <input type="hidden" name="showSubtotalSavings" value="on" /> : null}
          {renderSettingsTabs()}
          <div className="cartzen-editor-fields" hidden={panelTab !== "settings"}>
            <label className="icart-check">
              <input type="checkbox" name="allowVariantChange" defaultChecked={ci.allowVariantChange !== false} onChange={(e) => emitLive({ allowVariantChange: e.target.checked })} />
              <span>Show variant selector</span>
            </label>
            <label className="icart-check">
              <input type="checkbox" name="showQuantitySelector" defaultChecked={ci.showQuantitySelector !== false} onChange={(e) => emitLive({ showQuantitySelector: e.target.checked })} />
              <span>Show quantity selector</span>
            </label>
            <label className="icart-check">
              <input type="checkbox" name="showUnitPrice" defaultChecked={Boolean(ci.showUnitPrice)} onChange={(e) => emitLive({ showUnitPrice: e.target.checked })} />
              <span>Show single item price instead of total price</span>
            </label>
            <label className="icart-check">
              <input type="checkbox" name="showCompareAtPrice" defaultChecked={ci.showCompareAtPrice !== false} onChange={(e) => emitLive({ showCompareAtPrice: e.target.checked })} />
              <span>Show compare-at prices</span>
            </label>
            <details className="cartzen-editor-subsection">
              <summary>Labels &amp; translations</summary>
              <div className="cartzen-editor-fields">
                <label className="icart-field">Section heading
                  <input type="text" name="itemsHeadingText" defaultValue={ci.itemsHeadingText ?? "IN YOUR CART"} className="icart-input" onChange={(e) => emitLive({ itemsHeadingText: e.target.value })} />
                </label>
                <div className="icart-grid-2">
                  <label className="icart-field">Free label
                    <input type="text" name="freeLabel" defaultValue={ci.freeLabel ?? "Free"} className="icart-input" onChange={(e) => emitLive({ freeLabel: e.target.value })} />
                  </label>
                  <label className="icart-field">Gift label
                    <input type="text" name="complimentaryLabel" defaultValue={ci.complimentaryLabel ?? "Complimentary"} className="icart-input" onChange={(e) => emitLive({ complimentaryLabel: e.target.value })} />
                  </label>
                </div>
              </div>
            </details>
          </div>
          <div className="cartzen-editor-fields" hidden={panelTab !== "style"} onInvalid={() => setPanelTab("style")}>
            <div className="icart-grid-2">
              <EditorRangeField label="Image size" name="imageSizePx" min={40} max={120} value={ci.imageSizePx ?? 80} onChange={(imageSizePx) => emitLive({ imageSizePx })} />
              <EditorRangeField label="Vertical spacing" name="itemSpacingPx" min={0} max={60} value={ci.itemSpacingPx ?? 8} onChange={(itemSpacingPx) => emitLive({ itemSpacingPx })} />
              <ColorSwatchField label="Text" name="itemTextColor" defaultValue={ci.itemTextColor || design.headingColor} onChange={(itemTextColor) => emitLive({ itemTextColor })} />
              <ColorSwatchField label="Secondary text" name="itemSecondaryColor" defaultValue={ci.itemSecondaryColor || design.textColor} onChange={(itemSecondaryColor) => emitLive({ itemSecondaryColor })} />
            </div>
          </div>
        </>
      );
    }

    const cb = cfg as unknown as CheckoutButtonWidgetConfig;
    if (activeModule === "secondary") {
      return (
        <>
          <input type="hidden" name="hasShowContinueShoppingField" value="1" />
          <label className="icart-check">
            <input type="checkbox" name="showContinueShopping" defaultChecked={cb.showContinueShopping !== false} onChange={(e) => emitLive({ showContinueShopping: e.target.checked })} />
            <span>Show secondary button</span>
          </label>
          <label className="icart-field">Text
            <input type="text" name="continueShoppingText" defaultValue={cb.continueShoppingText || "Continue shopping"} className="icart-input" onChange={(e) => emitLive({ continueShoppingText: e.target.value })} />
          </label>
        </>
      );
    }
    return (
      <>
        <label className="icart-field">
          Text
          <input type="text" name="checkoutText" defaultValue={cb.checkoutText ?? "Checkout"} className="icart-input" onChange={(e) => emitLive({ checkoutText: e.target.value })} />
        </label>
        <details className="cartzen-editor-subsection">
          <summary>Footer labels</summary>
          <div className="cartzen-editor-fields">
            <div className="icart-grid-2">
              <label className="icart-field">Subtotal label
                <input type="text" name="subtotalLabel" defaultValue={cb.subtotalLabel ?? "Subtotal"} className="icart-input" onChange={(e) => emitLive({ subtotalLabel: e.target.value })} />
              </label>
              <label className="icart-field">Shipping label
                <input type="text" name="shippingLabel" defaultValue={cb.shippingLabel ?? "Shipping"} className="icart-input" onChange={(e) => emitLive({ shippingLabel: e.target.value })} />
              </label>
            </div>
            <label className="icart-field">Free shipping label
              <input type="text" name="freeLabel" defaultValue={cb.freeLabel ?? "Free"} className="icart-input" onChange={(e) => emitLive({ freeLabel: e.target.value })} />
            </label>
            <label className="icart-field">Shipping &amp; tax note
              <input type="text" name="shippingTaxesNote" defaultValue={cb.shippingTaxesNote ?? "Shipping and taxes calculated at checkout."} className="icart-input" onChange={(e) => emitLive({ shippingTaxesNote: e.target.value })} />
            </label>
          </div>
        </details>
      </>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <form data-editor-section={activeModule} className="icart-field-stack">
        {renderModuleFields()}
      </form>

      {giftPickerTierIdx !== null ? (
        <TierGiftPickerModal
          products={storeProducts}
          currencyCode={currencyCode}
          initialSelection={{
            giftProductId: tiers[giftPickerTierIdx]?.giftProductId ?? null,
            giftVariantId: tiers[giftPickerTierIdx]?.giftVariantId ?? null,
            giftTitle: tiers[giftPickerTierIdx]?.giftTitle ?? null,
            giftImageUrl: tiers[giftPickerTierIdx]?.giftImageUrl ?? null,
          }}
          onClose={() => setGiftPickerTierIdx(null)}
          onSave={(selection) => {
            updateTier(giftPickerTierIdx, selection);
            setGiftPickerTierIdx(null);
          }}
        />
      ) : null}

      {upsellPickerOpen ? (
        <UpsellProductPickerModal
          products={storeProducts}
          currencyCode={currencyCode}
          initialSelection={upsellProducts}
          onClose={() => setUpsellPickerOpen(false)}
          onSave={(selected) => {
            setUpsellProducts(selected);
            emitLive({ products: selected });
            setUpsellPickerOpen(false);
          }}
        />
      ) : null}

      {emptyPickerOpen ? (
        <UpsellProductPickerModal
          products={storeProducts}
          currencyCode={currencyCode}
          initialSelection={emptyCartProducts}
          onClose={() => setEmptyPickerOpen(false)}
          onSave={(selected) => {
            setEmptyCartProducts(selected);
            emitLive({ emptyCartProducts: selected });
            setEmptyPickerOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
