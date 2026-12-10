import { useState } from "react";
import { Form } from "react-router";

import {
  formatMoneyCents,
  getCurrencySymbol,
  type CartItemsWidgetConfig,
  type CartUpsellProductSpec,
  type CheckoutAddonsWidgetConfig,
  type CheckoutButtonWidgetConfig,
  type CountdownTimerWidgetConfig,
  type DiscountBoxWidgetConfig,
  type HeaderWidgetConfig,
  type ProductUpsellWidgetConfig,
  type ProgressBarWidgetConfig,
  type ProgressTierSpec,
  type TrustBadgesWidgetConfig,
} from "../../modules/icart/shared";
import type { PreviewWidget } from "./CartLivePreview";
import { ColorSwatchField } from "./ColorSwatchField";
import { EditorIcon } from "./EditorIcons";
import { PaymentIconBadge } from "./PaymentIconBadge";

export type EditorModuleKey =
  | "design"
  | "header"
  | "announcements"
  | "tiered_rewards"
  | "discounts"
  | "recommendations"
  | "subscriptions"
  | "upsells"
  | "notes"
  | "addons"
  | "discount_codes"
  | "express_payments"
  | "trust_badges"
  | "checkout"
  | "settings";

interface WidgetInspectorPanelProps {
  widget: PreviewWidget;
  activeModule: EditorModuleKey;
  storeProducts: CartUpsellProductSpec[];
  currencyCode?: string;
  isBusy: boolean;
  onLiveConfigChange?: (widgetId: string, configJson: Record<string, unknown>) => void;
}

const EXPRESS_GATEWAYS = [
  "Meta Pay",
  "Amazon Pay",
  "Apple Pay",
  "PayPal",
  "Shop Pay",
  "Google Pay",
] as const;

export function WidgetInspectorPanel({
  widget,
  activeModule,
  storeProducts,
  currencyCode,
  isBusy,
  onLiveConfigChange,
}: WidgetInspectorPanelProps) {
  const cfg = widget.configJson;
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
  const [rewardsTab, setRewardsTab] = useState<"milestones" | "general" | "appearance">("milestones");
  const [activeTierIdx, setActiveTierIdx] = useState(0);
  const [giftPickerTierIdx, setGiftPickerTierIdx] = useState<number | null>(null);

  const caCfg = cfg as unknown as CheckoutAddonsWidgetConfig;

  const upCfg = cfg as unknown as ProductUpsellWidgetConfig;
  const [upsellProducts, setUpsellProducts] = useState<CartUpsellProductSpec[]>(upCfg.products ?? []);
  const [showUpsellModal, setShowUpsellModal] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");

  const tbCfg = cfg as unknown as TrustBadgesWidgetConfig;
  const [gateways, setGateways] = useState<string[]>(
    tbCfg.paymentGateways?.length ? tbCfg.paymentGateways : ["Apple Pay", "Shop Pay", "Google Pay"],
  );

  const filteredCatalog = storeProducts.filter((p) =>
    p.title.toLowerCase().includes(pickerSearch.trim().toLowerCase()),
  );

  const toggleUpsellProduct = (prod: CartUpsellProductSpec) => {
    setUpsellProducts((prev) =>
      prev.some((x) => x.shopifyProductId === prod.shopifyProductId)
        ? prev.filter((x) => x.shopifyProductId !== prod.shopifyProductId)
        : [...prev, prod],
    );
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
        rewardDescription:
          calcMode === "QUANTITY"
            ? `Unlock at ${nextIdx + 2} items`
            : `Unlock at ${formatMoneyCents((nextIdx + 2) * 5000, currencyCode)}`,
        titleBeforeAchieving: "Add {AMOUNT} more to unlock Free Shipping",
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
    setGateways((prev) =>
      prev.includes(name) ? prev.filter((g) => g !== name) : [...prev, name],
    );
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

  const renderModuleFields = () => {
    const wt = widget.widgetType;

    if (wt === "HEADER") {
      const h = cfg as unknown as HeaderWidgetConfig;
      return (
        <>
          <div className="cfg-card" style={{ padding: "12px" }}>
            <strong style={{ fontSize: "12.5px" }}>General</strong>
            <div className="icart-grid-2">
              <label className="icart-field">
                Height
                <select name="height" defaultValue={h.height ?? "tall"} className="icart-select">
                  <option value="slim">Slim</option>
                  <option value="tall">Tall</option>
                </select>
              </label>
              <label className="icart-field">
                Bottom border
                <select name="bottomBorder" defaultValue={h.bottomBorder ?? "thin"} className="icart-select">
                  <option value="none">None</option>
                  <option value="thin">Thin</option>
                </select>
              </label>
            </div>
            <ColorSwatchField label="Background color" name="headerBgColor" defaultValue={h.headerBgColor ?? "#ffffff"} />
          </div>

          <div className="cfg-card" style={{ padding: "12px" }}>
            <strong style={{ fontSize: "12.5px" }}>Title</strong>
            <label className="icart-field">
              Title Mode
              <select name="titleMode" defaultValue={h.titleMode ?? "inherit"} className="icart-select">
                <option value="inherit">Inherit from theme titles</option>
                <option value="logo">Brand logo</option>
                <option value="custom">Define text styles</option>
              </select>
            </label>
            <label className="icart-field">
              Text (use {"{{cart_quantity}}"} for # of items)
              <input type="text" name="heading" defaultValue={h.heading ?? "Cart • {{cart_quantity}}"} className="icart-input" />
            </label>
            <label className="icart-field">
              Brand Logo Image URL (used in Brand logo mode)
              <input type="url" name="brandLogoUrl" defaultValue={h.brandLogoUrl ?? ""} placeholder="https://..." className="icart-input" />
            </label>
            <div className="icart-grid-2">
              <label className="icart-field">
                Alignment
                <select name="alignment" defaultValue={h.alignment ?? "side"} className="icart-select">
                  <option value="side">Side</option>
                  <option value="center">Center</option>
                </select>
              </label>
              <label className="icart-field">
                Heading element
                <select name="headingElement" defaultValue={h.headingElement ?? "h3"} className="icart-select">
                  <option value="h2">Heading 2 (H2)</option>
                  <option value="h3">Heading 3 (H3)</option>
                  <option value="h4">Heading 4 (H4)</option>
                </select>
              </label>
            </div>
            <label className="icart-check">
              <input type="checkbox" name="showItemCount" defaultChecked={h.showItemCount !== false} />
              <span>Append cart count automatically if {"{{cart_quantity}}"} not in Text</span>
            </label>
            <label className="icart-field">
              Top Sub-Announcement (optional)
              <input type="text" name="announcementText" defaultValue={h.announcementText ?? ""} className="icart-input" />
            </label>
          </div>

          <div className="cfg-card" style={{ padding: "12px" }}>
            <strong style={{ fontSize: "12.5px" }}>Close button</strong>
            <label className="icart-field">
              Location
              <select name="closeButtonLocation" defaultValue={h.closeButtonLocation ?? "right"} className="icart-select">
                <option value="left">Left</option>
                <option value="right">Right</option>
              </select>
            </label>
            <div className="icart-grid-2">
              <ColorSwatchField label="Background color" name="closeBgColor" defaultValue={h.closeBgColor ?? "#f3f4f6"} />
              <ColorSwatchField label="Icon color" name="closeIconColor" defaultValue={h.closeIconColor ?? "#111827"} />
            </div>
          </div>
        </>
      );
    }

    if (wt === "COUNTDOWN_TIMER") {
      const ct = cfg as unknown as CountdownTimerWidgetConfig;
      return (
        <>
          <div className="icart-grid-2">
            <label className="icart-field">
              Height
              <select name="height" defaultValue={ct.height ?? "normal"} className="icart-select">
                <option value="slim">Slim</option>
                <option value="normal">Normal</option>
                <option value="thick">Thick</option>
              </select>
            </label>
            <label className="icart-field">
              Position
              <select name="position" defaultValue={ct.position ?? "before_products"} className="icart-select">
                <option value="before_products">Before products</option>
                <option value="after_products">After products</option>
              </select>
            </label>
          </div>
          <label className="icart-field">
            Timer duration (minutes)
            <input type="number" min="0" max="120" name="minutes" defaultValue={ct.minutes ?? 10} className="icart-input" />
          </label>
          <label className="icart-field">
            Announcement text (use {"{TIMER}"} for live countdown)
            <textarea
              name="messageTemplate"
              rows={2}
              defaultValue={ct.messageTemplate ?? "Your products are reserved for {TIMER} minutes!"}
              className="icart-textarea"
            />
          </label>
          <label className="icart-field">
            Font size (10px – 24px)
            <input type="number" min="10" max="24" name="fontSizePx" defaultValue={ct.fontSizePx ?? 12} className="icart-input" />
          </label>
          <div className="icart-grid-2">
            <ColorSwatchField label="Background color" name="bgColor" defaultValue={ct.bgColor ?? "#CDF0F0"} />
            <ColorSwatchField label="Border color" name="borderColor" defaultValue={ct.borderColor ?? "#C5F6FD"} />
          </div>
        </>
      );
    }

    if (wt === "PROGRESS_BAR") {
      const activeTier = tiers[activeTierIdx] ?? null;
      const calcLabel =
        calcMode === "QUANTITY"
          ? "Cart item quantity"
          : calcMode === "SUBTOTAL_BEFORE_DISCOUNT"
            ? "Subtotal before discounts"
            : `Cart total (${currencyCode})`;
      const showMilestones = rewardsTab === "milestones";
      const showGeneral = rewardsTab === "milestones" || rewardsTab === "general";
      const showAppearance = rewardsTab === "milestones" || rewardsTab === "appearance";
      const tierIconName = (rt: ProgressTierSpec["rewardType"]) =>
        rt === "FREE_SHIPPING" ? "truck" : rt === "FREE_GIFT" ? "gift" : rt === "PERCENTAGE" ? "percent" : "tag";

      return (
        <>
          <input type="hidden" name="tiersJson" value={JSON.stringify(tiers)} />
          <input type="hidden" name="calculationMode" value={calcMode ?? "CART_TOTAL"} />
          <input type="hidden" name="completionText" value={completionText} />
          <input type="hidden" name="trackColor" value={trackColor} />
          <input type="hidden" name="barColor" value={barColor} />
          <input type="hidden" name="completeIconColor" value={completeIconColor} />
          <input type="hidden" name="incompleteIconColor" value={incompleteIconColor} />
          {showOnEmptyCart ? <input type="hidden" name="showOnEmptyCart" value="on" /> : null}
          {autoAddFreeGift ? <input type="hidden" name="autoAddFreeGift" value="on" /> : null}

          <div className="upcart-subtabs" role="tablist" aria-label="Tiered rewards sections">
            <button
              type="button"
              role="tab"
              aria-selected={rewardsTab === "milestones"}
              className={`upcart-subtab-btn ${rewardsTab === "milestones" ? "is-active" : ""}`}
              onClick={() => setRewardsTab("milestones")}
            >
              Tier Milestones
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rewardsTab === "general"}
              className={`upcart-subtab-btn ${rewardsTab === "general" ? "is-active" : ""}`}
              onClick={() => setRewardsTab("general")}
            >
              General &amp; Rules
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rewardsTab === "appearance"}
              className={`upcart-subtab-btn ${rewardsTab === "appearance" ? "is-active" : ""}`}
              onClick={() => setRewardsTab("appearance")}
            >
              Appearance
            </button>
          </div>

          {showMilestones ? (
            <>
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
                        onChange={(e) => updateTier(activeTierIdx, { rewardType: e.target.value as ProgressTierSpec["rewardType"] })}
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
                        value={activeTier.rewardDescription ?? activeTier.title}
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
                      placeholder="Add {AMOUNT} more to unlock Free Shipping"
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
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "9px 12px" }}>
                        <span style={{ fontSize: "12.5px", fontWeight: 500, color: "#1f2937" }}>
                          {activeTier.giftTitle || "No gift product chosen"}
                        </span>
                        <button type="button" className="icart-icon-btn" onClick={() => setGiftPickerTierIdx(activeTierIdx)}>
                          + Add product
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}

          {showGeneral ? (
            <>
              <div className="upcart-card">
                <div className="upcart-card-head">
                  <h3 className="upcart-card-title">Full rewards ladder</h3>
                  <span style={{ fontSize: "12px", color: "#6b7280", fontWeight: 500 }}>
                    Evaluated on {calcLabel}
                  </span>
                </div>
                <div className="upcart-ladder-grid">
                  {tiers.map((t, i) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`upcart-ladder-card ${activeTierIdx === i ? "is-active" : ""}`}
                      onClick={() => {
                        setActiveTierIdx(i);
                        setRewardsTab("milestones");
                      }}
                    >
                      <span className="upcart-ladder-left">
                        <span
                          className="upcart-ladder-ico"
                          style={{ color: t.rewardType === "FREE_GIFT" ? "#db2777" : "#005bd3" }}
                        >
                          <EditorIcon name={tierIconName(t.rewardType)} size={15} />
                        </span>
                        <span style={{ minWidth: 0 }}>
                          <strong style={{ display: "block", fontSize: "13px", color: "#111827", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {t.title}
                          </strong>
                          <span style={{ fontSize: "11.5px", color: "#6b7280" }}>
                            Tier {i + 1} milestone
                          </span>
                        </span>
                      </span>
                      <strong style={{ fontSize: "13px", color: "#111827", flexShrink: 0 }}>
                        {t.thresholdType === "QUANTITY"
                          ? `${t.thresholdValue} items`
                          : formatMoneyCents(t.thresholdValue, currencyCode)}
                      </strong>
                    </button>
                  ))}
                </div>
              </div>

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
                    Text after completing all rewards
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
              </div>
            </>
          ) : null}

          {showAppearance ? (
            <div className="upcart-card">
              <div>
                <h3 className="upcart-card-title">Progress bar &amp; icon colors</h3>
                <p className="upcart-card-desc">Match the rewards bar to your storefront theme palette.</p>
              </div>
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
          ) : null}
        </>
      );
    }

    if (wt === "PRODUCT_UPSELL") {
      if (activeModule === "recommendations") {
        return (
          <>
            <input type="hidden" name="productsJson" value={JSON.stringify(upsellProducts)} />
            <input type="hidden" name="heading" value={upCfg.heading ?? "You may also like"} />
            <input type="hidden" name="layout" value={upCfg.layout ?? "carousel"} />
            <input type="hidden" name="hasUpsellAutoplay" value="1" />
            {upCfg.autoplaySlider !== false ? <input type="hidden" name="autoplaySlider" value="on" /> : null}
            <input type="hidden" name="autoplayIntervalSec" value={String(upCfg.autoplayIntervalSec ?? 3)} />
            <input type="hidden" name="ctaLabel" value={upCfg.ctaLabel ?? "+ Add"} />
            {upCfg.hideIfInCart !== false ? <input type="hidden" name="hideIfInCart" value="on" /> : null}
            <input type="hidden" name="minCartDollars" value={((upCfg.minCartCents ?? 0) / 100).toFixed(2)} />
            <input type="hidden" name="maxItemsToShow" value={String(upCfg.maxItemsToShow ?? 4)} />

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
            <button type="button" className="icart-icon-btn" style={{ width: "100%", padding: "9px", fontWeight: 600 }} onClick={() => setShowUpsellModal(true)}>
              Configure manual recommendations ({upsellProducts.length} selected)
            </button>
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
          <label className="icart-field">
            Upsells Section Heading
            <input type="text" name="heading" defaultValue={upCfg.heading ?? "You may also like:"} className="icart-input" />
          </label>
          <div className="icart-grid-2">
            <label className="icart-field">
              Layout Style
              <select name="layout" defaultValue={upCfg.layout ?? "carousel"} className="icart-select">
                <option value="carousel">Autoplay Slider / Carousel</option>
                <option value="list">Stacked List</option>
                <option value="grid">2-Column Grid</option>
              </select>
            </label>
            <label className="icart-field">
              CTA Button Text
              <input type="text" name="ctaLabel" defaultValue={upCfg.ctaLabel ?? "+ Add"} className="icart-input" />
            </label>
          </div>
          <div className="icart-grid-2" style={{ alignItems: "center" }}>
            <label className="icart-check">
              <input type="checkbox" name="autoplaySlider" defaultChecked={upCfg.autoplaySlider !== false} />
              <span>Autoplay slider</span>
            </label>
            <label className="icart-field">
              Slide interval (sec)
              <input type="number" min="2" max="15" name="autoplayIntervalSec" defaultValue={upCfg.autoplayIntervalSec ?? 3} className="icart-input" />
            </label>
          </div>
          <div className="icart-grid-2">
            <label className="icart-field">
              Min Cart Value ({currencyCode})
              <input type="number" min="0" step="0.01" name="minCartDollars" defaultValue={((upCfg.minCartCents ?? 0) / 100).toFixed(2)} className="icart-input" />
            </label>
            <label className="icart-field">
              Max Items
              <input type="number" min="1" max="12" name="maxItemsToShow" defaultValue={upCfg.maxItemsToShow ?? 4} className="icart-input" />
            </label>
          </div>
          <label className="icart-check">
            <input type="checkbox" name="hideIfInCart" defaultChecked={upCfg.hideIfInCart !== false} />
            <span>Hide item if already in cart</span>
          </label>
          <div style={{ border: "1px solid #e5e7eb", borderRadius: "9px", padding: "10px", background: "#f9fafb", display: "flex", flexDirection: "column", gap: "8px" }}>
            <div className="cfg-card-header">
              <strong style={{ fontSize: "12.5px" }}>Selected Products ({upsellProducts.length})</strong>
              <button type="button" className="icart-icon-btn" onClick={() => setShowUpsellModal(true)}>+ Select Products</button>
            </div>
            {upsellProducts.map((p) => {
              const thumb = p.variants[0]?.imageUrl ?? p.imageUrl;
              const soldOut = p.variants.length > 0 && p.variants.every((v) => v.availableForSale === false);
              return (
                <div key={p.shopifyProductId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", background: "#fff", padding: "6px 8px", borderRadius: "6px", border: "1px solid #e5e7eb", fontSize: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                    {thumb ? (
                      <img src={thumb} alt={p.title} className="cfg-thumb-sm" />
                    ) : (
                      <span className="cfg-thumb-placeholder">IMG</span>
                    )}
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                      <strong>{p.title}</strong> ({formatMoneyCents(p.priceCents, currencyCode)})
                      {soldOut ? <span className="cfg-pill cfg-pill-muted" style={{ marginLeft: "6px", color: "#b91c1c", background: "#fee2e2" }}>Sold out</span> : null}
                    </span>
                  </div>
                  <button type="button" className="icart-icon-btn" onClick={() => toggleUpsellProduct(p)}>✕</button>
                </div>
              );
            })}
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
            <label className="icart-check">
              <input type="checkbox" name="enableSubscriptionUpgrade" defaultChecked={Boolean(ca.enableSubscriptionUpgrade)} />
              <span>Enable Subscription Upgrades in cart</span>
            </label>
            <label className="icart-field">
              Button text
              <input type="text" name="subscriptionLabel" defaultValue={ca.subscriptionLabel ?? "Upgrade to {{selling_plan_group_name}}"} className="icart-input" />
              <span style={{ fontSize: "11px", color: "#6b7280" }}>
                Use {"{{selling_plan_group_name}}"} to show the selling plan name. Preview uses &ldquo;Subscribe &amp; Save {ca.subscriptionDiscountPct ?? 20}%&rdquo;.
              </span>
            </label>
            <label className="icart-field">
              Subscription Savings (%)
              <input type="number" min="1" max="50" name="subscriptionDiscountPct" defaultValue={ca.subscriptionDiscountPct ?? 20} className="icart-input" />
            </label>
            <label className="icart-check">
              <input type="checkbox" name="overridePlanOptionsText" defaultChecked={Boolean(ca.overridePlanOptionsText)} />
              <span>Override subscription plan options text</span>
            </label>
            <label className="icart-check">
              <input type="checkbox" name="preventDowngrades" defaultChecked={Boolean(ca.preventDowngrades)} />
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
              <input type="checkbox" name="enableOrderNote" defaultChecked={ca.enableOrderNote !== false} />
              <span>Show Additional Notes box inside cart</span>
            </label>
            <label className="icart-field">
              Notes title / Notice text
              <input type="text" name="noteTitle" defaultValue={ca.noteTitle ?? ""} placeholder="Please note: ..." className="icart-input" />
            </label>
            <label className="icart-field">
              Notes placeholder
              <input type="text" name="orderNotePlaceholder" defaultValue={ca.orderNotePlaceholder ?? "Add delivery instructions or gift message..."} className="icart-input" />
            </label>
            <label className="icart-field">
              Notes placement
              <select name="notePlacement" defaultValue={ca.notePlacement ?? "top_footer"} className="icart-select">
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
            <input type="checkbox" name="enableProductAddon" defaultChecked={Boolean(ca.enableProductAddon)} />
            <span>Product add-on toggle</span>
          </label>
          <div className="icart-grid-2">
            <label className="icart-field">
              Product Add-on Title
              <input type="text" name="productAddonTitle" defaultValue={ca.productAddonTitle ?? "Priority Handling"} className="icart-input" />
            </label>
            <label className="icart-field">
              Price ({currencyCode})
              <input type="number" step="0.01" min="0" name="productAddonPriceDollars" defaultValue={((ca.productAddonPriceCents ?? 499) / 100).toFixed(2)} className="icart-input" />
            </label>
          </div>

          <div style={{ borderTop: "1px solid #e5e7eb", paddingTop: "8px", display: "flex", flexDirection: "column", gap: "6px" }}>
            <strong style={{ fontSize: "12px" }}>Advanced settings</strong>
            <label className="icart-check">
              <input type="checkbox" name="includeAddonsInCount" defaultChecked={Boolean(ca.includeAddonsInCount)} />
              <span>Include addons in cart item count</span>
            </label>
            <label className="icart-check">
              <input type="checkbox" name="includeAddonTracking" defaultChecked={ca.includeAddonTracking !== false} />
              <span>Include addon tracking on orders</span>
            </label>
            <label className="icart-check">
              <input type="checkbox" name="enableTermsCheckbox" defaultChecked={Boolean(ca.enableTermsCheckbox)} />
              <span>Require Terms &amp; Conditions checkbox</span>
            </label>
            <input type="text" name="termsLabel" defaultValue={ca.termsLabel ?? "I agree to the terms & conditions"} className="icart-input" />
          </div>
        </>
      );
    }

    if (wt === "DISCOUNT_BOX") {
      const dbx = cfg as unknown as DiscountBoxWidgetConfig;
      return (
        <>
          <label className="icart-field">
            Discount input placeholder
            <input type="text" name="placeholder" defaultValue={dbx.placeholder ?? "Discount code"} className="icart-input" />
          </label>
          <label className="icart-field">
            Discount apply button text
            <input type="text" name="applyButtonText" defaultValue={dbx.applyButtonText ?? "Apply"} className="icart-input" />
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
            {widget.enabled && tb.showTrustBar !== false ? <input type="hidden" name="showTrustBar" value="on" /> : null}
            <input type="hidden" name="badgesText" value={tb.badgesText ?? "30-Day Money Back Guarantee"} />
            <input type="hidden" name="presetStyle" value={tb.presetStyle ?? "benefits_bar"} />
            <input type="hidden" name="badgeImageUrl" value={tb.badgeImageUrl ?? ""} />
            <input type="hidden" name="position" value={tb.position ?? "top"} />
            <input type="hidden" name="customHtml" value={tb.customHtml ?? ""} />
            <label className="icart-check">
              <input type="checkbox" name="showPaymentIcons" defaultChecked={tb.showPaymentIcons !== false} />
              <span>Show express payment gateways in cart</span>
            </label>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <strong style={{ fontSize: "12px" }}>Payment gateways</strong>
              {EXPRESS_GATEWAYS.map((gw) => (
                <label key={gw} className="icart-check" style={{ padding: "8px 10px", border: "1px solid #e5e7eb", borderRadius: "8px", background: "#fff", justifyContent: "space-between" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                    <input type="checkbox" name="paymentGateways" value={gw} checked={gateways.includes(gw)} onChange={() => toggleGateway(gw)} />
                    <span>{gw}</span>
                  </span>
                  <PaymentIconBadge name={gw} />
                </label>
              ))}
            </div>
          </>
        );
      }
      return (
        <>
          <input type="hidden" name="hasTrustBarField" value="1" />
          {gateways.map((gw) => (
            <input key={gw} type="hidden" name="paymentGateways" value={gw} />
          ))}
          {widget.enabled && tb.showPaymentIcons !== false ? <input type="hidden" name="showPaymentIcons" value="on" /> : null}
          <label className="icart-check">
            <input type="checkbox" name="showTrustBar" defaultChecked={tb.showTrustBar !== false} />
            <span>Show trust badges bar in cart</span>
          </label>
          <label className="icart-field">
            Preset Style
            <select name="presetStyle" defaultValue={tb.presetStyle ?? "benefits_bar"} className="icart-select">
              <option value="benefits_bar">3-Column Guarantee &amp; Returns Bar</option>
              <option value="payment_pills">Compact Shield &amp; Payment Badges</option>
            </select>
          </label>
          <label className="icart-field">
            Custom Badge Image URL (optional)
            <input type="url" name="badgeImageUrl" defaultValue={tb.badgeImageUrl ?? ""} placeholder="https://..." className="icart-input" />
          </label>
          <label className="icart-field">
            Position
            <select name="position" defaultValue={tb.position ?? "top"} className="icart-select">
              <option value="top">Top of Checkout Footer</option>
              <option value="bottom">Bottom of Checkout Footer</option>
            </select>
          </label>
          <label className="icart-field">
            Guarantee Copy
            <input type="text" name="badgesText" defaultValue={tb.badgesText ?? "30-Day Money Back Guarantee"} className="icart-input" />
          </label>
        </>
      );
    }

    if (wt === "CART_ITEMS") {
      const ci = cfg as unknown as CartItemsWidgetConfig;
      return (
        <>
          <label className="icart-check">
            <input type="checkbox" name="showCompareAtPrice" defaultChecked={ci.showCompareAtPrice !== false} />
            <span>Show compare-at strikethrough prices</span>
          </label>
          <label className="icart-field">
            Empty Cart Message
            <input type="text" name="emptyCartText" defaultValue={ci.emptyCartText ?? "Your cart is currently empty."} className="icart-input" />
          </label>
          <label className="icart-field">
            Empty Cart CTA Button
            <input type="text" name="emptyCartCta" defaultValue={ci.emptyCartCta ?? "Continue shopping"} className="icart-input" />
          </label>
        </>
      );
    }

    const cb = cfg as unknown as CheckoutButtonWidgetConfig;
    return (
      <>
        <label className="icart-field">
          Checkout Button Label
          <input type="text" name="checkoutText" defaultValue={cb.checkoutText ?? "Checkout"} className="icart-input" />
        </label>
        <label className="icart-field">
          Continue Shopping Label (optional)
          <input type="text" name="continueShoppingText" defaultValue={cb.continueShoppingText ?? ""} className="icart-input" />
        </label>
      </>
    );
  };

  const MODULE_META: Record<string, { title: string; subtitle: string; subFeature?: string }> = {
    header: { title: "Header", subtitle: "Configure cart drawer title, announcement bar, and close control." },
    announcements: { title: "Announcements", subtitle: "Display a reservation timer or promotional callout bar." },
    tiered_rewards: { title: "Tiered Rewards", subtitle: "Set free shipping, discounts, and complimentary gift milestones for your cart drawer." },
    recommendations: { title: "Recommendations", subtitle: "Show fallback product suggestions when the cart is empty." },
    subscriptions: { title: "Subscriptions", subtitle: "Let shoppers switch cart items to subscribe & save plans.", subFeature: "enableSubscriptionUpgrade" },
    upsells: { title: "Upsells", subtitle: "Configure slider layout, autoplay interval, and upsell catalog." },
    addons: { title: "Add-ons", subtitle: "Enable terms acceptance and checkout upgrade options.", subFeature: "enableProductAddon" },
    discount_codes: { title: "Discount Codes", subtitle: "Customize the promo code input placeholder and button text." },
    express_payments: { title: "Express Payments", subtitle: "Control payment gateway display options.", subFeature: "showPaymentIcons" },
    trust_badges: { title: "Trust Badges", subtitle: "Customize trust messaging and guarantee icons.", subFeature: "showTrustBar" },
    checkout: { title: "Checkout CTA", subtitle: "Personalize checkout button copy and continue shopping button." },
  };
  const subFeature = MODULE_META[activeModule]?.subFeature ?? "";
  const effectiveEnabled = !widget.enabled
    ? false
    : activeModule === "express_payments"
      ? tbCfg.showPaymentIcons !== false
      : activeModule === "trust_badges"
        ? tbCfg.showTrustBar !== false
        : activeModule === "subscriptions"
          ? Boolean(caCfg.enableSubscriptionUpgrade)
          : activeModule === "addons"
            ? Boolean(caCfg.enableProductAddon || caCfg.enableTermsCheckbox)
            : true;
  const headerTitle = MODULE_META[activeModule]?.title ?? widget.title;
  const headerSubtitle = MODULE_META[activeModule]?.subtitle ?? "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div className="upcart-mod-header">
        <div>
          <div className="upcart-mod-title-row">
            <h2 className="upcart-mod-title">{headerTitle}</h2>
            <span className={`cfg-pill ${effectiveEnabled ? "cfg-pill-success" : "cfg-pill-muted"}`}>
              {effectiveEnabled ? "Active" : "Disabled"}
            </span>
          </div>
          {headerSubtitle ? <p className="upcart-mod-sub">{headerSubtitle}</p> : null}
        </div>

        <Form method="post">
          <input type="hidden" name="intent" value="toggle-widget" />
          <input type="hidden" name="widgetId" value={widget.id} />
          {subFeature ? <input type="hidden" name="subFeature" value={subFeature} /> : null}
          <input type="hidden" name="nextEnabled" value={effectiveEnabled ? "false" : "true"} />
          <div className="upcart-module-toggle-pill">
            <span className="upcart-module-toggle-label">Module enabled</span>
            <button
              type="submit"
              role="switch"
              aria-checked={effectiveEnabled}
              aria-label={`Toggle ${headerTitle}`}
              className={`upcart-switch ${effectiveEnabled ? "is-on" : ""}`}
              disabled={isBusy}
            >
              <span className="upcart-switch-thumb" />
            </button>
          </div>
        </Form>
      </div>

      <Form
        id="icart-active-form"
        key={`${activeModule}-${widget.id}-${effectiveEnabled}`}
        method="post"
        className="icart-field-stack"
      >
        <input type="hidden" name="intent" value="update-widget" />
        <input type="hidden" name="widgetId" value={widget.id} />
        <input type="hidden" name="widgetType" value={widget.widgetType} />
        <input type="hidden" name="title" value={widget.title} />
        {widget.enabled || subFeature ? <input type="hidden" name="enabled" value="on" /> : null}

        {widget.widgetType === "PROGRESS_BAR" ? (
          renderModuleFields()
        ) : (
          <div className="upcart-card">
            {renderModuleFields()}
          </div>
        )}
      </Form>

      {showUpsellModal ? (
        <div className="icart-modal-backdrop">
          <div className="icart-modal">
            <div className="icart-drawer-head" style={{ borderBottom: "1px solid #e5e7eb" }}>
              <div className="icart-drawer-head-row">
                <strong>Select Shopify Products</strong>
                <button type="button" className="icart-icon-btn" onClick={() => setShowUpsellModal(false)}>Done</button>
              </div>
              <input type="search" className="icart-input" placeholder="Search products..." value={pickerSearch} onChange={(e) => setPickerSearch(e.target.value)} />
            </div>
            <div className="icart-modal-body">
              {filteredCatalog.map((prod) => {
                const picked = upsellProducts.some((x) => x.shopifyProductId === prod.shopifyProductId);
                const soldOut = prod.variants.length > 0 && prod.variants.every((v) => v.availableForSale === false);
                const thumb = prod.variants[0]?.imageUrl ?? prod.imageUrl;
                return (
                  <div key={prod.shopifyProductId} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", padding: "8px", border: picked ? "1px solid #008060" : "1px solid #e5e7eb", borderRadius: "8px", background: picked ? "#ecfdf5" : soldOut ? "#f9fafb" : "#fff", opacity: soldOut && !picked ? 0.65 : 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                      {thumb ? <img src={thumb} alt={prod.title} className="cfg-thumb-sm" /> : <span className="cfg-thumb-placeholder">IMG</span>}
                      <span style={{ fontSize: "13px", fontWeight: 600 }}>
                        {prod.title} ({formatMoneyCents(prod.priceCents, currencyCode)})
                        {soldOut ? <span className="cfg-pill cfg-pill-muted" style={{ marginLeft: "6px", color: "#b91c1c", background: "#fee2e2" }}>Sold out</span> : null}
                      </span>
                    </div>
                    <button type="button" className="icart-icon-btn" disabled={soldOut && !picked} onClick={() => toggleUpsellProduct(prod)}>
                      {picked ? "Remove" : soldOut ? "Sold out" : "Select"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {giftPickerTierIdx !== null ? (
        <div className="icart-modal-backdrop">
          <div className="icart-modal">
            <div className="icart-drawer-head" style={{ borderBottom: "1px solid #e5e7eb" }}>
              <div className="icart-drawer-head-row">
                <strong>Choose Free Gift Product</strong>
                <button type="button" className="icart-icon-btn" onClick={() => setGiftPickerTierIdx(null)}>Close</button>
              </div>
              <input type="search" className="icart-input" placeholder="Search gift product..." value={pickerSearch} onChange={(e) => setPickerSearch(e.target.value)} />
            </div>
            <div className="icart-modal-body">
              {filteredCatalog.map((prod) => {
                const pickedTier = tiers[giftPickerTierIdx];
                return (
                  <div key={prod.shopifyProductId} style={{ border: "1px solid #e5e7eb", borderRadius: "9px", padding: "10px", display: "flex", flexDirection: "column", gap: "6px" }}>
                    <strong style={{ fontSize: "13px" }}>{prod.title}</strong>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                      {prod.variants.length > 0 ? (
                        prod.variants.map((v) => {
                          const isSelected = pickedTier?.giftVariantId === v.id;
                          return (
                            <button
                              key={v.id}
                              type="button"
                              className="icart-icon-btn"
                              style={isSelected ? { borderColor: "#008060", background: "#ecfdf5", color: "#065f46", fontWeight: 600 } : undefined}
                              disabled={v.availableForSale === false}
                              onClick={() => {
                                updateTier(giftPickerTierIdx, {
                                  giftProductId: prod.shopifyProductId,
                                  giftVariantId: v.id,
                                  giftTitle: v.title && v.title !== "Default Title" ? `${prod.title} (${v.title})` : prod.title,
                                  giftImageUrl: v.imageUrl ?? prod.imageUrl,
                                });
                                setGiftPickerTierIdx(null);
                              }}
                            >
                              {isSelected ? "✓ " : ""}Gift: {v.title} ({formatMoneyCents(v.priceCents, currencyCode)}){v.availableForSale === false ? " · Sold out" : ""}
                            </button>
                          );
                        })
                      ) : (
                        <button
                          type="button"
                          className="icart-icon-btn"
                          onClick={() => {
                            updateTier(giftPickerTierIdx, {
                              giftProductId: prod.shopifyProductId,
                              giftVariantId: prod.shopifyProductId,
                              giftTitle: prod.title,
                              giftImageUrl: prod.imageUrl,
                            });
                            setGiftPickerTierIdx(null);
                          }}
                        >
                          Gift: {prod.title} ({formatMoneyCents(prod.priceCents, currencyCode)})
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
