import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { evaluateProgressBar, filterEligibleUpsells, type SimCartLine } from "../../modules/icart/engine";
import { EditorIcon, EmptyCartGlyph } from "./EditorIcons";
import { BADGE_ICONS } from "./TrustBadgeEditor";
import { PaymentIconBadge } from "./PaymentIconBadge";
import {
  cartFontStack,
  evaluateTriggeredDiscounts,
  parseCartDesign,
  resolveTrustBadgesWithProgress,
  type CartDesignConfig,
  type CartItemsWidgetConfig,
  type CartModeValue,
  type CartUpsellProductSpec,
  type CartWidgetTypeValue,
  type CheckoutAddonsWidgetConfig,
  type CheckoutButtonWidgetConfig,
  type CountdownTimerWidgetConfig,
  type DiscountBoxWidgetConfig,
  type HeaderWidgetConfig,
  type ProductUpsellWidgetConfig,
  type ProgressBarWidgetConfig,
  type StoreTriggeredDiscount,
  type TrustBadgesWidgetConfig,
  SUBSCRIPTIONS_AVAILABLE,
} from "../../modules/icart/shared";
import { formatMoneyCents } from "../shared/money";

export interface PreviewWidget {
  id: string;
  widgetType: CartWidgetTypeValue;
  title: string;
  enabled: boolean;
  position: number;
  configJson: Record<string, unknown>;
}

interface CartLivePreviewProps {
  templateName: string;
  templatePicker: ReactNode;
  cartMode: CartModeValue;
  designRaw: unknown;
  widgets: PreviewWidget[];
  storeProducts?: CartUpsellProductSpec[];
  currencyCode?: string;
  acceptedPayments?: string[];
  triggeredDiscounts?: StoreTriggeredDiscount[];
  selectedWidgetId?: string | null;
  isEditingEmptyCart?: boolean;
  onSelectWidget?: (widgetId: string) => void;
}

const DEFAULT_SIM_LINES: SimCartLine[] = [
  {
    productId: "sim-1",
    variantId: "sim-v1",
    title: "Classic Folding Stool",
    variantTitle: "Size: Medium",
    priceCents: 4200,
    compareAtPriceCents: 6000,
    quantity: 1,
    imageUrl: null,
  },
];

function createInitialSimLines(storeProducts: CartUpsellProductSpec[], count = 2): SimCartLine[] {
  if (!storeProducts.length) return DEFAULT_SIM_LINES;
  return storeProducts.slice(0, count).map((product) => {
    const variant = product.variants[0];
    return {
      productId: product.shopifyProductId,
      variantId: variant?.id ?? product.shopifyProductId,
      title: product.title,
      variantTitle: variant?.title && variant.title !== "Default Title" ? variant.title : undefined,
      priceCents: variant?.priceCents ?? product.priceCents,
      compareAtPriceCents: variant?.compareAtPriceCents ?? product.compareAtPriceCents,
      quantity: 1,
      imageUrl: variant?.imageUrl ?? product.imageUrl,
    };
  });
}

function PreviewTimer({
  onExpire,
  durationSeconds,
  timerCfg,
  design,
  onSelect,
}: {
  onExpire?: () => void;
  durationSeconds: number;
  timerCfg: Partial<CountdownTimerWidgetConfig>;
  design: CartDesignConfig;
  onSelect: () => void;
}) {
  const [secondsLeft, setSecondsLeft] = useState(durationSeconds);

  const expiryAction = useRef(onExpire);
  useEffect(() => { expiryAction.current = onExpire; }, [onExpire]);

  useEffect(() => {
    if (!durationSeconds) return;
    const deadline = performance.now() + durationSeconds * 1000;
    let timeout: number;
    const tick = () => {
      const remainingMs = Math.max(0, deadline - performance.now());
      const remainingSeconds = Math.ceil(remainingMs / 1000);
      setSecondsLeft(remainingSeconds);
      if (!remainingSeconds) expiryAction.current?.();
      if (remainingSeconds) {
        timeout = window.setTimeout(tick, remainingMs - (remainingSeconds - 1) * 1000);
      }
    };
    timeout = window.setTimeout(tick, 1000);
    return () => window.clearTimeout(timeout);
  }, [durationSeconds]);

  const tpl = timerCfg.messageTemplate || "Your cart is reserved for {{time}}";
  const parts = tpl.split(/\{\{timer?\}\}|\{TIMER\}/);
  const leadTxt = (parts.length > 1 ? parts[0] : tpl).trim() || "Your cart is reserved for";
  const textColor = timerCfg.textColor || design.accentColor;
  const timeStr = `${String(Math.floor(secondsLeft / 60)).padStart(2, "0")}:${String(secondsLeft % 60).padStart(2, "0")}`;
  return (
    <div
      className={timerCfg.appearance === "flip" ? "cartzen-preview-timer is-flip" : "cartzen-preview-timer"}
      role="presentation"
      onClick={onSelect}
      style={{
        margin: "16px 16px 0",
        padding: timerCfg.height === "slim" ? "7px 10px" : timerCfg.height === "thick" ? "13px 14px" : "10px 12px",
        borderRadius: "14px",
        background: timerCfg.bgColor || `color-mix(in srgb, ${design.accentColor} 10%, #ffffff)`,
        border: `1px solid ${timerCfg.borderColor || `color-mix(in srgb, ${design.accentColor} 20%, ${design.borderColor})`}`,
        display: "flex",
        flexDirection: "column",
        gap: timerCfg.height === "slim" ? "6px" : timerCfg.height === "thick" ? "10px" : "8px",
        fontSize: `${timerCfg.fontSizePx ?? 12.5}px`,
        fontWeight: 600,
        color: textColor,
        cursor: "pointer",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", minWidth: 0, flex: 1 }}>
          <span
            style={{
              width: "26px",
              height: "26px",
              borderRadius: "9999px",
              background: design.accentColor,
              color: design.buttonTextColor || "#ffffff",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
            aria-hidden="true"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="9" />
              <polyline points="12 7 12 12 15.5 14" />
            </svg>
          </span>
          <span style={{ lineHeight: 1.3 }}>{leadTxt}</span>
        </div>
        <span
          className="cartzen-preview-timer-clock"
          role="timer"
          aria-label="Preview time remaining"
          style={{
            background: design.cardColor || "#ffffff",
            border: `1px solid ${design.borderColor}`,
            borderRadius: "8px",
            padding: "3px 8px",
            fontSize: "12px",
            fontWeight: 700,
            lineHeight: "16px",
            color: timerCfg.textColor || design.headingColor,
            fontVariantNumeric: "tabular-nums",
            boxShadow: "0 1px 2px rgba(0, 0, 0, 0.04)",
            flexShrink: 0,
          }}
        >
          {timeStr}
        </span>
        {parts[1]?.trim() && <span>{parts[1].trim()}</span>}
      </div>
      <div style={{ width: "100%", height: "3px", borderRadius: "999px", background: `color-mix(in srgb, ${design.accentColor} 18%, #ffffff)`, overflow: "hidden" }} aria-hidden="true">
        <div style={{ height: "100%", width: `${durationSeconds ? secondsLeft / durationSeconds * 100 : 0}%`, borderRadius: "999px", background: design.accentColor }} />
      </div>
    </div>
  );
}

export function CartLivePreview({
  templateName,
  templatePicker,
  cartMode,
  designRaw,
  widgets,
  storeProducts = [],
  currencyCode,
  acceptedPayments = [],
  triggeredDiscounts = [],
  selectedWidgetId,
  isEditingEmptyCart = false,
  onSelectWidget,
}: CartLivePreviewProps) {
  const design = useMemo(() => parseCartDesign(designRaw), [designRaw]);
  const activeFontStack = cartFontStack(design.fontFamily, design.inheritThemeFonts);
  const [sampleRevision, setSampleRevision] = useState(0);
  const [sampleCount, setSampleCount] = useState(Math.min(2, storeProducts.length) || 1);
  const [prevEmptyFocus, setPrevEmptyFocus] = useState(Boolean(isEditingEmptyCart));
  if (prevEmptyFocus !== Boolean(isEditingEmptyCart)) {
    setPrevEmptyFocus(Boolean(isEditingEmptyCart));
    setSampleCount(isEditingEmptyCart ? 0 : (Math.min(2, storeProducts.length) || 1));
  }
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [simLines, setSimLines] = useState<SimCartLine[]>(() => createInitialSimLines(storeProducts));
  const [previewNote, setPreviewNote] = useState("");
  const [addonOn, setAddonOn] = useState(false);
  const [subscribeOn, setSubscribeOn] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(true);
  const [discountCode, setDiscountCode] = useState("");
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [upsellVariantMap, setUpsellVariantMap] = useState<Record<string, string>>({});
  const [upsellSlide, setUpsellSlide] = useState(0);
  const [emptySlide, setEmptySlide] = useState(0);
  const [sliderPaused, setSliderPaused] = useState(false);
  const defaultUpsellOpen =
    ((widgets.find((w) => w.widgetType === "PRODUCT_UPSELL")?.configJson ?? {}) as {
      defaultOpen?: boolean;
    }).defaultOpen !== false;
  const defaultDiscOpen = Boolean(
    ((widgets.find((w) => w.widgetType === "DISCOUNT_BOX")?.configJson ?? {}) as {
      defaultOpen?: boolean;
    }).defaultOpen,
  );
  const [upsellAccordion, setUpsellAccordion] = useState<{ def: boolean; open: boolean }>({
    def: defaultUpsellOpen,
    open: defaultUpsellOpen,
  });
  const upsellOpen =
    upsellAccordion.def === defaultUpsellOpen ? upsellAccordion.open : defaultUpsellOpen;
  const setUpsellOpen = (next: boolean | ((v: boolean) => boolean)) => {
    setUpsellAccordion((prev) => {
      const cur = prev.def === defaultUpsellOpen ? prev.open : defaultUpsellOpen;
      return { def: defaultUpsellOpen, open: typeof next === "function" ? next(cur) : next };
    });
  };

  const [discAccordion, setDiscAccordion] = useState<{ def: boolean; open: boolean }>({
    def: defaultDiscOpen,
    open: defaultDiscOpen,
  });
  const discOpen =
    discAccordion.def === defaultDiscOpen ? discAccordion.open : defaultDiscOpen;
  const setDiscOpen = (next: boolean | ((v: boolean) => boolean)) => {
    setDiscAccordion((prev) => {
      const cur = prev.def === defaultDiscOpen ? prev.open : defaultDiscOpen;
      return { def: defaultDiscOpen, open: typeof next === "function" ? next(cur) : next };
    });
  };

  const imageMaps = useMemo(() => {
    const prodImg: Record<string, string> = {};
    const varImg: Record<string, string> = {};
    for (const p of storeProducts) {
      if (p.imageUrl) prodImg[p.shopifyProductId] = p.imageUrl;
      for (const v of p.variants) {
        if (v.imageUrl) varImg[v.id] = v.imageUrl;
      }
    }
    return { prodImg, varImg };
  }, [storeProducts]);

  const activeLines = useMemo(() => (sampleCount === 0 ? [] : simLines), [sampleCount, simLines]);
  const hasActiveLines = activeLines.length > 0;
  const baseSubtotalCents = activeLines.reduce((sum, l) => sum + l.priceCents * l.quantity, 0);
  const totalItemCount = activeLines.reduce((sum, l) => sum + l.quantity, 0);
  const orderedWidgets = useMemo(() => {
    const enabled = widgets.filter((widget) => widget.enabled).sort((a, b) => a.position - b.position);
    if (design.drawerWidgetOrder) return enabled;
    const timerIndex = enabled.findIndex((widget) =>
      widget.widgetType === "COUNTDOWN_TIMER" && widget.configJson.position === "after_products",
    );
    const itemsIndex = enabled.findIndex((widget) => widget.widgetType === "CART_ITEMS");
    if (timerIndex < 0 || itemsIndex < 0) return enabled;
    const [timer] = enabled.splice(timerIndex, 1);
    enabled.splice(timerIndex < itemsIndex ? itemsIndex : itemsIndex + 1, 0, timer);
    return enabled;
  }, [widgets, design.drawerWidgetOrder]);

  const upsellWidget = orderedWidgets.find((w) => w.widgetType === "PRODUCT_UPSELL");
  const upsellCfg = (upsellWidget?.configJson ?? {}) as Partial<ProductUpsellWidgetConfig>;
  const upsellSourceMode = upsellCfg.sourceMode === "manual" ? "manual" : "related";
  const upsellShowInEmpty = upsellSourceMode === "manual" && Boolean(upsellCfg.showInEmptyCart);
  const upsellShowHere = Boolean(upsellWidget && (hasActiveLines || upsellShowInEmpty));
  const upsellEligible = useMemo(() => {
    if (!upsellWidget || !upsellShowHere) return [];
    const cfg = upsellWidget.configJson as unknown as ProductUpsellWidgetConfig;
    if (upsellSourceMode === "manual") {
      const effectiveCfg: ProductUpsellWidgetConfig =
        !hasActiveLines && upsellShowInEmpty
          ? { ...cfg, minCartCents: 0, hideIfInCart: false }
          : cfg;
      return filterEligibleUpsells(activeLines, !hasActiveLines ? 0 : baseSubtotalCents, effectiveCfg);
    }
    const effectiveCfg: ProductUpsellWidgetConfig =
      storeProducts.length > 0
        ? { ...cfg, hideIfInCart: cfg.hideIfInCart !== false, products: storeProducts }
        : cfg;
    return filterEligibleUpsells(activeLines, baseSubtotalCents, effectiveCfg);
  }, [upsellWidget, upsellShowHere, upsellSourceMode, upsellShowInEmpty, hasActiveLines, activeLines, baseSubtotalCents, storeProducts]);
  const upsellLayout = upsellCfg.layout ?? "carousel";
  const upsellIsSlider = Boolean(upsellWidget && upsellLayout === "carousel");
  const upsellAutoplay = Boolean(upsellIsSlider && upsellCfg.autoplaySlider !== false && upsellEligible.length > 1 && !sliderPaused);
  const upsellIntervalMs = Math.max(2, Math.min(15, upsellCfg.autoplayIntervalSec ?? 3)) * 1000;

  useEffect(() => {
    if (!upsellAutoplay) return;
    const id = window.setInterval(() => {
      setUpsellSlide((prev) => (prev + 1) % upsellEligible.length);
    }, upsellIntervalMs);
    return () => window.clearInterval(id);
  }, [upsellAutoplay, upsellIntervalMs, upsellEligible.length]);

  const ciWidgetGlobal = orderedWidgets.find((w) => w.widgetType === "CART_ITEMS");
  const ciCfgGlobal = (ciWidgetGlobal?.configJson ?? {}) as Partial<CartItemsWidgetConfig>;
  const emptySliderEligible = useMemo(() => {
    const raw = Array.isArray(ciCfgGlobal.emptyCartProducts) ? ciCfgGlobal.emptyCartProducts : [];
    return raw.filter((p) => !p.variants.length || p.variants.some((v) => v.availableForSale !== false));
  }, [ciCfgGlobal.emptyCartProducts]);
  const emptySliderAutoplay = Boolean(!hasActiveLines && ciCfgGlobal.emptyCartAutoplay !== false && emptySliderEligible.length > 1 && !sliderPaused);
  const emptySliderIntervalMs = Math.max(2, Math.min(15, ciCfgGlobal.emptyCartAutoplayIntervalSec ?? 3)) * 1000;

  useEffect(() => {
    if (!emptySliderAutoplay) return;
    const id = window.setInterval(() => {
      setEmptySlide((prev) => (prev + 1) % emptySliderEligible.length);
    }, emptySliderIntervalMs);
    return () => window.clearInterval(id);
  }, [emptySliderAutoplay, emptySliderIntervalMs, emptySliderEligible.length]);

  const renderSliderProductCard = (
    prod: CartUpsellProductSpec,
    opts?: {
      fullWidth?: boolean;
      isGridCard?: boolean;
      colors?: ProductUpsellWidgetConfig["colors"];
      showSavingsBadge?: boolean;
      ctaLabel?: string;
    },
  ) => {
    const { fullWidth = false, isGridCard = false, colors, showSavingsBadge = true, ctaLabel = "+ Add" } = opts ?? {};
    const availVs = prod.variants.filter((x) => x.availableForSale !== false);
    const selVid = upsellVariantMap[prod.shopifyProductId] && availVs.some((x) => x.id === upsellVariantMap[prod.shopifyProductId])
      ? upsellVariantMap[prod.shopifyProductId]
      : availVs[0]?.id ?? prod.shopifyProductId;
    const v = availVs.find((x) => x.id === selVid) ?? availVs[0];
    const thumb = v?.imageUrl ?? prod.imageUrl ?? imageMaps.varImg[selVid] ?? imageMaps.prodImg[prod.shopifyProductId] ?? null;
    const price = v?.priceCents ?? prod.priceCents;
    const cmp = v?.compareAtPriceCents ?? prod.compareAtPriceCents;
    const offPct = cmp && cmp > price ? Math.round(((cmp - price) / cmp) * 100) : 0;
    return (
      <div style={{ display: "flex", flexDirection: isGridCard ? "column" : "row", alignItems: isGridCard ? "stretch" : "center", gap: "8px", padding: "9px", borderRadius: "16px", border: `1px solid ${design.borderColor}`, background: colors?.backgroundColor || design.cardColor || "#ffffff", width: fullWidth ? "100%" : "240px", maxWidth: "100%", height: "100%", boxSizing: "border-box" }}>
        <div style={{ position: "relative", width: isGridCard ? "100%" : "56px", height: isGridCard ? "96px" : "56px", borderRadius: "12px", background: "#f2f4f2", flexShrink: 0, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
          {thumb ? (
            <img src={thumb} alt={prod.title} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          ) : (
            <span style={{ color: "#9ca3af", fontSize: "9px", fontWeight: 700 }}>IMG</span>
          )}
          {offPct > 0 && showSavingsBadge ? (
            <span style={{ position: "absolute", top: "2px", left: "2px", background: colors?.badgeColor || "#ea580c", color: colors?.badgeTextColor || "#fff", fontSize: "8px", fontWeight: 700, padding: "1px 3px", borderRadius: "3px", lineHeight: 1.1 }}>
              {offPct}% OFF
            </span>
          ) : null}
        </div>
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "4px" }}>
          <div style={{ fontSize: "13px", fontWeight: 600, lineHeight: "18px", color: colors?.textColor || design.headingColor, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {prod.title}
          </div>
          <div style={{ fontSize: "12px", fontWeight: 500, lineHeight: "16px", color: colors?.secondaryColor || design.textColor, whiteSpace: "nowrap" }}>
            {formatMoneyCents(price, currencyCode)}
            {cmp && cmp > price ? (
              <span style={{ textDecoration: "line-through", fontWeight: 400, color: "#9ca3af", marginLeft: "4px", fontSize: "10px" }}>
                {formatMoneyCents(cmp, currencyCode)}
              </span>
            ) : null}
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            {availVs.length > 1 ? (
              <select
                className="icart-select"
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: "12px",
                  fontWeight: 400,
                  height: "28px",
                  padding: "0 24px 0 9px",
                  borderRadius: "12px",
                  border: "1px solid #c1c9c0",
                  color: design.headingColor,
                  backgroundColor: "#f2f4f2",
                  appearance: "none",
                  WebkitAppearance: "none",
                  backgroundImage:
                    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 18 18' fill='none'%3E%3Cpath d='M5.4 7.2L9 10.8L12.6 7.2' stroke='%236B7280' stroke-width='1.35' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")",
                  backgroundRepeat: "no-repeat",
                  backgroundPosition: "right 5px center",
                }}
                value={selVid}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setUpsellVariantMap((m) => ({ ...m, [prod.shopifyProductId]: e.target.value }))}
              >
                {availVs.map((vr) => <option key={vr.id} value={vr.id}>{vr.title}</option>)}
              </select>
            ) : availVs.length === 1 && availVs[0].title && availVs[0].title !== "Default Title" ? (
              <span style={{ flex: 1, minWidth: 0, height: "28px", padding: "0 9px", borderRadius: "12px", border: "1px solid #c1c9c0", background: "#f2f4f2", color: design.headingColor, fontSize: "12px", display: "inline-flex", alignItems: "center", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", boxSizing: "border-box" }}>
                {availVs[0].title}
              </span>
            ) : null}
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); handleAddUpsell(prod); }}
              style={{ width: "auto", border: 0, borderRadius: "9999px", padding: "4px 8px", height: "24px", background: colors?.buttonColor || `color-mix(in srgb, ${design.accentColor} 14%, #ffffff)`, color: colors?.buttonTextColor || design.accentColor, fontSize: "12px", fontWeight: 600, lineHeight: "16px", letterSpacing: "0.2px", cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
            >
              {ctaLabel}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const addonsWidget = orderedWidgets.find((w) => w.widgetType === "CHECKOUT_ADDONS");
  const addonsCfg = (addonsWidget?.configJson ?? {}) as Partial<CheckoutAddonsWidgetConfig>;
  const renderOrderNote = (placement: CheckoutAddonsWidgetConfig["notePlacement"]) =>
    hasActiveLines && addonsCfg.enableOrderNote && (addonsCfg.notePlacement ?? "top_footer") === placement ? (
      <div
        role="presentation"
        onClick={(event) => event.stopPropagation()}
        className={`cartzen-preview-note${placement === "below_items" ? " is-below-items" : placement === "bottom_footer" ? " is-bottom-footer" : " is-top-footer"}`}
        style={{
          ...(placement === "below_items"
            ? { background: design.cardColor || "#ffffff", borderColor: design.borderColor }
            : {}),
          color: placement !== "below_items" ? (design.footerTextColor ?? design.headingColor) : design.headingColor,
        }}
      >
        <label htmlFor={`cartzen-preview-note-${placement}`} className="cartzen-preview-note-hd">
          <span className="cartzen-preview-note-ic" style={{ color: design.accentColor }} aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path d="M11.333 2a1.886 1.886 0 1 1 2.667 2.667L5.333 13.333 1.333 14.667l1.334-4L11.333 2Z" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span>{addonsCfg.noteTitle || "Order notes"}</span>
        </label>
        <textarea
          id={`cartzen-preview-note-${placement}`}
          rows={2}
          placeholder={addonsCfg.orderNotePlaceholder || "Add delivery instructions or gift message..."}
          value={previewNote}
          style={{
            borderColor: "rgba(193, 201, 192, 0.6)",
            color: design.headingColor,
          }}
          onChange={(event) => setPreviewNote(event.currentTarget.value)}
        />
      </div>
    ) : null;
  const productAddonCents =
    hasActiveLines && addonsWidget && addonsCfg.enableProductAddon && addonOn
      ? addonsCfg.productAddonPriceCents ?? 499
      : 0;

  const subtotalWithAddons = baseSubtotalCents + productAddonCents;

  const progressWidget = orderedWidgets.find((w) => w.widgetType === "PROGRESS_BAR");
  const progressEval = useMemo(() => {
    if (!progressWidget) return null;
    return evaluateProgressBar(
      baseSubtotalCents,
      totalItemCount,
      progressWidget.configJson as unknown as ProgressBarWidgetConfig,
      1,
      currencyCode,
    );
  }, [progressWidget, baseSubtotalCents, totalItemCount, currencyCode]);

  const unlockedGiftLines = useMemo<SimCartLine[]>(() => {
    if (!hasActiveLines || !progressEval?.freeGiftVariantIdsToEnsure.length) return [];
    const existingVariantIds = new Set(activeLines.map((l) => l.variantId));
    const seenGiftIds = new Set<string>();
    const gifts: SimCartLine[] = [];

    for (const giftVariantId of progressEval.freeGiftVariantIdsToEnsure) {
      if (!giftVariantId || existingVariantIds.has(giftVariantId) || seenGiftIds.has(giftVariantId)) {
        continue;
      }
      seenGiftIds.add(giftVariantId);

      const matchedProd = storeProducts.find(
        (p) => p.shopifyProductId === giftVariantId || p.variants.some((v) => v.id === giftVariantId),
      );
      const matchedVar = matchedProd?.variants.find((v) => v.id === giftVariantId);
      const matchedTier = progressEval.unlockedTiers.find(
        (t) => t.rewardType === "FREE_GIFT" && t.giftVariantId === giftVariantId,
      );

      gifts.push({
        productId: matchedProd?.shopifyProductId ?? matchedTier?.giftProductId ?? giftVariantId,
        variantId: giftVariantId,
        title: matchedProd?.title ?? matchedTier?.giftTitle ?? "Free Gift",
        variantTitle:
          matchedVar?.title && matchedVar.title !== "Default Title"
            ? matchedVar.title
            : "Complimentary gift",
        priceCents: 0,
        compareAtPriceCents: matchedVar?.priceCents ?? matchedProd?.priceCents ?? null,
        quantity: 1,
        imageUrl: matchedVar?.imageUrl ?? matchedProd?.imageUrl ?? matchedTier?.giftImageUrl ?? null,
      });
    }

    return gifts;
  }, [hasActiveLines, progressEval, activeLines, storeProducts]);

  const displayLines = useMemo(
    () => (hasActiveLines ? [...activeLines, ...unlockedGiftLines] : []),
    [hasActiveLines, activeLines, unlockedGiftLines],
  );
  const displayItemCount = totalItemCount + unlockedGiftLines.length;

  const compareAtSavingsCents = activeLines.reduce((sum, line) => {
    if (line.compareAtPriceCents && line.compareAtPriceCents > line.priceCents) {
      return sum + (line.compareAtPriceCents - line.priceCents) * line.quantity;
    }
    return sum;
  }, 0);

  const triggeredEval = useMemo(
    () =>
      evaluateTriggeredDiscounts({
        discounts: triggeredDiscounts,
        paidSubtotalCents: hasActiveLines ? baseSubtotalCents : 0,
        enteredCode: appliedCode,
        existingDiscountCents: progressEval?.discountCents ?? 0,
      }),
    [triggeredDiscounts, hasActiveLines, baseSubtotalCents, appliedCode, progressEval?.discountCents],
  );

  const hasFreeShipping = Boolean(
    progressEval?.unlockedTiers.some((u) => u.rewardType === "FREE_SHIPPING") ||
      triggeredEval.freeShippingUnlocked,
  );
  const tierDiscountCents = (progressEval?.discountCents ?? 0) + triggeredEval.totalDiscountCents;
  const estimatedTotalCents = Math.max(0, subtotalWithAddons - tierDiscountCents);
  const totalSavingsCents = compareAtSavingsCents + tierDiscountCents;

  const updateLineQty = (variantId: string, delta: number) => {
    const next = simLines
      .map((line) => (line.variantId === variantId ? { ...line, quantity: line.quantity + delta } : line))
      .filter((line) => line.quantity > 0);
    if (delta > 0 && timerCfg.resetOnAdd !== false) setSampleRevision((revision) => revision + 1);
    setSimLines(next);
    if (next.length === 0) {
      setAddonOn(false);
    }
  };

  const handleAddUpsell = (prod: CartUpsellProductSpec) => {
    const avail = prod.variants.filter((v) => v.availableForSale !== false);
    if (prod.variants.length > 0 && avail.length === 0) return;
    const pickedId = upsellVariantMap[prod.shopifyProductId];
    const variant = avail.find((v) => v.id === pickedId) ?? avail[0] ?? prod.variants[0];
    const chosenVariantId = variant?.id ?? prod.shopifyProductId;
    const newLine: SimCartLine = {
      productId: prod.shopifyProductId,
      variantId: chosenVariantId,
      title: prod.title,
      variantTitle: variant?.title && variant.title !== "Default Title" ? variant.title : undefined,
      priceCents: variant?.priceCents ?? prod.priceCents,
      compareAtPriceCents: variant?.compareAtPriceCents ?? prod.compareAtPriceCents,
      quantity: 1,
      imageUrl: variant?.imageUrl ?? prod.imageUrl,
    };
    if (timerCfg.resetOnAdd !== false) setSampleRevision((revision) => revision + 1);
    if (!hasActiveLines) {
      setSimLines([newLine]);
      setSampleCount((count) => count || 1);
      return;
    }
    setSimLines((prev) => {
      const existing = prev.find((l) => l.variantId === chosenVariantId);
      if (existing) {
        return prev.map((l) => (l.variantId === chosenVariantId ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [...prev, newLine];
    });
  };

  const resetSampleCart = () => {
    setSampleRevision((revision) => revision + 1);
    const count = Math.min(2, storeProducts.length) || 1;
    setSampleCount(count);
    setSimLines(createInitialSimLines(storeProducts, count));
  };

  const timerW = orderedWidgets.find((w) => w.widgetType === "COUNTDOWN_TIMER");
  const timerCfg = (timerW?.configJson ?? {}) as Partial<CountdownTimerWidgetConfig>;
  const timerSeconds = Math.max(0, Math.round((timerCfg.minutes ?? 10) * 60));
  const clearPreviewCart = useCallback(() => {
    setSimLines([]);
    setSampleCount(0);
    setAddonOn(false);
  }, []);
  const renderAnnouncement = () => timerW ? (
    <PreviewTimer
      key={`${timerW.id}-${timerSeconds}-${sampleRevision}`}
      onExpire={timerCfg.clearCartOnExpiry ? clearPreviewCart : undefined}
      durationSeconds={timerSeconds}
      timerCfg={timerCfg}
      design={design}
      onSelect={() => onSelectWidget?.(timerW.id)}
    />
  ) : null;

  const trustWidgets = orderedWidgets.filter((w) => w.widgetType === "TRUST_BADGES");

  const renderTrustBlock = (w: PreviewWidget, part?: "badges" | "payments") => {
    const cfg = w.configJson as unknown as TrustBadgesWidgetConfig;
    const rawGws = cfg.paymentGateways?.length ? cfg.paymentGateways : acceptedPayments;
    const gws =
      cfg.onlyAcceptedPayments !== false && acceptedPayments.length > 0
        ? rawGws.filter((g) => acceptedPayments.includes(g))
        : rawGws;
    const showBar = part !== "payments" && cfg.showTrustBar !== false;
    const showPay = part !== "badges" && cfg.showPaymentIcons !== false && gws.length > 0;
    if (!showBar && !showPay) return null;

    const trustCells = resolveTrustBadgesWithProgress(
      cfg.badges,
      progressEval?.tiers,
      currencyCode,
    );

    return (
      <div key={w.id} role="presentation" onClick={() => onSelectWidget?.(w.id)} style={{ cursor: "pointer", display: "flex", flexDirection: "column", gap: "12px" }}>
        {showBar ? (
          <div style={{ background: cfg.badgeBackgroundColor || design.cardColor || "#ffffff", borderRadius: "16px", border: `1px solid ${design.borderColor}`, overflow: "hidden" }}>
            {cfg.badgeImageUrl ? (
              <div style={{ padding: "10px 16px", textAlign: "center" }}>
                <img src={cfg.badgeImageUrl} alt="Trust badges" style={{ maxHeight: "40px", maxWidth: "100%" }} />
              </div>
            ) : cfg.presetStyle === "payment_pills" ? (
              <div style={{ padding: "10px 16px", textAlign: "center", fontSize: "11.5px", fontWeight: 500, color: design.textColor, display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={design.accentColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
                <span>{cfg.badgesText || "Verified & Secure Checkout"}</span>
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, Math.min(3, trustCells.length))}, minmax(0, 1fr))` }}>
                {trustCells.map((b, i) => (
                  <div key={b.id} style={{ padding: "12px 6px", borderRight: (i + 1) % Math.min(3, trustCells.length) !== 0 && i < trustCells.length - 1 ? `1px solid ${design.borderColor}` : "none", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: "2px" }}>
                    <span
                      style={{
                        width: `${Math.max(28, (cfg.badgeIconSizePx ?? 14) + 8)}px`,
                        height: `${Math.max(28, (cfg.badgeIconSizePx ?? 14) + 8)}px`,
                        borderRadius: "9999px",
                        background: `color-mix(in srgb, ${design.accentColor} 12%, #ffffff)`,
                        color: design.accentColor,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        marginBottom: "4px",
                      }}
                    >
                      <EditorIcon name={BADGE_ICONS[b.icon] ?? "trust_badges"} size={cfg.badgeIconSizePx ?? 14} />
                    </span>
                    <span style={{ fontSize: `${cfg.badgeTextSizePx ?? 11.5}px`, fontWeight: 600, lineHeight: 1.3, color: cfg.badgeTextColor || design.headingColor }}>{b.title}</span>
                    {b.subtitle ? <span style={{ fontSize: "10.5px", fontWeight: 400, lineHeight: "14px", color: cfg.badgeTextColor || design.textColor }}>{b.subtitle}</span> : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
        {showPay ? (() => {
          const mqMode = cfg.paymentMarqueeMode || "auto";
          const useMarquee = cfg.autoplayPaymentSlider !== false && (mqMode === "marquee" || (mqMode === "auto" && gws.length > 4));
          const mqDur = Math.max(6, Math.min(40, Number(cfg.paymentMarqueeSpeedSec || 14)));
          return (
            <div style={{ background: design.cardColor || "#ffffff", borderRadius: "16px", border: `1px solid ${design.borderColor}`, padding: "12px", display: "flex", flexDirection: "column", gap: "10px", overflow: "hidden" }}>
              <div style={{ textAlign: "center", fontSize: "10.5px", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: design.textColor, lineHeight: "14px" }}>
                {cfg.expressCheckoutHeading || "EXPRESS CHECKOUT"}
              </div>
              {useMarquee ? (
                <div className="icart-pay-marquee" style={{ "--icart-mq-dur": `${mqDur}s` } as React.CSSProperties}>
                  <div className="icart-pay-track">
                    <div className="icart-pay-grp">
                      {gws.map((g) => (
                        <PaymentIconBadge key={`a-${g}`} name={g} variant="card" />
                      ))}
                    </div>
                    <div className="icart-pay-grp" aria-hidden="true">
                      {gws.map((g) => (
                        <PaymentIconBadge key={`b-${g}`} name={g} variant="card" />
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: gws.length <= 4 ? `repeat(${gws.length}, minmax(0, 1fr))` : "repeat(auto-fit, minmax(64px, 1fr))",
                    gap: "8px",
                  }}
                >
                  {gws.map((g) => (
                    <PaymentIconBadge key={g} name={g} variant="card" />
                  ))}
                </div>
              )}
            </div>
          );
        })() : null}
      </div>
    );
  };

  const topTrust = trustWidgets.filter((w) => ((w.configJson as unknown as TrustBadgesWidgetConfig).position || "top") !== "bottom");
  const bottomTrust = trustWidgets.filter((w) => ((w.configJson as unknown as TrustBadgesWidgetConfig).position || "top") === "bottom");

  const deviceClass = [
    "icart-preview-device",
    cartMode === "FULL_CART" ? "is-full" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <aside className="cartzen-editor-preview" aria-label="Live cart preview">
      <div className="cartzen-editor-preview-controls">
        {templatePicker}
        <select className="cartzen-editor-pill" aria-label="Preview device" value={viewport} onChange={(event) => setViewport(event.target.value === "mobile" ? "mobile" : "desktop")}>
          <option value="desktop">Desktop</option>
          <option value="mobile">Mobile</option>
        </select>
        <select className="cartzen-editor-pill" aria-label="Preview products" value={sampleCount} onChange={(event) => {
          const count = Number(event.target.value);
          setSampleCount(count);
          if (count) setSimLines(createInitialSimLines(storeProducts, count));
        }}>
          <option value={0}>Empty cart</option>
          <option value={1}>1 product</option>
          {storeProducts.length >= 2 ? <option value={2}>2 products</option> : null}
          {storeProducts.length >= 3 ? <option value={3}>3 products</option> : null}
        </select>
        <button type="button" className="cartzen-editor-pill" onClick={resetSampleCart}>Reset</button>
      </div>

      <div className="icart-preview-well" title={templateName}>
        <div
          className={deviceClass}
          style={{
            background: design.backgroundColor || "#f8faf8",
            color: design.textColor,
            fontFamily: activeFontStack,
            width: "100%",
            maxWidth: viewport === "mobile" ? (design.mobileWidthMode === "compact" ? "345px" : "375px") : `${Math.min(520, design.desktopWidthMode === "default" && design.drawerWidthPx === 420 ? 460 : design.drawerWidthPx)}px`,
          }}
        >
        {orderedWidgets.map((widget) => {
          const isSelected = selectedWidgetId === widget.id;
          const boxOutline = isSelected ? "1.5px solid #0a0a0a" : "none";

          if (widget.widgetType === "HEADER") {
            const cfg = widget.configJson as unknown as HeaderWidgetConfig;
            const rawHeading = cfg.heading || "Your Shopping Cart";
            const hasCount = rawHeading.includes("{{cart_quantity}}");
            const baseHeading = hasCount
              ? rawHeading.replace(/\s*\(?\{\{cart_quantity\}\}\)?/g, "").trim() || "Your Shopping Cart"
              : rawHeading;
            const showCount = hasCount || cfg.showItemCount !== false;
            const closeBtn = (
              <span style={{ width: "36px", height: "36px", borderRadius: "9999px", border: 0, background: cfg.closeBgColor || "#f2f4f2", color: cfg.closeIconColor || design.headingColor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
                  <path d="M4 12.1576L2.84238 11L6.34238 7.5L2.84238 4L4 2.84238L7.5 6.34238L11 2.84238L12.1576 4L8.65762 7.5L12.1576 11L11 12.1576L7.5 8.65762L4 12.1576Z" fill="currentColor" />
                </svg>
              </span>
            );
            const Tag = cfg.headingElement === "h2" ? "h2" : cfg.headingElement === "h4" ? "h4" : "h3";
            const headingFont = activeFontStack;
            const customSz = cfg.titleMode === "custom" ? `${cfg.headerTitleSizePx || 16}px` : undefined;
            const customClr = cfg.titleMode === "custom" && cfg.headerTitleColor ? cfg.headerTitleColor : design.headingColor;
            const cartItemsW = orderedWidgets.find((w) => w.widgetType === "CART_ITEMS");
            const cartItemsCfg = (cartItemsW?.configJson ?? {}) as Partial<CartItemsWidgetConfig>;
            const emptyBannerOn = cartItemsCfg.showEmptyCartBanner !== false;
            const emptyBannerTxt =
              cartItemsCfg.emptyCartBannerText ||
              (progressEval?.tiers?.length ? "FREE SHIPPING & GIFTS UNLOCK AS YOU SHOP!" : "");
            const titleEl =
              cfg.titleMode === "logo" && cfg.brandLogoUrl ? (
                <img src={cfg.brandLogoUrl} alt={baseHeading} style={{ maxHeight: "28px", objectFit: "contain" }} />
              ) : (
                <Tag style={{ margin: 0, fontFamily: headingFont, fontSize: customSz || (cfg.headingElement === "h2" ? "17px" : cfg.headingElement === "h4" ? "14.5px" : "16px"), fontWeight: 600, lineHeight: "22px", color: customClr, flex: cfg.alignment === "center" || cfg.alignment === "right" ? 1 : undefined, display: "inline-flex", alignItems: "center", justifyContent: cfg.alignment === "center" ? "center" : cfg.alignment === "right" ? "flex-end" : "flex-start", gap: "8px" }}>
                  <span style={{ width: "36px", height: "36px", borderRadius: "12px", background: `color-mix(in srgb, ${design.accentColor} 14%, #ffffff)`, color: design.accentColor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} aria-hidden="true">
                    <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
                      <path d="M3.85598 14.0503C3.39447 14.0503 3.00305 13.8896 2.68172 13.5683C2.36038 13.2469 2.19971 12.8555 2.19971 12.394V5.2473C2.19971 4.78579 2.36038 4.39436 2.68172 4.07303C3.00305 3.75169 3.39447 3.59102 3.85598 3.59102H4.79686C4.81453 2.85642 5.0853 2.23255 5.60916 1.71942C6.13303 1.20628 6.76279 0.949713 7.49844 0.949713C8.23408 0.949713 8.86436 1.20628 9.38927 1.71942C9.91418 2.23255 10.1855 2.85642 10.2031 3.59102H11.144C11.6055 3.59102 11.9969 3.75169 12.3183 4.07303C12.6396 4.39436 12.8003 4.78579 12.8003 5.2473V12.394C12.8003 12.8555 12.6396 13.2469 12.3183 13.5683C11.9969 13.8896 11.6055 14.0503 11.144 14.0503H3.85598ZM3.85598 12.394H11.144V5.2473H10.2031V6.29416C10.2031 6.52424 10.1226 6.71978 9.96162 6.88078C9.80062 7.04179 9.60507 7.1223 9.375 7.1223C9.14493 7.1223 8.94938 7.04179 8.78838 6.88078C8.62737 6.71978 8.54686 6.52424 8.54686 6.29416V5.2473H6.45314V6.29416C6.45314 6.52424 6.37263 6.71978 6.21162 6.88078C6.05062 7.04179 5.85508 7.1223 5.625 7.1223C5.39492 7.1223 5.19938 7.04179 5.03838 6.88078C4.87737 6.71978 4.79686 6.52424 4.79686 6.29416V5.2473H3.85598V12.394ZM6.46197 3.59102H8.53803C8.52037 3.31793 8.41241 3.08548 8.21415 2.89368C8.01588 2.70188 7.77755 2.60598 7.49914 2.60598C7.22073 2.60598 6.98268 2.70188 6.785 2.89368C6.58731 3.08548 6.47963 3.31793 6.46197 3.59102Z" fill="currentColor" />
                    </svg>
                  </span>
                  <span>{baseHeading}</span>
                  {showCount ? (
                    <span style={{ minWidth: "24px", height: "24px", padding: "0 8px", borderRadius: "9999px", background: `color-mix(in srgb, ${design.accentColor} 14%, #ffffff)`, color: design.accentColor, fontFamily: activeFontStack, fontSize: "12px", fontWeight: 500, display: "inline-flex", alignItems: "center", justifyContent: "center", lineHeight: "16px" }}>
                      {displayItemCount}
                    </span>
                  ) : null}
                </Tag>
              );
            return (
              <div key={widget.id} className="cartzen-preview-head" role="presentation" onClick={() => onSelectWidget?.(widget.id)} style={{ outline: boxOutline, background: cfg.headerBgColor || `color-mix(in srgb, ${design.backgroundColor || "#f8faf8"} 95%, transparent)`, cursor: "pointer" }}>
                <div style={{ padding: cfg.height === "slim" ? "12px 16px" : "16px 16px 17px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", borderBottom: cfg.bottomBorder === "none" ? "none" : `1px solid ${design.borderColor}` }}>
                  {cfg.closeButtonLocation === "left" ? closeBtn : cfg.alignment === "center" ? <span style={{ width: "36px" }} /> : null}
                  {titleEl}
                  {cfg.closeButtonLocation !== "left" ? closeBtn : cfg.alignment === "center" ? <span style={{ width: "36px" }} /> : null}
                </div>
                {cfg.announcementText ? (
                  <div style={{ padding: "8px 16px 9px", background: `color-mix(in srgb, ${design.accentColor} 14%, #ffffff)`, borderBottom: `1px solid ${design.borderColor}`, color: design.accentColor, fontSize: "12px", fontWeight: 500, lineHeight: "14px", letterSpacing: "0.6px", textTransform: "uppercase", textAlign: "center" }}>
                    {cfg.announcementText}
                  </div>
                ) : activeLines.length === 0 && emptyBannerOn && emptyBannerTxt ? (
                  <div style={{ padding: "8px 16px 9px", background: `color-mix(in srgb, ${design.accentColor} 14%, #ffffff)`, borderBottom: `1px solid ${design.borderColor}`, color: design.accentColor, fontSize: "12px", fontWeight: 500, lineHeight: "14px", letterSpacing: "0.6px", textTransform: "uppercase", textAlign: "center" }}>
                    {emptyBannerTxt}
                  </div>
                ) : null}
              </div>
            );
          }

          if (widget.widgetType === "PROGRESS_BAR" && progressEval) {
            const cfg = widget.configJson as unknown as ProgressBarWidgetConfig;
            if (activeLines.length === 0 && !cfg.showOnEmptyCart) return null;
            const barClr = cfg.barColor || design.accentColor || "#144227";
            const trkClr = cfg.trackColor || "#e6e9e7";
            const okIc = cfg.completeIconColor || barClr;
            const noIc = cfg.incompleteIconColor || "#6b7280";
            const icSize = cfg.iconSizePx ?? 34;
            return (
              <div
                key={widget.id}
                className="cartzen-preview-progress" data-progress-style={cfg.appearance}
                role="presentation"
                onClick={() => onSelectWidget?.(widget.id)}
                style={{ outline: boxOutline, margin: "16px 16px 0", padding: "17px", background: design.cardColor || "#ffffff", borderRadius: "16px", border: `1px solid ${design.borderColor}`, cursor: "pointer" }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-start", gap: "8px", marginBottom: "16px" }}>
                  <span style={{ width: "15px", height: "15px", color: okIc, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} aria-hidden="true">
                    <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
                      <path d="M5.25135 14.4423L4.00203 12.3186L1.61072 11.7921L1.84713 9.34715L0.236393 7.5L1.84713 5.65285L1.61072 3.20787L4.00203 2.68137L5.25135 0.557725L7.5 1.51697L9.74865 0.557725L10.998 2.68137L13.3893 3.20787L13.1529 5.65285L14.7636 7.5L13.1529 9.34715L13.3893 11.7921L10.998 12.3186L9.74865 14.4423L7.5 13.483L5.25135 14.4423ZM6.84375 9.8159L10.4722 6.1875L9.49117 5.19293L6.84375 7.84035L5.50883 6.51902L4.52785 7.5L6.84375 9.8159Z" fill="currentColor" />
                    </svg>
                  </span>
                  {/* The engine formats money in the runtime locale, which differs between server and browser. */}
                  <div suppressHydrationWarning style={{ fontSize: "13px", fontWeight: 600, lineHeight: "18px", color: design.headingColor }}>
                    {progressEval.statusMessage}
                  </div>
                </div>
                <div style={{ position: "relative" }}>
                  <div style={{ position: "absolute", left: 0, right: 0, top: `${icSize / 2 - 1}px`, height: "6px", borderRadius: "9999px", background: trkClr, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${progressEval.progressPercent}%`, background: barClr, borderRadius: "9999px", transition: "width 0.25s ease" }} />
                  </div>
                  <div style={{ position: "relative", zIndex: 1, display: "grid", gridTemplateColumns: `repeat(${Math.max(1, progressEval.tiers.length)}, minmax(0, 1fr))`, gap: "8px", paddingTop: "2px" }}>
                    {progressEval.tiers.map((tier) => {
                      const unlocked = progressEval.unlockedTiers.some((u) => u.id === tier.id);
                      const iconName = tier.rewardType === "FREE_GIFT" ? "gift" : tier.rewardType === "FREE_SHIPPING" ? "truck" : "tag";
                      const rawDesc = String(tier.rewardDescription ?? "").trim();
                      const normTitle = String(tier.title ?? "").trim().toLowerCase();
                      const formattedThresh = tier.thresholdType === "QUANTITY"
                        ? `${tier.thresholdValue} item${tier.thresholdValue === 1 ? "" : "s"}`
                        : formatMoneyCents(tier.thresholdValue, currencyCode);
                      const isAutoMoneyDesc =
                        tier.thresholdType !== "QUANTITY" &&
                        /^Unlock at\s+(?:\$|[^\w\s]|USD|EUR|GBP|INR|CAD|AUD)/i.test(rawDesc);
                      const isDuplicateTitle = Boolean(rawDesc && normTitle && rawDesc.toLowerCase() === normTitle);
                      const descDisplay = !rawDesc || isDuplicateTitle ? formattedThresh : isAutoMoneyDesc ? `Unlock at ${formattedThresh}` : rawDesc;
                      return (
                        <div key={tier.id} style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", padding: 0, minWidth: 0 }}>
                          <span className="cartzen-preview-progress-marker" style={{ width: `${icSize}px`, height: `${icSize}px`, borderRadius: "9999px", background: unlocked ? okIc : noIc, color: "#ffffff", display: "inline-flex", alignItems: "center", justifyContent: "center", boxShadow: "0 0 0 2px #ffffff" }}>
                            {cfg.showIcons !== false && <EditorIcon name={iconName} size={Math.round(icSize * 0.65)} />}
                          </span>
                          <span style={{ fontSize: "12px", fontWeight: 500, color: design.headingColor, marginTop: "8px", lineHeight: "14px", letterSpacing: "0.3px" }}>
                            {cfg.showEmojis ? <span style={{ fontSize: `${Math.round(icSize * 0.36)}px` }}>{tier.rewardType === "FREE_GIFT" ? "🎁 " : tier.rewardType === "FREE_SHIPPING" ? "🚚 " : "🏷️ "}</span> : null}{tier.title}
                          </span>
                          {descDisplay ? (
                            <span style={{ fontSize: "12px", fontWeight: 500, color: unlocked ? okIc : design.textColor, lineHeight: "16px" }}>
                              {descDisplay}
                            </span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          }

          if (widget.widgetType === "TRUST_BADGES" && design.drawerWidgetOrder && hasActiveLines && widget.configJson.belowCheckout !== true && widget.configJson.showTrustBar !== false) {
            return <div key={widget.id} style={{ margin: "12px 16px" }}>{renderTrustBlock(widget, "badges")}</div>;
          }

          if (widget.widgetType === "COUNTDOWN_TIMER") {
            if (!hasActiveLines) return null;
            return <div key={widget.id}>{renderAnnouncement()}</div>;
          }

          if (widget.widgetType === "CART_ITEMS") {
            const cfg = widget.configJson as unknown as CartItemsWidgetConfig;
            const upWidget = orderedWidgets.find((w) => w.widgetType === "PRODUCT_UPSELL") ?? widgets.find((w) => w.widgetType === "PRODUCT_UPSELL");
            const recCfg = (upWidget?.configJson ?? {}) as Partial<ProductUpsellWidgetConfig>;
            const rawEmpTitle = cfg.emptyCartText || "";
            const empTitle = !rawEmpTitle || /^your cart is currently empty\.?$/i.test(rawEmpTitle.trim()) ? "Your cart is empty" : rawEmpTitle;
            const rawEmpCta = cfg.emptyCartCta || (upWidget && recCfg.shopNowText) || "";
            const empCta = !rawEmpCta || /^(continue shopping|shop now)$/i.test(rawEmpCta.trim()) ? "Shop Now" : rawEmpCta;
            const empSub = cfg.emptyCartSubtext || recCfg.emptyHeaderText || "Add your favourite items to your cart.";
            const empIconClr = cfg.emptyCartIconColor || design.accentColor;
            const empBoxBg = cfg.emptyCartIconBgColor || `color-mix(in srgb, ${design.accentColor} 10%, ${design.backgroundColor})`;
            const empBadgeBg = cfg.emptyCartBadgeBgColor || "#ffffff";
            const empCtaBg = cfg.emptyCartCtaBgColor || design.buttonBgColor;
            const empCtaText = cfg.emptyCartCtaTextColor || design.buttonTextColor;
            const empCtaBorder = cfg.emptyCartCtaBorderColor || "";
            const empCtaRadius = typeof cfg.emptyCartCtaRadiusPx === "number" ? `${cfg.emptyCartCtaRadiusPx}px` : "9999px";
            const showOrbital = cfg.showEmptyOrbitalDecor !== false;
            const showEmpCta = cfg.showEmptyCta !== false;
            const empIconKey = cfg.emptyCartIcon ?? "bag";
            const renderEmptyCenterIcon = () => (
              <EmptyCartGlyph icon={empIconKey} customUrl={cfg.emptyCartCustomIconUrl} size={22} />
            );
            return (
              <div
                key={widget.id}
                role="presentation"
                onClick={() => onSelectWidget?.(widget.id)}
                style={{
                  outline: boxOutline,
                  margin: activeLines.length === 0 ? 0 : "10px 12px 0",
                  flex: activeLines.length === 0 ? 1 : undefined,
                  display: activeLines.length === 0 ? "flex" : undefined,
                  flexDirection: activeLines.length === 0 ? "column" : undefined,
                  background: activeLines.length === 0 ? design.backgroundColor : undefined,
                  cursor: "pointer",
                }}
              >
                {activeLines.length === 0 ? (
                  <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: emptySliderEligible.length ? "24px 16px 12px" : "24px 16px", textAlign: "center", background: design.backgroundColor }}>
                      <div
                        aria-hidden="true"
                        style={{
                          position: "relative",
                          // With a slider below, the spare height goes above the icon and above the slider.
                          marginTop: emptySliderEligible.length ? "auto" : undefined,
                          width: showOrbital ? "128px" : "76px",
                          height: showOrbital ? "128px" : "76px",
                          borderRadius: showOrbital ? "20px" : "9999px",
                          background: showOrbital ? empBoxBg : "transparent",
                          color: empIconClr,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                        }}
                      >
                        {showOrbital ? (
                          <svg viewBox="0 0 128 128" width="128" height="128" fill="none" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
                            <circle cx="64" cy="64" r="51.5" stroke="currentColor" strokeOpacity="0.18" />
                            <circle cx="64" cy="64" r="39.5" stroke="currentColor" strokeOpacity="0.12" />
                            <path d="M98 22v8M94 26h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                            <path d="M26 94v8M22 98h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.7" />
                            <circle cx="109" cy="59" r="3" fill="currentColor" />
                            <circle cx="86" cy="110" r="2" fill="currentColor" fillOpacity="0.5" />
                          </svg>
                        ) : null}
                        <span
                          style={{
                            position: "relative",
                            width: "56px",
                            height: "56px",
                            borderRadius: "9999px",
                            background: empBadgeBg,
                            border: `1px solid ${design.borderColor}`,
                            boxShadow: "0 1px 1px rgba(0, 0, 0, 0.05)",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: empIconClr,
                          }}
                        >
                          {renderEmptyCenterIcon()}
                        </span>
                      </div>
                      <h4 style={{ fontSize: "20px", lineHeight: "26px", fontWeight: 700, letterSpacing: "-0.15px", color: design.headingColor, margin: "24px 0 4px", maxWidth: "320px" }}>
                        {empTitle}
                      </h4>
                      <p style={{ fontSize: "14px", lineHeight: "21px", fontWeight: 400, color: design.textColor, margin: `0 auto ${showEmpCta ? "24px" : "0"}`, maxWidth: "320px" }}>
                        {empSub}
                      </p>
                      {showEmpCta ? (
                        <button
                          type="button"
                          style={{ border: empCtaBorder ? `1.5px solid ${empCtaBorder}` : 0, borderRadius: empCtaRadius, padding: "16px 32px", background: empCtaBg, color: empCtaText, fontSize: "14px", lineHeight: "18px", letterSpacing: "0.1px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "8px", boxShadow: "0 1px 1px rgba(0, 0, 0, 0.05)" }}
                          onClick={(e) => { e.stopPropagation(); setSampleCount((count) => count || 1); }}
                        >
                          <span>{empCta}</span>
                          <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
                            <path
                              d="M9.62362 8.32814H2.19971V6.67186H9.62362L6.31792 3.36617L7.5 2.19971L12.8003 7.5L7.5 12.8003L6.31792 11.6338L9.62362 8.32814Z"
                              fill="currentColor"
                            />
                          </svg>
                        </button>
                      ) : null}
                    {emptySliderEligible.length > 0 ? (() => {
                      const safeEmptyIdx = emptySlide % emptySliderEligible.length;
                      const emptyLoopItems = emptySliderEligible.length > 1
                        ? [...emptySliderEligible, emptySliderEligible[0], emptySliderEligible[1 % emptySliderEligible.length]]
                        : emptySliderEligible;
                      const emptySliderHeading = (cfg.emptyCartProductsHeading && cfg.emptyCartProductsHeading.trim())
                        || "You May Also Like";
                      return (
                        <div
                          role="presentation"
                          onClick={(e) => e.stopPropagation()}
                          onMouseEnter={() => setSliderPaused(true)}
                          onMouseLeave={() => setSliderPaused(false)}
                          style={{ width: "100%", marginTop: "auto", paddingTop: "20px", textAlign: "left" }}
                        >
                          <div style={{ padding: "4px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "8px" }}>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                              <span style={{ color: design.accentColor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} aria-hidden="true">
                                <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
                                  <path d="M11.8927 5.88113L11.0231 3.98574L9.1277 3.125L11.0231 2.26426L11.8927 0.368873L12.7534 2.26426L14.6488 3.125L12.7534 3.98574L11.8927 5.88113ZM11.8927 14.6311L11.0231 12.7357L9.1277 11.875L11.0231 11.0143L11.8927 9.11887L12.7534 11.0143L14.6488 11.875L12.7534 12.7357L11.8927 14.6311ZM5.67799 12.8268L4.00951 9.16848L0.351209 7.5L4.00951 5.83152L5.67799 2.17322L7.34648 5.83152L11.0048 7.5L7.34648 9.16848L5.67799 12.8268ZM5.67799 9.46875L6.30299 8.125L7.64674 7.5L6.30299 6.875L5.67799 5.53125L5.05299 6.875L3.70924 7.5L5.05299 8.125L5.67799 9.46875Z" fill="currentColor" />
                                </svg>
                              </span>
                              <span style={{ fontFamily: activeFontStack, fontSize: "15px", fontWeight: 600, lineHeight: "20px", color: design.headingColor }}>
                                {emptySliderHeading}
                              </span>
                            </div>
                            {emptySliderEligible.length > 1 ? (
                              <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                                <button
                                  type="button"
                                  aria-label="Previous product"
                                  onClick={() => setEmptySlide((prev) => (prev - 1 + emptySliderEligible.length) % emptySliderEligible.length)}
                                  style={{ width: "28px", height: "28px", borderRadius: "9999px", border: `1px solid ${design.borderColor}`, background: design.cardColor || "#ffffff", color: design.headingColor, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0, cursor: "pointer" }}
                                >
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                                    <path d="m15 18-6-6 6-6" />
                                  </svg>
                                </button>
                                <button
                                  type="button"
                                  aria-label="Next product"
                                  onClick={() => setEmptySlide((prev) => (prev + 1) % emptySliderEligible.length)}
                                  style={{ width: "28px", height: "28px", borderRadius: "9999px", border: `1px solid ${design.borderColor}`, background: design.cardColor || "#ffffff", color: design.headingColor, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0, cursor: "pointer" }}
                                >
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                                    <path d="m9 18 6-6-6-6" />
                                  </svg>
                                </button>
                              </div>
                            ) : null}
                          </div>
                          <div style={{ overflow: "hidden", marginRight: "-16px" }}>
                            <div
                              style={{
                                display: "flex",
                                transform: emptySliderEligible.length <= 1 ? "translateX(0)" : `translateX(-${safeEmptyIdx * 248}px)`,
                                transition: "transform 0.35s ease",
                              }}
                            >
                              {emptyLoopItems.map((prod, idx) => (
                                <div
                                  key={`${prod.shopifyProductId}-${idx}`}
                                  style={{ flex: emptySliderEligible.length <= 1 ? "0 0 100%" : "0 0 248px", minWidth: emptySliderEligible.length <= 1 ? "100%" : "248px", paddingRight: emptySliderEligible.length <= 1 ? 0 : "8px", boxSizing: "border-box" }}
                                >
                                  {renderSliderProductCard(prod, { fullWidth: emptySliderEligible.length <= 1 })}
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })() : null}
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: `${cfg.itemSpacingPx ?? 8}px`, padding: "6px 4px 0" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", padding: "0 4px", fontSize: "12px", fontWeight: 500, lineHeight: "14px", letterSpacing: "0.6px", textTransform: "uppercase", color: design.textColor }}>
                      <span>{cfg.itemsHeadingText || "IN YOUR CART"}</span>
                      <span style={{ fontSize: "12px", fontWeight: 500, lineHeight: "16px", letterSpacing: 0, textTransform: "none", color: design.textColor }}>
                        {displayItemCount} {displayItemCount === 1 ? "item" : "items"}
                      </span>
                    </div>
                    {displayLines.map((line) => {
                      const quantity = cfg.showUnitPrice ? 1 : line.quantity;
                      const lineFin = line.priceCents * quantity;
                      const lineOrig = (line.compareAtPriceCents ?? line.priceCents) * quantity;
                      const isGift = line.priceCents === 0;
                      const variants = storeProducts.find((product) => product.shopifyProductId === line.productId)?.variants ?? [];
                      const changeable = !isGift && cfg.allowVariantChange !== false && variants.length > 1 && variants.some((variant) => variant.id === line.variantId);

                      return (
                        <div key={`${line.variantId}-${isGift ? "gift" : "item"}`} style={{ display: "grid", gridTemplateColumns: `${cfg.imageSizePx ?? 80}px minmax(0, 1fr)`, gap: "16px", padding: "17px", background: design.cardColor || "#ffffff", borderRadius: "16px", border: `1px solid ${design.borderColor}` }}>
                          <div style={{ width: `${cfg.imageSizePx ?? 80}px`, height: cfg.imageSizePx ? `${cfg.imageSizePx}px` : "96px", borderRadius: "12px", background: "#f2f4f2", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", fontSize: "10px", fontWeight: 700, color: "#6b7280" }}>
                            {line.imageUrl ? <img src={line.imageUrl} alt={line.title} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : "IMG"}
                          </div>
                          <div style={{ minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "8px" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
                              <div style={{ minWidth: 0 }}>
                                <strong style={{ fontSize: "15px", fontWeight: 600, color: cfg.itemTextColor || design.headingColor, display: "block", lineHeight: "20px" }}>{line.title}</strong>
                                {changeable ? (
                                  <select className="cartzen-preview-variant" aria-label={`Variant for ${line.title}`} value={line.variantId}
                                    onClick={(event) => event.stopPropagation()}
                                    onChange={(event) => {
                                      const variant = variants.find((entry) => entry.id === event.target.value);
                                      if (!variant) return;
                                      setSimLines((previous) => {
                                        const duplicate = previous.find((entry) => entry.variantId === variant.id);
                                        if (duplicate) return previous
                                          .filter((entry) => entry.variantId !== line.variantId)
                                          .map((entry) => entry.variantId === variant.id ? { ...entry, quantity: entry.quantity + line.quantity } : entry);
                                        return previous.map((entry) => entry.variantId === line.variantId ? {
                                          ...entry,
                                          variantId: variant.id,
                                          variantTitle: variant.title,
                                          priceCents: variant.priceCents,
                                          compareAtPriceCents: variant.compareAtPriceCents,
                                          imageUrl: variant.imageUrl || entry.imageUrl,
                                        } : entry);
                                      });
                                    }}>
                                    {variants.map((variant) => <option key={variant.id} value={variant.id}>{variant.title}</option>)}
                                  </select>
                                ) : line.variantTitle || isGift ? (
                                  <span style={{ display: "inline-flex", alignItems: "center", marginTop: "4px", padding: "4px 8px", borderRadius: "9999px", background: "#f2f4f2", fontSize: "12px", fontWeight: 500, lineHeight: "14px", letterSpacing: "0.3px", color: cfg.itemSecondaryColor || design.textColor }}>
                                    {line.variantTitle || cfg.complimentaryLabel || "Complimentary"}
                                  </span>
                                ) : null}
                              </div>
                              <div style={{ textAlign: "right", flexShrink: 0 }}>
                                {isGift ? (
                                  <>
                                    <div style={{ fontSize: "12px", fontWeight: 600, color: design.savingsTextColor ?? "#144227" }}>{cfg.freeLabel || "Free"}</div>
                                    {lineOrig > 0 ? (
                                      <div style={{ fontSize: "12px", textDecoration: "line-through", color: cfg.itemSecondaryColor || design.textColor }}>
                                        {formatMoneyCents(lineOrig, currencyCode)}
                                      </div>
                                    ) : null}
                                  </>
                                ) : (
                                  <>
                                    <div style={{ fontSize: "14px", fontWeight: 600, lineHeight: "18px", color: cfg.itemTextColor || design.headingColor }}>
                                      {formatMoneyCents(lineFin, currencyCode)}
                                    </div>
                                    {cfg.showCompareAtPrice !== false && design.showStrikethroughPrices !== false && lineOrig > lineFin ? (
                                      <div style={{ fontSize: "12px", textDecoration: "line-through", color: cfg.itemSecondaryColor || design.textColor }}>
                                        {formatMoneyCents(lineOrig, currencyCode)}
                                      </div>
                                    ) : null}
                                  </>
                                )}
                              </div>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", paddingTop: "4px" }}>
                              {isGift ? (
                                <span style={{ marginLeft: "auto", padding: "3px 10px", borderRadius: "9999px", background: `color-mix(in srgb, ${design.accentColor} 14%, #ffffff)`, color: design.accentColor, fontSize: "11px", fontWeight: 600 }}>
                                  Complimentary
                                </span>
                              ) : (
                                <>
                                  {cfg.showQuantitySelector !== false ? <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", border: 0, borderRadius: "9999px", padding: "4px", background: "#f2f4f2" }}>
                                    <button type="button" onClick={(e) => { e.stopPropagation(); updateLineQty(line.variantId, -1); }} style={{ width: "28px", height: "28px", border: 0, borderRadius: "9999px", background: "transparent", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", color: cfg.itemTextColor || design.headingColor }}>
                                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M2.91667 7.58333V6.41667H11.0833V7.58333H2.91667Z" fill="currentColor" /></svg>
                                    </button>
                                    <span style={{ minWidth: "16px", padding: "0 4px", textAlign: "center", fontSize: "12px", fontWeight: 500, lineHeight: "16px", color: cfg.itemTextColor || design.headingColor }}>{line.quantity}</span>
                                    <button type="button" onClick={(e) => { e.stopPropagation(); updateLineQty(line.variantId, 1); }} style={{ width: "28px", height: "28px", border: 0, borderRadius: "9999px", background: "transparent", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", color: cfg.itemTextColor || design.headingColor }}>
                                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M6.41667 7.58333H2.91667V6.41667H6.41667V2.91667H7.58333V6.41667H11.0833V7.58333H7.58333V11.0833H6.41667V7.58333Z" fill="currentColor" /></svg>
                                    </button>
                                  </div> : null}
                                  <button
                                    type="button"
                                    title="Remove item"
                                    aria-label={`Remove ${line.title}`}
                                    onClick={(e) => { e.stopPropagation(); updateLineQty(line.variantId, -line.quantity); }}
                                    style={{ border: 0, background: "transparent", color: cfg.itemSecondaryColor || design.textColor, width: "40px", height: "40px", borderRadius: "9999px", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
                                  >
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                                      <path d="M7 21C6.45 21 5.97917 20.8042 5.5875 20.4125C5.19583 20.0208 5 19.55 5 19V6H4V4H9V3H15V4H20V6H19V19C19 19.55 18.8042 20.0208 18.4125 20.4125C18.0208 20.8042 17.55 21 17 21H7ZM17 6H7V19H17V6ZM9 17H11V8H9V17ZM13 17H15V8H13V17Z" fill="currentColor" />
                                    </svg>
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {renderOrderNote("below_items")}
              </div>
            );
          }

          if (widget.widgetType === "PRODUCT_UPSELL") {
            const cfg = widget.configJson as unknown as ProductUpsellWidgetConfig;
            const isManual = cfg.sourceMode === "manual";
            const allowEmpty = isManual && Boolean(cfg.showInEmptyCart);
            if (!hasActiveLines && (emptySliderEligible.length > 0 || !allowEmpty)) return null;
            const eligible = upsellEligible;
            const isSlider = upsellIsSlider;
            const safeIdx = eligible.length > 0 ? upsellSlide % eligible.length : 0;

            const renderUpsellCard = (prod: CartUpsellProductSpec, fullWidth = false, isGridCard = false) =>
              renderSliderProductCard(prod, {
                fullWidth,
                isGridCard,
                colors: cfg.colors,
                showSavingsBadge: cfg.showSavingsBadge !== false,
                ctaLabel: cfg.ctaLabel || "+ Add",
              });

            const loopItems = isSlider && eligible.length > 1 ? [...eligible, eligible[0], eligible[1 % eligible.length]] : eligible;
            const upHeadingText = cfg.heading && cfg.heading.trim() ? cfg.heading : "You May Also Like";
            const headingFont = activeFontStack;

            return (
              <div
                key={widget.id}
                role="presentation"
                onClick={() => onSelectWidget?.(widget.id)}
                onMouseEnter={() => setSliderPaused(true)}
                onMouseLeave={() => setSliderPaused(false)}
                style={{ outline: boxOutline, margin: !hasActiveLines ? "0 16px 16px" : "16px 16px 0", padding: 0, background: "transparent", cursor: "pointer" }}
              >
                <div style={{ padding: "4px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                  <button
                    type="button"
                    aria-expanded={upsellOpen}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectWidget?.(widget.id);
                      setUpsellOpen((v) => !v);
                    }}
                    style={{ flex: 1, minWidth: 0, border: 0, background: "transparent", padding: 0, borderRadius: "12px", display: "flex", alignItems: "center", gap: "8px", cursor: "pointer", textAlign: cfg.titleAlignment || "left", justifyContent: cfg.titleAlignment }}
                  >
                    <span style={{ color: design.accentColor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} aria-hidden="true">
                      <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
                        <path d="M11.8927 5.88113L11.0231 3.98574L9.1277 3.125L11.0231 2.26426L11.8927 0.368873L12.7534 2.26426L14.6488 3.125L12.7534 3.98574L11.8927 5.88113ZM11.8927 14.6311L11.0231 12.7357L9.1277 11.875L11.0231 11.0143L11.8927 9.11887L12.7534 11.0143L14.6488 11.875L12.7534 12.7357L11.8927 14.6311ZM5.67799 12.8268L4.00951 9.16848L0.351209 7.5L4.00951 5.83152L5.67799 2.17322L7.34648 5.83152L11.0048 7.5L7.34648 9.16848L5.67799 12.8268ZM5.67799 9.46875L6.30299 8.125L7.64674 7.5L6.30299 6.875L5.67799 5.53125L5.05299 6.875L3.70924 7.5L5.05299 8.125L5.67799 9.46875Z" fill="currentColor" />
                      </svg>
                    </span>
                    <span style={{ fontFamily: headingFont, fontSize: cfg.titleSizePx ?? 16, fontWeight: 600, lineHeight: "22px", color: cfg.colors?.titleColor || design.headingColor }}>
                      {upHeadingText}
                    </span>
                  </button>
                  {isSlider && eligible.length > 1 ? (
                    <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexShrink: 0 }} onClick={(e) => e.stopPropagation()} role="presentation">
                      {upsellOpen ? (
                        <button
                          type="button"
                          aria-label="Previous recommendation"
                          onClick={() => setUpsellSlide((prev) => (prev - 1 + eligible.length) % eligible.length)}
                          style={{ width: "28px", height: "28px", borderRadius: "9999px", border: `1px solid ${design.borderColor}`, background: design.cardColor || "#ffffff", color: cfg.colors?.arrowsColor || design.headingColor, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0, cursor: "pointer" }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                            <path d="m15 18-6-6 6-6" />
                          </svg>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        aria-label={upsellOpen ? "Next recommendation" : "Expand recommendations"}
                        onClick={() => {
                          if (!upsellOpen) {
                            setUpsellOpen(true);
                            return;
                          }
                          setUpsellSlide((prev) => (prev + 1) % eligible.length);
                        }}
                        style={{ width: "28px", height: "28px", borderRadius: "9999px", border: `1px solid ${design.borderColor}`, background: design.cardColor || "#ffffff", color: cfg.colors?.arrowsColor || design.headingColor, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0, cursor: "pointer" }}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          style={{ transform: upsellOpen ? "rotate(0deg)" : "rotate(90deg)", transition: "transform 0.2s ease" }}
                          aria-hidden="true"
                        >
                          <path d="m9 18 6-6-6-6" />
                        </svg>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-expanded={upsellOpen}
                      aria-label="Toggle recommendations"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectWidget?.(widget.id);
                        setUpsellOpen((v) => !v);
                      }}
                      style={{ width: "20px", height: "20px", border: 0, background: "transparent", color: design.textColor, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0, cursor: "pointer", flexShrink: 0 }}
                    >
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 15 15"
                        fill="none"
                        style={{ transform: upsellOpen ? "rotate(0deg)" : "rotate(180deg)", transition: "transform 0.2s ease" }}
                        aria-hidden="true"
                      >
                        <path d="M4.625 9.88317L3.46738 8.72554L7.5 4.69292L11.5326 8.72554L10.375 9.88317L7.5 7.00817L4.625 9.88317Z" fill="currentColor" />
                      </svg>
                    </button>
                  )}
                </div>
                {upsellOpen ? (
                  <div style={{ paddingTop: "8px" }}>
                    {eligible.length === 0 ? (
                      <div style={{ fontSize: "11.5px", color: "#6b7280", paddingBottom: "4px" }}>
                        {isManual ? "Select products in the inspector to preview here." : "Select upsell products to preview here."}
                      </div>
                    ) : isSlider ? (
                      <div style={{ overflow: "hidden", marginRight: "-16px" }}>
                        <div style={{ display: "flex", transform: eligible.length <= 1 ? "translateX(0px)" : `translateX(-${safeIdx * 248}px)`, transition: "transform 0.35s ease" }}>
                          {loopItems.map((prod, idx) => (
                            <div key={`${prod.shopifyProductId}-${idx}`} style={{ flex: eligible.length <= 1 ? "0 0 100%" : "0 0 248px", minWidth: eligible.length <= 1 ? "100%" : "248px", paddingRight: eligible.length <= 1 ? 0 : "8px", boxSizing: "border-box" }}>
                              {renderUpsellCard(prod, eligible.length <= 1)}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div style={cfg.layout === "grid" ? { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px" } : { display: "flex", flexDirection: "column", gap: "8px" }}>
                        {eligible.map((prod) => (
                          <div key={prod.shopifyProductId}>{renderUpsellCard(prod, true, cfg.layout === "grid")}</div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            );
          }

          if (widget.widgetType === "CHECKOUT_ADDONS") {
            if (!hasActiveLines) return null;
            const cfg = widget.configJson as unknown as CheckoutAddonsWidgetConfig;
            if (!(SUBSCRIPTIONS_AVAILABLE && cfg.enableSubscriptionUpgrade) && !cfg.enableProductAddon && !cfg.enableTermsCheckbox) return null;
            const renderSwitch = (checked: boolean, disabled: boolean, onChange: (val: boolean) => void) => (
              <span style={{ position: "relative", display: "inline-flex", alignItems: "center", flexShrink: 0 }}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={(e) => onChange(e.target.checked)}
                  style={{ position: "absolute", inset: 0, opacity: 0, margin: 0, cursor: disabled ? "not-allowed" : "pointer", zIndex: 2 }}
                />
                <span
                  aria-hidden="true"
                  style={{
                    width: "40px",
                    height: "22px",
                    borderRadius: "9999px",
                    background: checked ? design.accentColor : "#dfe4de",
                    padding: "2px",
                    boxSizing: "border-box",
                    display: "inline-flex",
                    alignItems: "center",
                    transition: "background 0.2s ease",
                    opacity: disabled ? 0.55 : 1,
                  }}
                >
                  <span
                    style={{
                      width: "18px",
                      height: "18px",
                      borderRadius: "9999px",
                      background: "#ffffff",
                      boxShadow: "0 1px 3px rgba(0, 0, 0, 0.18)",
                      transform: checked ? "translateX(18px)" : "translateX(0)",
                      transition: "transform 0.2s ease",
                    }}
                  />
                </span>
              </span>
            );
            const boltIcon = (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
              </svg>
            );
            return (
              <div key={widget.id} role="presentation" onClick={() => onSelectWidget?.(widget.id)} style={{ outline: boxOutline, margin: "16px 16px 0", display: "flex", flexDirection: "column", gap: "8px", cursor: "pointer" }}>
                <div role="presentation" onClick={(e) => e.stopPropagation()} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {SUBSCRIPTIONS_AVAILABLE && cfg.enableSubscriptionUpgrade ? (
                    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", background: design.cardColor || "#ffffff", border: `1px solid ${design.borderColor}`, padding: "12px 14px", borderRadius: "16px", cursor: "pointer" }}>
                      <span style={{ width: "36px", height: "36px", borderRadius: "10px", background: `color-mix(in srgb, ${design.accentColor} 10%, #ffffff)`, color: design.accentColor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} aria-hidden="true">
                        {boltIcon}
                      </span>
                      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                          <span style={{ fontSize: "13px", fontWeight: 600, lineHeight: "18px", color: design.headingColor }}>
                            {(cfg.subscriptionLabel || "Upgrade to {{selling_plan_group_name}}").replace(/\{\{selling_plan_group_name\}\}/g, `Subscribe & Save ${cfg.subscriptionDiscountPct ?? 20}%`)}
                          </span>
                          <span style={{ display: "inline-flex", alignItems: "center", padding: "1px 7px", borderRadius: "9999px", background: `color-mix(in srgb, ${design.accentColor} 12%, #ffffff)`, color: design.accentColor, fontSize: "11.5px", fontWeight: 600, lineHeight: "16px" }}>
                            Save {cfg.subscriptionDiscountPct ?? 20}%
                          </span>
                        </span>
                        <span style={{ fontSize: "11.5px", lineHeight: "15px", color: design.textColor }}>Flexible recurring delivery</span>
                      </span>
                      {renderSwitch(subscribeOn, Boolean(subscribeOn && cfg.preventDowngrades), setSubscribeOn)}
                    </label>
                  ) : null}
                  {cfg.enableProductAddon && hasActiveLines ? (
                    <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", background: design.cardColor || "#ffffff", border: `1px solid ${design.borderColor}`, padding: "12px 14px", borderRadius: "16px", cursor: "pointer" }}>
                      <span style={{ width: "36px", height: "36px", borderRadius: "10px", background: `color-mix(in srgb, ${design.accentColor} 10%, #ffffff)`, color: design.accentColor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} aria-hidden="true">
                        {boltIcon}
                      </span>
                      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                          <span style={{ fontSize: "13px", fontWeight: 600, lineHeight: "18px", color: design.headingColor }}>
                            {cfg.productAddonTitle || "Priority Handling"}
                          </span>
                          <span style={{ display: "inline-flex", alignItems: "center", padding: "1px 7px", borderRadius: "9999px", background: `color-mix(in srgb, ${design.accentColor} 12%, #ffffff)`, color: design.accentColor, fontSize: "11.5px", fontWeight: 600, lineHeight: "16px" }}>
                            +{formatMoneyCents(cfg.productAddonPriceCents ?? 499, currencyCode)}
                          </span>
                        </span>
                        <span style={{ fontSize: "11.5px", lineHeight: "15px", color: design.textColor }}>{cfg.productAddonSubtitle || "Expedited dispatch & insured care"}</span>
                      </span>
                      {renderSwitch(addonOn, false, setAddonOn)}
                    </label>
                  ) : null}
                  {cfg.enableTermsCheckbox ? (
                    <label className="icart-check" style={{ fontSize: "11.5px", padding: "10px 12px", borderRadius: "12px", border: `1px solid ${design.borderColor}`, background: design.cardColor || "#ffffff" }}>
                      <input type="checkbox" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} />
                      <span>{cfg.termsLabel || "I agree to terms & conditions"}</span>
                    </label>
                  ) : null}
                </div>
              </div>
            );
          }

          if (widget.widgetType === "DISCOUNT_BOX") {
            if (!hasActiveLines) return null;
            const cfg = widget.configJson as unknown as DiscountBoxWidgetConfig;
            const isDiscExpanded = Boolean(discOpen || appliedCode);
            return (
              <div key={widget.id} role="presentation" onClick={() => onSelectWidget?.(widget.id)} style={{ outline: boxOutline, margin: "16px 16px 0", padding: "16px", background: design.cardColor || "#ffffff", borderRadius: "16px", border: `1px solid ${design.borderColor}`, display: "flex", flexDirection: "column", gap: "8px", overflow: "hidden", cursor: "pointer" }}>
                <button
                  type="button"
                  aria-expanded={isDiscExpanded}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectWidget?.(widget.id);
                    setDiscOpen((v) => !v);
                  }}
                  style={{ width: "100%", border: 0, borderRadius: "12px", background: "transparent", padding: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", cursor: "pointer", textAlign: "left" }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "13px", lineHeight: "18px", fontWeight: 600, color: design.headingColor }}>
                    <span style={{ color: design.accentColor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
                        <path d="M13.5693 9.18004L9.18004 13.5693C9.01803 13.7296 8.83577 13.8499 8.63326 13.93C8.43074 14.0102 8.22487 14.0503 8.01562 14.0503C7.80638 14.0503 7.60051 14.0102 7.39799 13.93C7.19548 13.8499 7.01322 13.7296 6.85121 13.5693L1.43274 8.15083C1.28282 8.00092 1.16484 7.82578 1.07879 7.62541C0.992739 7.42504 0.949713 7.2143 0.949713 6.99321V2.59715C0.949713 2.14411 1.11102 1.75627 1.43365 1.43365C1.75627 1.11102 2.14411 0.949713 2.59715 0.949713H6.99321C7.21107 0.949713 7.42213 0.992399 7.62638 1.07777C7.83063 1.16314 8.00771 1.28373 8.15762 1.43953L13.5693 6.84917C13.7355 7.01539 13.8576 7.20017 13.9355 7.40352C14.0134 7.60688 14.0523 7.81288 14.0523 8.02152C14.0523 8.23016 14.0134 8.43533 13.9355 8.63702C13.8576 8.83871 13.7355 9.01971 13.5693 9.18004ZM8.01562 12.394L12.3872 8.02242L6.96875 2.60598H2.60598V6.97758L8.01562 12.394ZM4.14978 5.07066C4.405 5.07066 4.62229 4.98133 4.80163 4.80267C4.98098 4.62402 5.07066 4.40708 5.07066 4.15186C5.07066 3.89664 4.98133 3.67935 4.80267 3.50001C4.62402 3.32066 4.40708 3.23098 4.15186 3.23098C3.89664 3.23098 3.67935 3.32031 3.50001 3.49897C3.32066 3.67762 3.23098 3.89456 3.23098 4.14978C3.23098 4.405 3.32031 4.62229 3.49897 4.80163C3.67762 4.98098 3.89456 5.07066 4.14978 5.07066Z" fill="currentColor" />
                      </svg>
                    </span>
                    <span>{cfg.headingText || "Add a discount code"}</span>
                  </span>
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 15 15"
                    fill="none"
                    style={{ color: design.textColor, transform: isDiscExpanded ? "rotate(0deg)" : "rotate(180deg)", transition: "transform 0.2s ease", flexShrink: 0 }}
                    aria-hidden="true"
                  >
                    <path d="M4.625 9.88317L3.46738 8.72554L7.5 4.69292L11.5326 8.72554L10.375 9.88317L7.5 7.00817L4.625 9.88317Z" fill="currentColor" />
                  </svg>
                </button>
                {isDiscExpanded ? (
                  <div role="presentation" style={{ padding: 0 }} onClick={(e) => e.stopPropagation()}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <input type="text" style={{ flex: 1, minWidth: 0, borderRadius: "12px", border: "1px solid rgba(193, 201, 192, 0.6)", padding: "9px 16px", outline: "none", fontSize: "12px", lineHeight: "16px", color: design.textColor, background: "#f2f4f2" }} value={discountCode} placeholder={cfg.placeholder || "Enter promo / discount code"} onChange={(e) => setDiscountCode(e.target.value)} />
                      <button type="button" onClick={() => setAppliedCode(discountCode.trim() || null)} style={{ border: 0, borderRadius: "12px", padding: "9px 16px", background: design.accentColor, color: design.buttonTextColor, fontSize: "12px", lineHeight: "16px", letterSpacing: "0.2px", fontWeight: 600, cursor: "pointer", flexShrink: 0 }}>
                        {cfg.applyButtonText || "Apply"}
                      </button>
                    </div>
                    {appliedCode ? (
                      <div
                        style={{
                          fontSize: "11px",
                          color:
                            triggeredEval.matchedCodeRule && !triggeredEval.matchedCodeUnlocked
                              ? "#b45309"
                              : (design.savingsTextColor ?? design.accentColor),
                          marginTop: "6px",
                        }}
                      >
                        {triggeredEval.matchedCodeRule ? (
                          triggeredEval.matchedCodeUnlocked ? (
                            <>
                              Code <strong>{appliedCode}</strong> applied
                              {triggeredEval.matchedCodeAmountCents > 0
                                ? ` (-${formatMoneyCents(triggeredEval.matchedCodeAmountCents, currencyCode)})`
                                : ""}
                            </>
                          ) : (
                            <>
                              Add <strong>{formatMoneyCents(triggeredEval.shortfallCents, currencyCode)}</strong> more to unlock{" "}
                              <strong>{appliedCode}</strong> (min {formatMoneyCents(triggeredEval.matchedCodeRule.triggerMinCents, currencyCode)})
                            </>
                          )
                        ) : (
                          <>
                            Code <strong>{appliedCode}</strong> ready
                          </>
                        )}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          }

          if (widget.widgetType === "TRUST_BADGES") return null;

          if (widget.widgetType === "CHECKOUT_BUTTON") {
            if (!hasActiveLines) return null;
            const cfg = widget.configJson as unknown as CheckoutButtonWidgetConfig;
            const preTotalCents = estimatedTotalCents + totalSavingsCents;
            const combinedBreakdown = [
              ...(progressEval?.discountBreakdown ?? []),
              ...triggeredEval.appliedItems.map((it) => ({
                id: it.id,
                title: it.title,
                amountCents: it.amountCents,
              })),
            ];
            const showUnmatchedCodeRow = Boolean(appliedCode && !triggeredEval.matchedCodeRule);
            const showDiscountRows = design.showDiscountRows !== false;
            const hasSummaryRows = Boolean(
              (showDiscountRows && (combinedBreakdown.length || showUnmatchedCodeRow || tierDiscountCents > 0)) ||
                hasFreeShipping ||
                productAddonCents > 0,
            );
            const headingFont = activeFontStack;
            return (
              <div key={widget.id} className="cartzen-preview-checkout">
                {topTrust.length ? (
                  <div style={{ margin: "16px 16px 0", display: "flex", flexDirection: "column", gap: "12px" }}>
                    {topTrust.map((widget) => renderTrustBlock(widget, design.drawerWidgetOrder || widget.configJson.belowCheckout === true ? "payments" : undefined))}
                  </div>
                ) : null}
                <div className="cartzen-preview-footer" style={{ marginTop: "16px", background: design.footerBgColor ?? design.cardColor, borderTop: `1px solid ${design.borderColor}`, boxShadow: "0 -1px 4px rgba(0, 0, 0, 0.04)" }}>
                <div role="presentation" onClick={() => onSelectWidget?.(widget.id)} style={{ outline: boxOutline, padding: "17px 16px 24px", display: "flex", flexDirection: "column", gap: `${design.footerSpacingPx ?? 8}px`, cursor: "pointer" }}>
                  {renderOrderNote("top_footer")}
                  {hasSummaryRows ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      {showDiscountRows && (combinedBreakdown.length ? (
                        <>
                          {combinedBreakdown.map((item) => (
                            <div key={item.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", fontSize: "12px", lineHeight: "18px", color: design.footerTextColor ?? design.textColor }}>
                              <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", minWidth: 0, flex: 1 }}>
                                <span style={{ color: design.savingsTextColor ?? "#144227", display: "inline-flex", flexShrink: 0 }}>
                                  <EditorIcon name="tag" size={14} />
                                </span>
                                <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                  {item.title}
                                </span>
                              </span>
                              <span style={{ color: design.savingsTextColor ?? "#144227", fontWeight: 500, flexShrink: 0 }}>
                                -{formatMoneyCents(item.amountCents, currencyCode)}
                              </span>
                            </div>
                          ))}
                          {showUnmatchedCodeRow ? (
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", fontSize: "12px", lineHeight: "18px", color: design.footerTextColor ?? design.textColor }}>
                              <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", minWidth: 0, flex: 1 }}>
                                <span style={{ color: design.savingsTextColor ?? "#144227", display: "inline-flex", flexShrink: 0 }}>
                                  <EditorIcon name="tag" size={14} />
                                </span>
                                <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                  {appliedCode}
                                </span>
                              </span>
                              <span style={{ color: design.savingsTextColor ?? "#144227", fontWeight: 500, flexShrink: 0 }}>
                                Code ready
                              </span>
                            </div>
                          ) : null}
                        </>
                      ) : showUnmatchedCodeRow || tierDiscountCents > 0 ? (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", fontSize: "12px", lineHeight: "18px", color: design.footerTextColor ?? design.textColor }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", minWidth: 0, flex: 1 }}>
                            <span style={{ color: design.savingsTextColor ?? "#144227", display: "inline-flex", flexShrink: 0 }}>
                              <EditorIcon name="tag" size={14} />
                            </span>
                            <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                              {appliedCode || "Cart discount"}
                            </span>
                          </span>
                          <span style={{ color: design.savingsTextColor ?? "#144227", fontWeight: 500, flexShrink: 0 }}>
                            -{formatMoneyCents(tierDiscountCents, currencyCode)}
                          </span>
                        </div>
                      ) : null)}
                      {hasFreeShipping ? (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px", lineHeight: "18px", color: design.footerTextColor ?? design.textColor }}>
                          <span>{cfg.shippingLabel || "Shipping"}</span>
                          <span style={{ color: design.savingsTextColor ?? "#144227", fontWeight: 600, letterSpacing: "0.2px" }}>{cfg.freeLabel || "Free"}</span>
                        </div>
                      ) : null}
                      {productAddonCents > 0 ? (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px", lineHeight: "18px", color: design.footerTextColor ?? design.textColor }}>
                          <span>{addonsCfg.productAddonTitle || "Priority Handling"}</span>
                          <span style={{ color: design.footerTextColor ?? design.headingColor, fontWeight: 600 }}>+{formatMoneyCents(productAddonCents, currencyCode)}</span>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {design.enableSubtotalLine !== false ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px", borderTop: hasSummaryRows ? `1px solid ${design.borderColor}` : "none", paddingTop: hasSummaryRows ? "9px" : 0 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "12px" }}>
                        <strong style={{ fontFamily: headingFont, fontSize: "16px", fontWeight: 600, color: design.footerTextColor ?? design.headingColor, lineHeight: "22px" }}>{cfg.subtotalLabel || "Subtotal"}</strong>
                        <div style={{ display: "flex", alignItems: "baseline", gap: "8px", flexShrink: 0 }}>
                          {totalSavingsCents > 0 && design.showStrikethroughPrices !== false ? (
                            <span style={{ fontSize: "12px", fontWeight: 500, textDecoration: "line-through", color: design.footerTextColor ?? design.textColor, lineHeight: "16px" }}>
                              {formatMoneyCents(preTotalCents, currencyCode)}
                            </span>
                          ) : null}
                          <strong style={{ fontSize: "20px", fontWeight: 700, letterSpacing: "-0.3px", color: design.footerTextColor ?? design.headingColor, lineHeight: "24px" }}>
                            {formatMoneyCents(estimatedTotalCents, currencyCode)}
                          </strong>
                        </div>
                      </div>
                      <div style={{ fontSize: "12px", color: design.footerTextColor ?? design.textColor, lineHeight: "18px" }}>
                        {cfg.shippingTaxesNote || "Shipping and taxes calculated at checkout."}
                      </div>
                    </div>
                  ) : null}
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px", paddingTop: "4px" }}>
                    <button
                      type="button"
                      disabled={Boolean(addonsWidget && addonsCfg.enableTermsCheckbox && !termsAccepted)}
                      style={{ width: "100%", border: 0, borderRadius: "9999px", padding: "16px 24px", background: design.buttonBgColor, color: design.buttonTextColor, fontSize: "14px", lineHeight: "18px", fontWeight: 600, letterSpacing: "0.1px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", boxShadow: "0 1px 1px rgba(0, 0, 0, 0.05)" }}
                    >
                      <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
                        <path d="M3.85598 14.0238C3.40051 14.0238 3.0106 13.8616 2.68624 13.5373C2.36189 13.2129 2.19971 12.823 2.19971 12.3675V6.32949C2.19971 5.87401 2.36189 5.4841 2.68624 5.15975C3.0106 4.83539 3.40051 4.67322 3.85598 4.67322H4.24252V3.67934C4.24252 2.76766 4.55898 1.99241 5.19191 1.35359C5.82484 0.714776 6.5942 0.395369 7.5 0.395369C8.4058 0.395369 9.17516 0.714776 9.80809 1.35359C10.441 1.99241 10.7575 2.76766 10.7575 3.67934V4.67322H11.144C11.5995 4.67322 11.9894 4.83539 12.3138 5.15975C12.6381 5.4841 12.8003 5.87401 12.8003 6.32949V12.3675C12.8003 12.823 12.6381 13.2129 12.3138 13.5373C11.9894 13.8616 11.5995 14.0238 11.144 14.0238H3.85598ZM3.85598 12.3675H11.144V6.32949H3.85598V12.3675ZM7.5 10.5985C7.84375 10.5985 8.13802 10.4761 8.38281 10.2313C8.6276 9.98652 8.75 9.69225 8.75 9.3485C8.75 9.00475 8.6276 8.71048 8.38281 8.46569C8.13802 8.2209 7.84375 8.0985 7.5 8.0985C7.15625 8.0985 6.86198 8.2209 6.61719 8.46569C6.3724 8.71048 6.25 9.00475 6.25 9.3485C6.25 9.69225 6.3724 9.98652 6.61719 10.2313C6.86198 10.4761 7.15625 10.5985 7.5 10.5985ZM5.89879 4.67322H9.10121V3.67934C9.10121 3.2272 8.94689 2.84288 8.63824 2.52639C8.32959 2.20989 7.95018 2.05164 7.5 2.05164C7.04982 2.05164 6.67041 2.20989 6.36176 2.52639C6.05311 2.84288 5.89879 3.2272 5.89879 3.67934V4.67322Z" fill="currentColor" />
                      </svg>
                      <span>{!cfg.checkoutText || /^proceed to checkout$/i.test(cfg.checkoutText.trim()) ? "Checkout" : cfg.checkoutText}</span>
                    </button>
                    {cartMode !== "FULL_CART" && cfg.showContinueShopping !== false ? (
                      <button type="button" style={{ width: "100%", border: 0, borderRadius: "9999px", padding: "8px 0", background: "transparent", color: design.accentColor, fontSize: "12px", lineHeight: "16px", letterSpacing: "0.2px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "4px" }}>
                        <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
                          <path d="M4.65953 7.21772L7.52447 10.0827L6.5 11.0936L1.90642 6.5L6.5 1.90642L7.52447 2.91735L4.65953 5.78228H11.0936V7.21772H4.65953Z" fill="currentColor" />
                        </svg>
                        <span>{!cfg.continueShoppingText || /^continue shopping$/i.test(cfg.continueShoppingText.trim()) ? "Continue Shopping" : cfg.continueShoppingText}</span>
                      </button>
                    ) : null}
                    {cartMode !== "FULL_CART" && cfg.showViewCartLink === true ? (
                      <span style={{ textAlign: "center", fontSize: "12px", fontWeight: 600, textDecoration: "underline", color: design.accentColor }}>View cart</span>
                    ) : null}
                  </div>
                </div>
                {trustWidgets.filter((widget) => widget.configJson.belowCheckout === true).map((widget) => (
                  <div key={widget.id} style={{ margin: "0 16px 12px" }}>{renderTrustBlock(widget, "badges")}</div>
                ))}
                {renderOrderNote("bottom_footer")}
                {bottomTrust.length ? (
                  <div style={{ padding: "0 16px 14px", display: "flex", flexDirection: "column", gap: "10px" }}>
                    {bottomTrust.map((widget) => renderTrustBlock(widget, design.drawerWidgetOrder || widget.configJson.belowCheckout === true ? "payments" : undefined))}
                  </div>
                ) : null}
              </div>
              </div>
            );
          }

          return null;
        })}
        {!hasActiveLines && (orderedWidgets.find((w) => w.widgetType === "CART_ITEMS")?.configJson as Partial<CartItemsWidgetConfig> | undefined)?.showEmptyPerks !== false && (progressEval?.tiers?.length ?? 0) > 0 ? (() => {
          const ciCfg = (orderedWidgets.find((w) => w.widgetType === "CART_ITEMS")?.configJson ?? {}) as Partial<CartItemsWidgetConfig>;
          const pbTiers = progressEval?.tiers ?? [];
          const empPerksHeading = ciCfg.emptyPerksHeading || "CART PERKS";
          return (
            <div style={{ marginTop: "auto", background: design.backgroundColor, borderTop: `1px solid ${design.borderColor}`, padding: "17px 16px 16px" }}>
              <div style={{ margin: "0 0 8px", fontSize: "12px", fontWeight: 500, lineHeight: "14px", letterSpacing: "0.6px", textTransform: "uppercase", color: design.textColor, textAlign: "left" }}>
                {empPerksHeading}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: pbTiers.length === 1 ? "1fr" : "repeat(2, minmax(0, 1fr))", gap: "8px" }}>
                {pbTiers.map((tier) => {
                  const iconName = tier.rewardType === "FREE_GIFT" ? "gift" : tier.rewardType === "FREE_SHIPPING" ? "truck" : "tag";
                  const valStr = tier.thresholdType === "QUANTITY" ? `${tier.thresholdValue}+ item${tier.thresholdValue === 1 ? "" : "s"}` : `${formatMoneyCents(tier.thresholdValue, currencyCode)}+`;
                  return (
                    <div key={tier.id} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "9px", borderRadius: "16px", background: design.cardColor, border: `1px solid ${design.borderColor}`, minWidth: 0, textAlign: "left" }}>
                      <span style={{ width: "36px", height: "36px", borderRadius: "12px", background: `color-mix(in srgb, ${design.accentColor} 14%, #ffffff)`, color: design.accentColor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        {iconName === "truck" ? (
                          <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
                            <path d="M3.82066 12.7738C3.28805 12.7738 2.82767 12.5944 2.43954 12.2357C2.0514 11.8771 1.84556 11.4314 1.82201 10.8988H0.351209V3.88248C0.351209 3.42097 0.511876 3.02955 0.833212 2.70821C1.15455 2.38688 1.54597 2.22621 2.00748 2.22621H10.7575V4.59373H12.5442L14.6488 7.40285V10.8988H13.2486C13.2251 11.4314 13.0193 11.8771 12.6311 12.2357C12.243 12.5944 11.7826 12.7738 11.25 12.7738C10.7174 12.7738 10.257 12.5944 9.86888 12.2357C9.48075 11.8771 9.2749 11.4314 9.25135 10.8988H5.81047C5.78692 11.4255 5.58255 11.8697 5.19736 12.2313C4.81217 12.593 4.35327 12.7738 3.82066 12.7738ZM3.82066 11.3825C3.99774 11.3825 4.14618 11.3226 4.26597 11.2028C4.38576 11.083 4.44566 10.9346 4.44566 10.7575C4.44566 10.5804 4.38576 10.432 4.26597 10.3122C4.14618 10.1924 3.99774 10.1325 3.82066 10.1325C3.64357 10.1325 3.49514 10.1924 3.37534 10.3122C3.25555 10.432 3.19566 10.5804 3.19566 10.7575C3.19566 10.9346 3.25555 11.083 3.37534 11.2028C3.49514 11.3226 3.64357 11.3825 3.82066 11.3825ZM2.00748 9.24252H2.55164C2.72872 9.09624 2.92302 8.97758 3.13452 8.88655C3.34602 8.79552 3.57473 8.75 3.82066 8.75C4.06658 8.75 4.29669 8.79515 4.51099 8.88544C4.72529 8.97574 4.91524 9.09476 5.08084 9.24252H9.10121V3.88248H2.00748V9.24252ZM11.25 11.3825C11.4271 11.3825 11.5755 11.3226 11.6953 11.2028C11.8151 11.083 11.875 10.9346 11.875 10.7575C11.875 10.5804 11.8151 10.432 11.6953 10.3122C11.5755 10.1924 11.4271 10.1325 11.25 10.1325C11.0729 10.1325 10.9245 10.1924 10.8047 10.3122C10.6849 10.432 10.625 10.5804 10.625 10.7575C10.625 10.9346 10.6849 11.083 10.8047 11.2028C10.9245 11.3226 11.0729 11.3825 11.25 11.3825ZM10.7575 8.125H13.1223L11.716 6.25H10.7575V8.125Z" fill="currentColor" />
                          </svg>
                        ) : iconName === "tag" ? (
                          <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
                            <path d="M13.5693 9.18004L9.18004 13.5693C9.01803 13.7296 8.83577 13.8499 8.63326 13.93C8.43074 14.0102 8.22487 14.0503 8.01562 14.0503C7.80638 14.0503 7.60051 14.0102 7.39799 13.93C7.19548 13.8499 7.01322 13.7296 6.85121 13.5693L1.43274 8.15083C1.28282 8.00092 1.16484 7.82578 1.07879 7.62541C0.992739 7.42504 0.949713 7.2143 0.949713 6.99321V2.59715C0.949713 2.14411 1.11102 1.75627 1.43365 1.43365C1.75627 1.11102 2.14411 0.949713 2.59715 0.949713H6.99321C7.21107 0.949713 7.42213 0.992399 7.62638 1.07777C7.83063 1.16314 8.00771 1.28373 8.15762 1.43953L13.5693 6.84917C13.7355 7.01539 13.8576 7.20017 13.9355 7.40352C14.0134 7.60688 14.0523 7.81288 14.0523 8.02152C14.0523 8.23016 14.0134 8.43533 13.9355 8.63702C13.8576 8.83871 13.7355 9.01971 13.5693 9.18004ZM8.01562 12.394L12.3872 8.02242L6.96875 2.60598H2.60598V6.97758L8.01562 12.394ZM4.14978 5.07066C4.405 5.07066 4.62229 4.98133 4.80163 4.80267C4.98098 4.62402 5.07066 4.40708 5.07066 4.15186C5.07066 3.89664 4.98133 3.67935 4.80267 3.50001C4.62402 3.32066 4.40708 3.23098 4.15186 3.23098C3.89664 3.23098 3.67935 3.32031 3.50001 3.49897C3.32066 3.67762 3.23098 3.89456 3.23098 4.14978C3.23098 4.405 3.32031 4.62229 3.49897 4.80163C3.67762 4.98098 3.89456 5.07066 4.14978 5.07066Z" fill="currentColor" />
                          </svg>
                        ) : (
                          <EditorIcon name={iconName} size={15} />
                        )}
                      </span>
                      <span style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
                        <span style={{ fontSize: "13px", fontWeight: 600, color: design.headingColor, lineHeight: "18px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {tier.title}
                        </span>
                        <span style={{ fontSize: "12px", fontWeight: 500, color: design.textColor, lineHeight: "16px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {valStr}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })() : null}
        </div>
      </div>
    </aside>
  );
}
