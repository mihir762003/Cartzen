import { useEffect, useMemo, useState } from "react";

import { evaluateProgressBar, filterEligibleUpsells, type SimCartLine } from "../../modules/icart/engine";
import { EditorIcon } from "./EditorIcons";
import { PaymentIconBadge } from "./PaymentIconBadge";
import {
  formatMoneyCents,
  parseCartDesign,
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
  type TrustBadgesWidgetConfig,
} from "../../modules/icart/shared";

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
  cartMode: CartModeValue;
  designRaw: unknown;
  widgets: PreviewWidget[];
  storeProducts?: CartUpsellProductSpec[];
  currencyCode?: string;
  selectedWidgetId?: string | null;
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
    quantity: 2,
    imageUrl: null,
  },
];

function createInitialSimLines(storeProducts: CartUpsellProductSpec[]): SimCartLine[] {
  if (storeProducts.length > 0) {
    const first = storeProducts[0];
    const v = first.variants[0];
    return [
      {
        productId: first.shopifyProductId,
        variantId: v?.id ?? first.shopifyProductId,
        title: first.title,
        variantTitle: v?.title && v.title !== "Default Title" ? v.title : undefined,
        priceCents: v?.priceCents ?? first.priceCents,
        compareAtPriceCents: v?.compareAtPriceCents ?? first.compareAtPriceCents,
        quantity: 1,
        imageUrl: v?.imageUrl ?? first.imageUrl,
      },
    ];
  }
  return DEFAULT_SIM_LINES;
}

export function CartLivePreview({
  templateName,
  cartMode,
  designRaw,
  widgets,
  storeProducts = [],
  currencyCode,
  selectedWidgetId,
  onSelectWidget,
}: CartLivePreviewProps) {
  const design = useMemo(() => parseCartDesign(designRaw), [designRaw]);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [showEmpty, setShowEmpty] = useState(false);
  const [simLines, setSimLines] = useState<SimCartLine[]>(() => createInitialSimLines(storeProducts));
  const [addonOn, setAddonOn] = useState(false);
  const [subscribeOn, setSubscribeOn] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(true);
  const [discountCode, setDiscountCode] = useState("");
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [upsellVariantMap, setUpsellVariantMap] = useState<Record<string, string>>({});
  const [upsellSlide, setUpsellSlide] = useState(0);
  const [sliderPaused, setSliderPaused] = useState(false);
  const [upsellOpen, setUpsellOpen] = useState(false);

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

  const activeLines = useMemo(() => (showEmpty ? [] : simLines), [showEmpty, simLines]);
  const hasActiveLines = activeLines.length > 0;
  const baseSubtotalCents = activeLines.reduce((sum, l) => sum + l.priceCents * l.quantity, 0);
  const totalItemCount = activeLines.reduce((sum, l) => sum + l.quantity, 0);
  const orderedWidgets = useMemo(
    () => [...widgets].filter((w) => w.enabled).sort((a, b) => a.position - b.position),
    [widgets],
  );

  const upsellWidget = orderedWidgets.find((w) => w.widgetType === "PRODUCT_UPSELL");
  const upsellCfg = (upsellWidget?.configJson ?? {}) as Partial<ProductUpsellWidgetConfig>;
  const upsellRecMode = activeLines.length === 0;
  const upsellEligible = useMemo(() => {
    if (!upsellWidget) return [];
    const cfg = upsellWidget.configJson as unknown as ProductUpsellWidgetConfig;
    return upsellRecMode
      ? (cfg.products ?? [])
          .filter((p) => p.variants.length === 0 || p.variants.some((v) => v.availableForSale !== false))
          .slice(0, Math.max(1, cfg.recsMaxItems ?? 3))
      : filterEligibleUpsells(activeLines, baseSubtotalCents, cfg);
  }, [upsellWidget, upsellRecMode, activeLines, baseSubtotalCents]);
  const upsellIsSlider = Boolean(
    upsellWidget && (upsellCfg.layout === "carousel" || (upsellCfg.autoplaySlider !== false && upsellCfg.layout !== "grid")),
  );
  const upsellAutoplay = Boolean(upsellIsSlider && upsellCfg.autoplaySlider !== false && upsellEligible.length > 1 && !sliderPaused);
  const upsellIntervalMs = Math.max(2, Math.min(15, upsellCfg.autoplayIntervalSec ?? 3)) * 1000;

  useEffect(() => {
    if (!upsellAutoplay) return;
    const id = window.setInterval(() => {
      setUpsellSlide((prev) => (prev + 1) % upsellEligible.length);
    }, upsellIntervalMs);
    return () => window.clearInterval(id);
  }, [upsellAutoplay, upsellIntervalMs, upsellEligible.length]);

  const addonsWidget = orderedWidgets.find((w) => w.widgetType === "CHECKOUT_ADDONS");
  const addonsCfg = (addonsWidget?.configJson ?? {}) as Partial<CheckoutAddonsWidgetConfig>;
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

  const hasFreeShipping = Boolean(
    progressEval?.unlockedTiers.some((u) => u.rewardType === "FREE_SHIPPING"),
  );
  const tierDiscountCents = progressEval?.discountCents ?? 0;
  const estimatedTotalCents = Math.max(0, subtotalWithAddons - tierDiscountCents);
  const totalSavingsCents = compareAtSavingsCents + tierDiscountCents;

  const updateLineQty = (variantId: string, delta: number) => {
    const next = simLines
      .map((line) => (line.variantId === variantId ? { ...line, quantity: line.quantity + delta } : line))
      .filter((line) => line.quantity > 0);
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
    setSimLines((prev) => {
      const existing = prev.find((l) => l.variantId === chosenVariantId);
      if (existing) {
        return prev.map((l) => (l.variantId === chosenVariantId ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          productId: prod.shopifyProductId,
          variantId: chosenVariantId,
          title: prod.title,
          variantTitle: variant?.title && variant.title !== "Default Title" ? variant.title : undefined,
          priceCents: variant?.priceCents ?? prod.priceCents,
          compareAtPriceCents: variant?.compareAtPriceCents ?? prod.compareAtPriceCents,
          quantity: 1,
          imageUrl: variant?.imageUrl ?? prod.imageUrl,
        },
      ];
    });
  };

  const resetSampleCart = () => {
    setShowEmpty(false);
    setSimLines(createInitialSimLines(storeProducts));
  };

  const timerW = orderedWidgets.find((w) => w.widgetType === "COUNTDOWN_TIMER");
  const timerCfg = (timerW?.configJson ?? {}) as Partial<CountdownTimerWidgetConfig>;
  const renderAnnouncement = () => {
    if (!timerW) return null;
    const tpl = timerCfg.messageTemplate || "Your products are reserved for {TIMER} minutes!";
    const msg = tpl.replace(/\{\{time\}\}|\{TIMER\}/g, `${String(timerCfg.minutes ?? 10).padStart(2, "0")}:00`);
    return (
      <div
        role="presentation"
        onClick={() => onSelectWidget?.(timerW.id)}
        style={{
          margin: "10px 16px 0",
          padding: timerCfg.height === "slim" ? "5px 10px" : timerCfg.height === "thick" ? "11px 14px" : "8px 12px",
          borderRadius: "8px",
          background: timerCfg.bgColor || "#CDF0F0",
          border: `1px solid ${timerCfg.borderColor || "#C5F6FD"}`,
          textAlign: "center",
          fontSize: `${timerCfg.fontSizePx ?? 12}px`,
          fontWeight: 600,
          color: design.headingColor,
          cursor: "pointer",
        }}
      >
        {msg}
      </div>
    );
  };

  const trustWidgets = orderedWidgets.filter((w) => w.widgetType === "TRUST_BADGES");

  const renderTrustBlock = (w: PreviewWidget) => {
    const cfg = w.configJson as unknown as TrustBadgesWidgetConfig;
    const gws = cfg.paymentGateways?.length ? cfg.paymentGateways : ["Apple Pay", "PayPal", "Shop Pay", "Google Pay"];
    const showBar = cfg.showTrustBar !== false;
    const showPay = cfg.showPaymentIcons !== false;
    if (!showBar && !showPay) return null;

    return (
      <div key={w.id} role="presentation" onClick={() => onSelectWidget?.(w.id)} style={{ cursor: "pointer" }}>
        {showBar ? (
          cfg.badgeImageUrl ? (
            <div style={{ padding: "6px 16px", textAlign: "center" }}>
              <img src={cfg.badgeImageUrl} alt="Trust badges" style={{ maxHeight: "40px", maxWidth: "100%" }} />
            </div>
          ) : cfg.presetStyle === "payment_pills" ? (
            <div style={{ padding: "8px 16px 6px", textAlign: "center", fontSize: "11px", color: "#4b5563", display: "flex", alignItems: "center", justifyContent: "center", gap: "5px" }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={design.accentColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
              <span>{cfg.badgesText || "30-Day Money Back Guarantee"}</span>
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", borderTop: `1px solid ${design.borderColor}`, background: "#ffffff" }}>
              {[
                { label: "Free Shipping", d: "M1 3h15v13H1zM16 8h4l3 3v5h-7V8zM5.5 18.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18.5 18.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" },
                { label: "Easy Returns", d: "M1 4v6h6M3.51 15a9 9 0 1 0 2.13-9.36L1 10" },
                { label: "Best Price", d: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" },
              ].map((b, i) => (
                <div key={b.label} style={{ padding: "8px 6px", fontSize: "10px", fontWeight: 600, color: "#475569", borderRight: i < 2 ? `1px solid ${design.borderColor}` : "none", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: "3px" }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={b.d} />
                  </svg>
                  <span>{b.label}</span>
                </div>
              ))}
            </div>
          )
        ) : null}
        {showPay ? (
          <div style={{ padding: "6px 14px 8px", display: "flex", justifyContent: "center", gap: "6px", flexWrap: "wrap", borderTop: showBar ? "1px solid #eef2f6" : "none" }}>
            {gws.map((g) => (
              <PaymentIconBadge key={g} name={g} />
            ))}
          </div>
        ) : null}
      </div>
    );
  };

  const topTrust = trustWidgets.filter((w) => ((w.configJson as unknown as TrustBadgesWidgetConfig).position || "top") !== "bottom");
  const bottomTrust = trustWidgets.filter((w) => ((w.configJson as unknown as TrustBadgesWidgetConfig).position || "top") === "bottom");

  const deviceClass = [
    "icart-preview-device",
    device === "mobile" ? "is-mobile" : "",
    cartMode === "FULL_CART" && device === "desktop" ? "is-full" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const modeShort = cartMode === "FULL_CART" ? "Full Cart" : cartMode === "POPUP_CART" ? "Popup" : "Drawer";

  return (
    <div className="upcart-preview-col">
      <div className="icart-preview-head">
        <div style={{ minWidth: 0 }}>
          <strong style={{ fontSize: "13.5px", color: "#111827", display: "block" }}>
            Live Cart Preview
          </strong>
          <div style={{ fontSize: "11.5px", color: "#6b7280", marginTop: "1px" }}>
            {modeShort} · {device === "desktop" ? `${design.drawerWidthPx}px` : "Mobile"} · {showEmpty ? "Empty" : `${displayItemCount} item(s)`}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
          <button type="button" className="icart-icon-btn" onClick={() => setShowEmpty((v) => !v)}>
            {showEmpty ? "Items" : "Empty"}
          </button>
          <button type="button" className="icart-icon-btn" onClick={resetSampleCart}>
            Reset
          </button>
        </div>
      </div>

      <div className="upcart-preview-seg">
        <button
          type="button"
          className={`upcart-preview-seg-btn ${device === "desktop" ? "is-active" : ""}`}
          onClick={() => setDevice("desktop")}
        >
          <EditorIcon name="monitor" size={13} />
          <span>Desktop</span>
        </button>
        <button
          type="button"
          className={`upcart-preview-seg-btn ${device === "mobile" ? "is-active" : ""}`}
          onClick={() => setDevice("mobile")}
        >
          <EditorIcon name="mobile" size={13} />
          <span>Mobile</span>
        </button>
      </div>

      <div className="icart-preview-well" style={{ padding: "12px", background: "#f8fafc" }} title={templateName}>
        <div
          className={deviceClass}
          style={{
            background: design.backgroundColor === "#ffffff" ? "#f4f6f9" : design.backgroundColor,
            color: design.textColor,
            width: "100%",
            maxWidth: device === "mobile" ? "345px" : `${Math.min(520, design.desktopWidthMode === "default" && design.drawerWidthPx === 420 ? 460 : design.drawerWidthPx)}px`,
          }}
        >
        {orderedWidgets.map((widget) => {
          const isSelected = selectedWidgetId === widget.id;
          const boxOutline = isSelected ? "2px solid #008060" : "none";

          if (widget.widgetType === "HEADER") {
            const cfg = widget.configJson as unknown as HeaderWidgetConfig;
            const rawHeading = cfg.heading || "Your Cart";
            const hasCount = rawHeading.includes("{{cart_quantity}}");
            const baseHeading = hasCount
              ? rawHeading.replace(/\s*\(?\{\{cart_quantity\}\}\)?/g, "").trim() || "Your Cart"
              : rawHeading;
            const showCount = hasCount || cfg.showItemCount !== false;
            const closeBtn = (
              <span style={{ width: "28px", height: "28px", borderRadius: "8px", border: "1px solid #e2e8f0", background: cfg.closeBgColor || "#ffffff", color: cfg.closeIconColor || "#4b5563", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: "16px", flexShrink: 0 }}>
                ×
              </span>
            );
            const Tag = cfg.headingElement === "h2" ? "h2" : cfg.headingElement === "h4" ? "h4" : "h3";
            const titleEl =
              cfg.titleMode === "logo" && cfg.brandLogoUrl ? (
                <img src={cfg.brandLogoUrl} alt={baseHeading} style={{ maxHeight: "28px", objectFit: "contain" }} />
              ) : (
                <Tag style={{ margin: 0, fontSize: cfg.headingElement === "h2" ? "16px" : cfg.headingElement === "h4" ? "14px" : "15px", fontWeight: 700, letterSpacing: "-0.01em", color: design.headingColor, flex: cfg.alignment === "center" ? 1 : undefined, display: "inline-flex", alignItems: "center", justifyContent: cfg.alignment === "center" ? "center" : "flex-start", gap: "8px" }}>
                  <span style={{ width: "26px", height: "26px", borderRadius: "8px", background: design.accentColor, color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} aria-hidden="true">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                      <path d="M3 6h18" />
                      <path d="M16 10a4 4 0 0 1-8 0" />
                    </svg>
                  </span>
                  <span>{baseHeading}</span>
                  {showCount ? <span style={{ fontSize: "13px", fontWeight: 500, color: "#6b7280" }}>({displayItemCount})</span> : null}
                </Tag>
              );
            return (
              <div key={widget.id} role="presentation" onClick={() => onSelectWidget?.(widget.id)} style={{ outline: boxOutline, background: cfg.headerBgColor || "#ffffff", cursor: "pointer" }}>
                <div style={{ padding: cfg.height === "slim" ? "10px 16px" : "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", borderBottom: cfg.bottomBorder === "none" || cfg.announcementText ? "none" : `1px solid ${design.borderColor}` }}>
                  {cfg.closeButtonLocation === "left" ? closeBtn : cfg.alignment === "center" ? <span style={{ width: "28px" }} /> : null}
                  {titleEl}
                  {cfg.closeButtonLocation !== "left" ? closeBtn : cfg.alignment === "center" ? <span style={{ width: "28px" }} /> : null}
                </div>
                {cfg.announcementText ? (
                  <div style={{ padding: "6px 12px", background: `color-mix(in srgb, ${design.accentColor} 82%, #ffffff)`, color: "#ffffff", fontSize: "10.5px", fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", textAlign: "center" }}>
                    {cfg.announcementText}
                  </div>
                ) : null}
              </div>
            );
          }

          if (widget.widgetType === "PROGRESS_BAR" && progressEval) {
            const cfg = widget.configJson as unknown as ProgressBarWidgetConfig;
            if (activeLines.length === 0) return null;
            const barClr = cfg.barColor || "#047857";
            const trkClr = cfg.trackColor || "#e5e7eb";
            const okIc = cfg.completeIconColor || barClr;
            const noIc = cfg.incompleteIconColor || "#4d4949";
            const unCnt = progressEval.unlockedTiers.length;
            return (
              <div
                key={widget.id}
                role="presentation"
                onClick={() => onSelectWidget?.(widget.id)}
                style={{ outline: boxOutline, margin: "10px 12px 0", padding: "14px 16px", background: "#ffffff", borderRadius: "12px", border: "1px solid #e5e7eb", boxShadow: "0 1px 2px rgba(15,23,42,.03)", cursor: "pointer" }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "12px" }}>
                  <div style={{ fontSize: "12.5px", fontWeight: 600, color: design.headingColor }}>
                    {progressEval.statusMessage}
                  </div>
                  <span style={{ padding: "2px 9px", borderRadius: "999px", background: "#ecfdf5", border: "1px solid #a7f3d0", color: "#059669", fontSize: "11px", fontWeight: 700, flexShrink: 0 }}>
                    {unCnt} / {progressEval.tiers.length}
                  </span>
                </div>
                <div style={{ position: "relative" }}>
                  <div style={{ position: "absolute", left: 0, right: 0, top: "12px", height: "6px", borderRadius: "999px", background: trkClr, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${progressEval.progressPercent}%`, background: barClr, borderRadius: "999px", transition: "width 0.25s ease" }} />
                  </div>
                  <div style={{ position: "relative", zIndex: 1, display: "grid", gridTemplateColumns: `repeat(${Math.max(1, progressEval.tiers.length)}, minmax(0, 1fr))`, gap: "8px" }}>
                    {progressEval.tiers.map((tier) => {
                      const unlocked = progressEval.unlockedTiers.some((u) => u.id === tier.id);
                      const iconName = tier.rewardType === "FREE_GIFT" ? "gift" : tier.rewardType === "FREE_SHIPPING" ? "truck" : "tag";
                      const rawDesc = String(tier.rewardDescription ?? "").trim();
                      const formattedThresh = tier.thresholdType === "QUANTITY"
                        ? `${tier.thresholdValue} item${tier.thresholdValue === 1 ? "" : "s"}`
                        : formatMoneyCents(tier.thresholdValue, currencyCode);
                      const isAutoMoneyDesc =
                        tier.thresholdType !== "QUANTITY" &&
                        /^Unlock at\s+(?:\$|[^\w\s]|USD|EUR|GBP|INR|CAD|AUD)/i.test(rawDesc);
                      const descDisplay = !rawDesc ? null : isAutoMoneyDesc ? `Unlock at ${formattedThresh}` : rawDesc;
                      return (
                        <div key={tier.id} style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" }}>
                          <span style={{ width: "30px", height: "30px", borderRadius: "999px", border: "2.5px solid #ffffff", background: unlocked ? okIc : noIc, color: "#ffffff", display: "inline-flex", alignItems: "center", justifyContent: "center", boxShadow: unlocked ? "0 0 0 1.5px rgba(5,150,105,.28), 0 2px 6px rgba(5,150,105,.2)" : "0 0 0 1px rgba(148,163,184,.35), 0 2px 4px rgba(15,23,42,.1)" }}>
                            <EditorIcon name={iconName} size={14} />
                          </span>
                          <span style={{ fontSize: "11.5px", fontWeight: 600, color: design.headingColor, marginTop: "6px", lineHeight: 1.25 }}>
                            {tier.title}
                          </span>
                          {descDisplay ? (
                            <span style={{ fontSize: "10.5px", fontWeight: 500, color: unlocked ? "#059669" : "#6b7280", marginTop: "2px", lineHeight: 1.2 }}>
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

          if (widget.widgetType === "COUNTDOWN_TIMER") {
            return timerCfg.position !== "after_products" ? <div key={widget.id}>{renderAnnouncement()}</div> : null;
          }

          if (widget.widgetType === "CART_ITEMS") {
            const cfg = widget.configJson as unknown as CartItemsWidgetConfig;
            const upWidget = orderedWidgets.find((w) => w.widgetType === "PRODUCT_UPSELL");
            const recCfg = (upWidget?.configJson ?? {}) as Partial<ProductUpsellWidgetConfig>;
            const pbTiers = progressEval?.tiers ?? [];
            return (
              <div key={widget.id} role="presentation" onClick={() => onSelectWidget?.(widget.id)} style={{ outline: boxOutline, margin: activeLines.length === 0 ? "32px 14px" : "10px 12px 0", cursor: "pointer" }}>
                {activeLines.length === 0 ? (
                  <div style={{ padding: "30px 20px 22px", textAlign: "center", background: "#fff", borderRadius: "14px", border: "1px solid #e5e7eb", boxShadow: "0 1px 3px rgba(15,23,42,.04)" }}>
                    <div style={{ width: "56px", height: "56px", borderRadius: "999px", background: "#f1f5f9", border: "1px solid #e2e8f0", color: design.accentColor, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="9" cy="21" r="1" />
                        <circle cx="20" cy="21" r="1" />
                        <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                      </svg>
                    </div>
                    <h4 style={{ fontSize: "16.5px", fontWeight: 700, color: design.headingColor, margin: "14px 0 6px" }}>
                      {cfg.emptyCartText || "Your cart is empty"}
                    </h4>
                    <p style={{ fontSize: "12.5px", lineHeight: 1.45, color: "#6b7280", margin: "0 auto 18px", maxWidth: "265px" }}>
                      {(upWidget && recCfg.emptyHeaderText) || "Add your favourite items to unlock free shipping and complimentary gifts."}
                    </p>
                    <button
                      type="button"
                      style={{ border: 0, borderRadius: "8px", padding: "10px 22px", background: design.buttonBgColor, color: design.buttonTextColor, fontSize: "13px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "8px" }}
                      onClick={(e) => { e.stopPropagation(); setShowEmpty(false); }}
                    >
                      <span>{(upWidget && recCfg.shopNowText) || cfg.emptyCartCta || "Shop now"}</span>
                      <span>→</span>
                    </button>
                    {pbTiers.length > 0 ? (
                      <>
                        <div style={{ width: "100%", height: "1px", background: "#eef2f6", margin: "22px 0 14px" }} />
                        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(2, pbTiers.length)}, minmax(0, 1fr))`, gap: "8px" }}>
                          {pbTiers.map((tier) => {
                            const iconName = tier.rewardType === "FREE_GIFT" ? "gift" : tier.rewardType === "FREE_SHIPPING" ? "truck" : "tag";
                            const valStr = tier.thresholdType === "QUANTITY" ? `${tier.thresholdValue}+` : `${formatMoneyCents(tier.thresholdValue, currencyCode).replace(/\.00$/, "")}+`;
                            const shortT = tier.rewardType === "FREE_SHIPPING" ? "Free ship" : tier.title;
                            return (
                              <div key={tier.id} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "6px", padding: "8px 10px", borderRadius: "8px", background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: "11.5px", fontWeight: 600, color: "#374151" }}>
                                <span style={{ color: design.accentColor, display: "inline-flex" }}>
                                  <EditorIcon name={iconName} size={13} />
                                </span>
                                <span>{shortT} {valStr}</span>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    ) : null}
                  </div>
                ) : (
                  <div style={{ background: design.cardColor || "#ffffff", borderRadius: "12px", border: "1px solid #e5e7eb", overflow: "hidden", boxShadow: "0 1px 2px rgba(15,23,42,.03)" }}>
                    {displayLines.map((line, lIdx) => {
                      const lineFin = line.priceCents * line.quantity;
                      const lineOrig = (line.compareAtPriceCents ?? line.priceCents) * line.quantity;
                      const isGift = line.priceCents === 0;
                      return (
                        <div key={`${line.variantId}-${isGift ? "gift" : "item"}`} style={{ display: "grid", gridTemplateColumns: "58px 1fr", gap: "12px", padding: "12px 14px", borderTop: lIdx > 0 ? "1px solid #eef2f6" : "none" }}>
                          <div style={{ width: "58px", height: "58px", borderRadius: "9px", background: "#f8fafc", border: "1px solid #eef2f6", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", fontSize: "10px", fontWeight: 700, color: "#6b7280" }}>
                            {line.imageUrl ? <img src={line.imageUrl} alt={line.title} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : "IMG"}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px" }}>
                              <div style={{ minWidth: 0 }}>
                                <strong style={{ fontSize: "13px", fontWeight: 600, color: design.headingColor, display: "block" }}>{line.title}</strong>
                                <div style={{ fontSize: "11.5px", color: "#6b7280", marginTop: "2px" }}>
                                  {line.variantTitle || (isGift ? "Complimentary gift" : "")}
                                </div>
                              </div>
                              <div style={{ textAlign: "right", flexShrink: 0 }}>
                                {isGift ? (
                                  <>
                                    <div style={{ fontSize: "12.5px", fontWeight: 700, color: design.savingsTextColor ?? "#059669" }}>Free</div>
                                    {lineOrig > 0 ? (
                                      <div style={{ fontSize: "11px", textDecoration: "line-through", color: "#9ca3af" }}>
                                        {formatMoneyCents(lineOrig, currencyCode)}
                                      </div>
                                    ) : null}
                                  </>
                                ) : (
                                  <>
                                    <div style={{ fontSize: "13px", fontWeight: 700, color: design.headingColor }}>
                                      {formatMoneyCents(lineFin, currencyCode)}
                                    </div>
                                    {cfg.showCompareAtPrice !== false && design.showStrikethroughPrices !== false && lineOrig > lineFin ? (
                                      <div style={{ fontSize: "11px", textDecoration: "line-through", color: "#9ca3af" }}>
                                        {formatMoneyCents(lineOrig, currencyCode)}
                                      </div>
                                    ) : null}
                                  </>
                                )}
                              </div>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: "8px" }}>
                              {isGift ? (
                                <span style={{ marginLeft: "auto", padding: "2px 9px", borderRadius: "999px", background: "#dcfce7", color: "#15803d", fontSize: "11px", fontWeight: 600 }}>
                                  Complimentary
                                </span>
                              ) : (
                                <>
                                  <div style={{ display: "inline-flex", alignItems: "center", border: "1px solid #d1d5db", borderRadius: "8px", height: "28px", background: "#fff" }}>
                                    <button type="button" onClick={(e) => { e.stopPropagation(); updateLineQty(line.variantId, -1); }} style={{ width: "26px", border: 0, background: "transparent", cursor: "pointer", fontSize: "14px" }}>−</button>
                                    <span style={{ minWidth: "22px", textAlign: "center", fontSize: "12px", fontWeight: 600 }}>{line.quantity}</span>
                                    <button type="button" onClick={(e) => { e.stopPropagation(); updateLineQty(line.variantId, 1); }} style={{ width: "26px", border: 0, background: "transparent", cursor: "pointer", fontSize: "14px" }}>+</button>
                                  </div>
                                  <button
                                    type="button"
                                    title="Remove item"
                                    aria-label={`Remove ${line.title}`}
                                    onClick={(e) => { e.stopPropagation(); updateLineQty(line.variantId, -line.quantity); }}
                                    style={{ border: "1px solid #e5e7eb", background: "#fff", color: "#64748b", width: "28px", height: "28px", borderRadius: "8px", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
                                  >
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                      <path d="M3 6h18" />
                                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                                      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                                      <line x1="10" y1="11" x2="10" y2="17" />
                                      <line x1="14" y1="11" x2="14" y2="17" />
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
                {timerCfg.position === "after_products" ? renderAnnouncement() : null}
              </div>
            );
          }

          if (widget.widgetType === "PRODUCT_UPSELL") {
            if (!hasActiveLines) return null;
            const cfg = widget.configJson as unknown as ProductUpsellWidgetConfig;
            const recMode = upsellRecMode;
            const eligible = upsellEligible;
            const isSlider = upsellIsSlider;
            const safeIdx = eligible.length > 0 ? upsellSlide % eligible.length : 0;

            const renderUpsellCard = (prod: CartUpsellProductSpec) => {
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
                <div style={{ display: "flex", flexDirection: "column", gap: "7px", padding: "9px", borderRadius: "10px", border: "1px solid #e5e7eb", background: "#fff", height: "100%", boxSizing: "border-box" }}>
                  <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", minWidth: 0 }}>
                    <div style={{ position: "relative", width: "42px", height: "42px", borderRadius: "7px", background: "#f3f4f6", flexShrink: 0, overflow: "hidden", border: "1px solid #eef2f6", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      {thumb ? (
                        <img src={thumb} alt={prod.title} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                      ) : (
                        <span style={{ color: "#9ca3af", fontSize: "9px", fontWeight: 700 }}>IMG</span>
                      )}
                      {offPct > 0 ? (
                        <span style={{ position: "absolute", top: "2px", left: "2px", background: "#ea580c", color: "#fff", fontSize: "8px", fontWeight: 700, padding: "1px 3px", borderRadius: "3px", lineHeight: 1.1 }}>
                          {offPct}% OFF
                        </span>
                      ) : null}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: "11.5px", fontWeight: 600, color: design.headingColor, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", lineHeight: 1.25 }}>
                        {prod.title}
                      </div>
                      <div style={{ fontSize: "11.5px", fontWeight: 600, marginTop: "2px", color: "#4b5563" }}>
                        {formatMoneyCents(price, currencyCode)}
                        {cmp && cmp > price ? (
                          <span style={{ textDecoration: "line-through", fontWeight: 400, color: "#9ca3af", marginLeft: "4px", fontSize: "10px" }}>
                            {formatMoneyCents(cmp, currencyCode)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: "6px" }}>
                    {availVs.length > 1 ? (
                      <select
                        className="icart-select"
                        style={{
                          fontSize: "11px",
                          fontWeight: 500,
                          height: "26px",
                          padding: "0 24px 0 8px",
                          borderRadius: "6px",
                          border: "1px solid #d1d5db",
                          color: "#374151",
                          appearance: "none",
                          WebkitAppearance: "none",
                          backgroundImage:
                            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
                          backgroundRepeat: "no-repeat",
                          backgroundPosition: "right 7px center",
                        }}
                        value={selVid}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setUpsellVariantMap((m) => ({ ...m, [prod.shopifyProductId]: e.target.value }))}
                      >
                        {availVs.map((vr) => <option key={vr.id} value={vr.id}>{vr.title}</option>)}
                      </select>
                    ) : null}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); handleAddUpsell(prod); }}
                      style={{ width: "100%", border: `1px solid ${design.accentColor}`, borderRadius: "7px", padding: "5px 8px", background: "#ffffff", color: design.accentColor, fontSize: "11.5px", fontWeight: 600, cursor: "pointer" }}
                    >
                      {cfg.ctaLabel || "+ Add"}
                    </button>
                  </div>
                </div>
              );
            };

            const loopItems = isSlider && eligible.length > 1 ? [...eligible, eligible[0]] : eligible;
            const slideUnitPct = device === "mobile" || eligible.length <= 1 ? 100 : 45;

            return (
              <div
                key={widget.id}
                role="presentation"
                onClick={() => onSelectWidget?.(widget.id)}
                onMouseEnter={() => setSliderPaused(true)}
                onMouseLeave={() => setSliderPaused(false)}
                style={{ outline: boxOutline, margin: "10px 12px 0", padding: "13px 14px", background: "#fff", borderRadius: "12px", border: "1px solid #e5e7eb", boxShadow: "0 1px 2px rgba(15,23,42,.03)", cursor: "pointer" }}
              >
                <button
                  type="button"
                  aria-expanded={upsellOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectWidget?.(widget.id);
                    setUpsellOpen((v) => !v);
                  }}
                  style={{ width: "100%", border: 0, background: "transparent", padding: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", cursor: "pointer", textAlign: "left" }}
                >
                  <span style={{ fontSize: "13.5px", fontWeight: 700, color: design.headingColor }}>
                    {recMode ? cfg.recsHeading || "You may also like" : cfg.heading || "Complete the look"}
                  </span>
                  <span style={{ width: "24px", height: "24px", color: "#4b5563", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ transform: upsellOpen ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s ease" }}
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </span>
                </button>
                {upsellOpen ? (
                  <div style={{ paddingTop: "10px" }}>
                    {eligible.length === 0 ? (
                      <div style={{ fontSize: "11.5px", color: "#6b7280", paddingBottom: "4px" }}>Select upsell products to preview here.</div>
                    ) : isSlider ? (
                      <div>
                        <div style={{ overflow: "hidden", margin: "0 -4px" }}>
                          <div style={{ display: "flex", transform: `translateX(-${safeIdx * slideUnitPct}%)`, transition: "transform 0.35s ease" }}>
                            {loopItems.map((prod, idx) => (
                              <div key={`${prod.shopifyProductId}-${idx}`} style={{ minWidth: `${slideUnitPct}%`, padding: "0 4px", flexShrink: 0, boxSizing: "border-box" }}>
                                {renderUpsellCard(prod)}
                              </div>
                            ))}
                          </div>
                        </div>
                        {eligible.length > 1 ? (
                          <div style={{ display: "flex", justifyContent: "center", gap: "5px", marginTop: "8px" }} onClick={(e) => e.stopPropagation()} role="presentation">
                            {eligible.map((p, idx) => (
                              <button
                                key={p.shopifyProductId}
                                type="button"
                                aria-label={`Slide ${idx + 1}`}
                                onClick={() => setUpsellSlide(idx)}
                                style={{ width: idx === safeIdx ? "14px" : "6px", height: "6px", borderRadius: "999px", border: 0, padding: 0, cursor: "pointer", background: idx === safeIdx ? design.accentColor : "#d1d5db", transition: "width 0.2s ease, background 0.2s ease" }}
                              />
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <div style={cfg.layout === "grid" ? { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px" } : { display: "flex", flexDirection: "column", gap: "8px" }}>
                        {eligible.map((prod) => (
                          <div key={prod.shopifyProductId}>{renderUpsellCard(prod)}</div>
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
            return (
              <div key={widget.id} role="presentation" onClick={() => onSelectWidget?.(widget.id)} style={{ outline: boxOutline, padding: "10px 14px 0", display: "flex", flexDirection: "column", gap: "6px", cursor: "pointer" }}>
                <div role="presentation" onClick={(e) => e.stopPropagation()} style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {cfg.enableSubscriptionUpgrade ? (
                    <label className="icart-check" style={{ justifyContent: "space-between", background: "#fff", border: "1px solid #eef2f6", padding: "9px 12px", borderRadius: "10px", fontSize: "12px" }}>
                      <span>{(cfg.subscriptionLabel || "Upgrade to {{selling_plan_group_name}}").replace(/\{\{selling_plan_group_name\}\}/g, `Subscribe & Save ${cfg.subscriptionDiscountPct ?? 20}%`)}</span>
                      <input type="checkbox" checked={subscribeOn} disabled={Boolean(subscribeOn && cfg.preventDowngrades)} onChange={(e) => setSubscribeOn(e.target.checked)} />
                    </label>
                  ) : null}
                  {cfg.enableProductAddon && hasActiveLines ? (
                    <label className="icart-check" style={{ justifyContent: "space-between", background: "#fff", border: "1px solid #eef2f6", padding: "9px 12px", borderRadius: "10px", fontSize: "12px" }}>
                      <span>{cfg.productAddonTitle || "Priority Handling"} ({formatMoneyCents(cfg.productAddonPriceCents ?? 499, currencyCode)})</span>
                      <input type="checkbox" checked={addonOn} onChange={(e) => setAddonOn(e.target.checked)} />
                    </label>
                  ) : null}
                  {cfg.enableTermsCheckbox ? (
                    <label className="icart-check" style={{ fontSize: "11.5px" }}>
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
            return (
              <div key={widget.id} role="presentation" onClick={() => onSelectWidget?.(widget.id)} style={{ outline: boxOutline, padding: "10px 14px 0", cursor: "pointer" }}>
                <div role="presentation" style={{ display: "flex", alignItems: "center", gap: "8px", background: "#fff", borderRadius: "12px", border: "1px solid #e5e7eb", padding: "5px 6px 5px 12px" }} onClick={(e) => e.stopPropagation()}>
                  <input type="text" style={{ flex: 1, border: 0, outline: "none", fontSize: "12.5px", color: design.textColor, background: "transparent" }} value={discountCode} placeholder={cfg.placeholder || "Have a coupon code?"} onChange={(e) => setDiscountCode(e.target.value)} />
                  <button type="button" onClick={() => setAppliedCode(discountCode.trim() || null)} style={{ border: 0, borderRadius: "8px", padding: "7px 12px", background: design.accentColor, color: "#fff", fontSize: "12px", fontWeight: 600, cursor: "pointer", flexShrink: 0 }}>
                    {cfg.applyButtonText || "Apply"}
                  </button>
                </div>
                {appliedCode ? <div style={{ fontSize: "11px", color: "#065f46", marginTop: "4px" }}>Code <strong>{appliedCode}</strong> ready</div> : null}
              </div>
            );
          }

          if (widget.widgetType === "TRUST_BADGES") return null;

          if (widget.widgetType === "CHECKOUT_BUTTON") {
            if (!hasActiveLines) return null;
            const cfg = widget.configJson as unknown as CheckoutButtonWidgetConfig;
            const preTotalCents = estimatedTotalCents + totalSavingsCents;
            return (
              <div key={widget.id} style={{ marginTop: "12px", background: "#fff", borderTop: "1px solid #e5e7eb" }}>
                {topTrust.map(renderTrustBlock)}
                <div role="presentation" onClick={() => onSelectWidget?.(widget.id)} style={{ outline: boxOutline, padding: "12px 16px 14px", display: "flex", flexDirection: "column", gap: "8px", cursor: "pointer" }}>
                  {appliedCode || tierDiscountCents > 0 ? (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", fontSize: "12px", color: "#4b5563" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", minWidth: 0, flex: 1 }}>
                        <span style={{ color: design.savingsTextColor ?? "#059669", display: "inline-flex", flexShrink: 0 }}>
                          <EditorIcon name="tag" size={12} />
                        </span>
                        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {appliedCode || "Cart discount"}
                        </span>
                      </span>
                      <span style={{ color: design.savingsTextColor ?? "#059669", fontWeight: 600, flexShrink: 0 }}>
                        -{formatMoneyCents(tierDiscountCents, currencyCode)}
                      </span>
                    </div>
                  ) : null}
                  {hasFreeShipping ? (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px", color: "#4b5563" }}>
                      <span>Shipping</span>
                      <span style={{ color: design.savingsTextColor ?? "#059669", fontWeight: 600 }}>Free</span>
                    </div>
                  ) : null}
                  {design.enableSubtotalLine !== false ? (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", paddingTop: "2px" }}>
                      <strong style={{ fontSize: "14px", fontWeight: 700, color: design.headingColor }}>Estimated total</strong>
                      <div style={{ display: "flex", alignItems: "baseline", gap: "6px" }}>
                        {totalSavingsCents > 0 ? (
                          <span style={{ fontSize: "12px", textDecoration: "line-through", color: "#9ca3af" }}>
                            {formatMoneyCents(preTotalCents, currencyCode)}
                          </span>
                        ) : null}
                        <strong style={{ fontSize: "16px", fontWeight: 800, color: design.headingColor }}>
                          {formatMoneyCents(estimatedTotalCents, currencyCode)}
                        </strong>
                      </div>
                    </div>
                  ) : null}
                  <button
                    type="button"
                    disabled={Boolean(addonsWidget && addonsCfg.enableTermsCheckbox && !termsAccepted)}
                    style={{ width: "100%", border: 0, borderRadius: "9px", padding: "12px 16px", background: design.buttonBgColor, color: design.buttonTextColor, fontSize: "14px", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", marginTop: "2px" }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" d="M7 11V7a5 5 0 0 1 10 0v4" />
                      <rect x="4" y="11" width="16" height="10" rx="2.5" fill="currentColor" />
                      <circle cx="12" cy="15.3" r="1.4" fill={design.buttonBgColor} />
                      <rect x="11.3" y="15.3" width="1.4" height="2.7" rx="0.6" fill={design.buttonBgColor} />
                    </svg>
                    <span>{cfg.checkoutText || "Proceed to Checkout"}</span>
                    <span>→</span>
                  </button>
                  {cartMode !== "FULL_CART" ? (
                    <button type="button" style={{ width: "100%", border: 0, padding: "4px 10px", background: "transparent", color: "#4b5563", fontSize: "12px", fontWeight: 500, cursor: "pointer" }}>
                      {cfg.continueShoppingText || "Continue shopping"}
                    </button>
                  ) : null}
                </div>
                {bottomTrust.map(renderTrustBlock)}
              </div>
            );
          }

          return null;
        })}
        </div>
      </div>
    </div>
  );
}
