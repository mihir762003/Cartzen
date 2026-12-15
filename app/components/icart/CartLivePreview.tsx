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
  const [upsellOpen, setUpsellOpen] = useState(true);
  const [discOpen, setDiscOpen] = useState(false);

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
    cartMode === "FULL_CART" ? "is-full" : "",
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
            {modeShort} · {design.drawerWidthPx}px · {showEmpty ? "Empty" : `${displayItemCount} item(s)`}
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

      <div className="icart-preview-well" style={{ padding: "12px", background: "#f8fafc" }} title={templateName}>
        <div
          className={deviceClass}
          style={{
            background: "#ffffff",
            color: design.textColor,
            width: "100%",
            maxWidth: `${Math.min(520, design.desktopWidthMode === "default" && design.drawerWidthPx === 420 ? 460 : design.drawerWidthPx)}px`,
            minHeight: !hasActiveLines ? "540px" : undefined,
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
                  {showCount ? (
                    <span style={{ minWidth: "22px", height: "22px", padding: "0 7px", borderRadius: "999px", background: `color-mix(in srgb, ${design.accentColor} 10%, #ffffff)`, color: design.accentColor, fontSize: "11.5px", fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", lineHeight: 1 }}>
                      {displayItemCount}
                    </span>
                  ) : null}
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
                  <div style={{ position: "relative", zIndex: 1, display: "grid", gridTemplateColumns: `repeat(${Math.max(1, progressEval.tiers.length)}, minmax(0, 1fr))`, gap: 0 }}>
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
                        <div key={tier.id} style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", padding: "0 4px", minWidth: 0 }}>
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
            if (!hasActiveLines) return null;
            return timerCfg.position !== "after_products" ? <div key={widget.id}>{renderAnnouncement()}</div> : null;
          }

          if (widget.widgetType === "CART_ITEMS") {
            const cfg = widget.configJson as unknown as CartItemsWidgetConfig;
            const upWidget = orderedWidgets.find((w) => w.widgetType === "PRODUCT_UPSELL") ?? widgets.find((w) => w.widgetType === "PRODUCT_UPSELL");
            const recCfg = (upWidget?.configJson ?? {}) as Partial<ProductUpsellWidgetConfig>;
            const pbTiers = progressEval?.tiers ?? [];
            const rawEmpTitle = cfg.emptyCartText || "";
            const empTitle = !rawEmpTitle || /^your cart is currently empty\.?$/i.test(rawEmpTitle.trim()) ? "Your cart is empty" : rawEmpTitle;
            const rawEmpCta = (upWidget && recCfg.shopNowText) || cfg.emptyCartCta || "";
            const empCta = !rawEmpCta || /^(continue shopping|shop now)$/i.test(rawEmpCta.trim()) ? "Shop Now" : rawEmpCta;
            const empSub = recCfg.emptyHeaderText || "Add your favourite items to your cart.";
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
                  background: activeLines.length === 0 ? "#ffffff" : undefined,
                  cursor: "pointer",
                }}
              >
                {activeLines.length === 0 ? (
                  <>
                    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "28px 20px", textAlign: "center", background: "#ffffff" }}>
                      <div
                        aria-hidden="true"
                        style={{
                          width: "152px",
                          height: "152px",
                          borderRadius: "30px",
                          background: `color-mix(in srgb, ${design.accentColor} 6%, #ffffff)`,
                          color: design.accentColor,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                        }}
                      >
                        <svg viewBox="0 0 152 152" width="152" height="152" fill="none">
                          <circle cx="76" cy="76" r="57" stroke="currentColor" strokeOpacity="0.11" strokeWidth="1.2" />
                          <circle cx="76" cy="76" r="43" fill="currentColor" fillOpacity="0.06" />
                          <circle cx="76" cy="79" r="32" fill="#0f172a" fillOpacity="0.06" />
                          <circle cx="76" cy="76" r="32" fill="#ffffff" />
                          <path d="M115 35v8M111 39h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                          <path d="M37 107.5v7M33.5 111h7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.8" />
                          <circle cx="33" cy="59" r="2.2" fill="currentColor" fillOpacity="0.5" />
                          <circle cx="121" cy="90" r="2.4" fill="currentColor" fillOpacity="0.6" />
                          <circle cx="102" cy="123" r="1.8" fill="currentColor" fillOpacity="0.45" />
                          <path
                            d="M64 71.5C64 70.67 64.67 70 65.5 70H86.5C87.33 70 88 70.67 88 71.5L89.6 85.8C89.8 87.55 88.43 89.1 86.67 89.1H65.33C63.57 89.1 62.2 87.55 62.4 85.8L64 71.5Z"
                            fill="currentColor"
                            fillOpacity="0.12"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinejoin="round"
                          />
                          <path d="M70.5 70V67.6C70.5 64.56 72.96 62.1 76 62.1C79.04 62.1 81.5 64.56 81.5 67.6V70" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                        </svg>
                      </div>
                      <h4 style={{ fontSize: "22px", lineHeight: 1.2, fontWeight: 800, letterSpacing: "-0.02em", color: design.headingColor, margin: "22px 0 6px" }}>
                        {empTitle}
                      </h4>
                      <p style={{ fontSize: "13.5px", lineHeight: 1.45, color: "#64748b", margin: "0 auto 22px", maxWidth: "280px" }}>
                        {empSub}
                      </p>
                      <button
                        type="button"
                        style={{ border: 0, borderRadius: "10px", minWidth: "196px", height: "42px", padding: "0 26px", background: design.buttonBgColor, color: design.buttonTextColor, fontSize: "13.5px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "10px", boxShadow: `0 6px 16px color-mix(in srgb, ${design.buttonBgColor} 22%, transparent)` }}
                        onClick={(e) => { e.stopPropagation(); setShowEmpty(false); }}
                      >
                        <span>{empCta}</span>
                        <span aria-hidden="true">→</span>
                      </button>
                    </div>
                    {pbTiers.length > 0 ? (
                      <div style={{ background: "#ffffff", borderTop: "1px solid #eef2f6", padding: "16px 18px 18px" }}>
                        <div style={{ margin: "0 0 10px", fontSize: "10.5px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#475569", textAlign: "left" }}>
                          CART PERKS
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: pbTiers.length === 1 ? "1fr" : "repeat(2, minmax(0, 1fr))", gap: "10px" }}>
                          {pbTiers.map((tier) => {
                            const iconName = tier.rewardType === "FREE_GIFT" ? "gift" : tier.rewardType === "FREE_SHIPPING" ? "truck" : "tag";
                            const valStr = tier.thresholdType === "QUANTITY" ? `${tier.thresholdValue}+ item${tier.thresholdValue === 1 ? "" : "s"}` : `${formatMoneyCents(tier.thresholdValue, currencyCode)}+`;
                            return (
                              <div key={tier.id} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "10px 12px", borderRadius: "12px", background: "#fafcff", border: "1px solid #e6ebf2", boxShadow: "0 1px 2px rgba(15, 23, 42, 0.025)", minWidth: 0, textAlign: "left" }}>
                                <span style={{ width: "34px", height: "34px", borderRadius: "9px", background: `color-mix(in srgb, ${design.accentColor} 10%, #ffffff)`, color: design.accentColor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                                  <EditorIcon name={iconName} size={16} />
                                </span>
                                <span style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}>
                                  <span style={{ fontSize: "12.5px", fontWeight: 700, color: design.headingColor, lineHeight: 1.25, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                    {tier.title}
                                  </span>
                                  <span style={{ fontSize: "11.5px", fontWeight: 500, color: "#64748b", lineHeight: 1.25, marginTop: "2px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                    {valStr}
                                  </span>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "2px 2px 0" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", padding: "2px 2px 0", fontSize: "10.5px", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#475569" }}>
                      <span>IN YOUR CART</span>
                      <span style={{ fontSize: "11.5px", fontWeight: 500, letterSpacing: 0, textTransform: "none", color: "#64748b" }}>
                        {displayItemCount} {displayItemCount === 1 ? "item" : "items"}
                      </span>
                    </div>
                    {displayLines.map((line) => {
                      const lineFin = line.priceCents * line.quantity;
                      const lineOrig = (line.compareAtPriceCents ?? line.priceCents) * line.quantity;
                      const isGift = line.priceCents === 0;
                      return (
                        <div key={`${line.variantId}-${isGift ? "gift" : "item"}`} style={{ display: "grid", gridTemplateColumns: "64px 1fr", gap: "12px", padding: "12px 14px", background: design.cardColor || "#ffffff", borderRadius: "14px", border: "1px solid #e6ebf2", boxShadow: "0 1px 2px rgba(15, 23, 42, 0.025)" }}>
                          <div style={{ width: "64px", height: "64px", borderRadius: "11px", background: "#f4f7fb", border: "1px solid #eef2f6", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", fontSize: "10px", fontWeight: 700, color: "#6b7280" }}>
                            {line.imageUrl ? <img src={line.imageUrl} alt={line.title} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : "IMG"}
                          </div>
                          <div style={{ minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "8px" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
                              <div style={{ minWidth: 0 }}>
                                <strong style={{ fontSize: "13.5px", fontWeight: 700, color: design.headingColor, display: "block", lineHeight: 1.3 }}>{line.title}</strong>
                                <div style={{ fontSize: "11.5px", color: "#64748b", marginTop: "2px" }}>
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
                                    <div style={{ fontSize: "13.5px", fontWeight: 700, color: design.headingColor }}>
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
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: "2px" }}>
                              {isGift ? (
                                <span style={{ marginLeft: "auto", padding: "2px 9px", borderRadius: "999px", background: "#dcfce7", color: "#15803d", fontSize: "11px", fontWeight: 600 }}>
                                  Complimentary
                                </span>
                              ) : (
                                <>
                                  <div style={{ display: "inline-flex", alignItems: "center", border: "1px solid #dfe5ef", borderRadius: "9px", height: "30px", background: "#fff" }}>
                                    <button type="button" onClick={(e) => { e.stopPropagation(); updateLineQty(line.variantId, -1); }} style={{ width: "28px", border: 0, background: "transparent", cursor: "pointer", fontSize: "14px", fontWeight: 600 }}>−</button>
                                    <span style={{ minWidth: "24px", textAlign: "center", fontSize: "12.5px", fontWeight: 600 }}>{line.quantity}</span>
                                    <button type="button" onClick={(e) => { e.stopPropagation(); updateLineQty(line.variantId, 1); }} style={{ width: "28px", border: 0, background: "transparent", cursor: "pointer", fontSize: "14px", fontWeight: 600 }}>+</button>
                                  </div>
                                  <button
                                    type="button"
                                    title="Remove item"
                                    aria-label={`Remove ${line.title}`}
                                    onClick={(e) => { e.stopPropagation(); updateLineQty(line.variantId, -line.quantity); }}
                                    style={{ border: 0, background: "transparent", color: "#64748b", width: "28px", height: "28px", borderRadius: "7px", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}
                                  >
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
                <div style={{ display: "flex", flexDirection: "column", gap: "7px", padding: "9px", borderRadius: "11px", border: "1px solid #e6ebf2", background: "#fff", height: "100%", boxSizing: "border-box" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "9px", minWidth: 0 }}>
                    <div style={{ position: "relative", width: "46px", height: "46px", borderRadius: "8px", background: "#f4f7fb", flexShrink: 0, overflow: "hidden", border: "1px solid #eef2f6", display: "flex", alignItems: "center", justifyContent: "center" }}>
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
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "5px" }}>
                      <div style={{ fontSize: "11.5px", fontWeight: 700, color: design.headingColor, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", lineHeight: 1.25 }}>
                        {prod.title}
                      </div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                        <div style={{ fontSize: "11.5px", fontWeight: 500, color: "#64748b", whiteSpace: "nowrap" }}>
                          {formatMoneyCents(price, currencyCode)}
                          {cmp && cmp > price ? (
                            <span style={{ textDecoration: "line-through", fontWeight: 400, color: "#9ca3af", marginLeft: "4px", fontSize: "10px" }}>
                              {formatMoneyCents(cmp, currencyCode)}
                            </span>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleAddUpsell(prod); }}
                          style={{ width: "auto", border: 0, borderRadius: "7px", padding: "4px 10px", background: `color-mix(in srgb, ${design.accentColor} 10%, #ffffff)`, color: design.accentColor, fontSize: "11px", fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0 }}
                        >
                          {cfg.ctaLabel || "+ Add"}
                        </button>
                      </div>
                    </div>
                  </div>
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
                </div>
              );
            };

            const loopItems = isSlider && eligible.length > 1 ? [...eligible, eligible[0]] : eligible;
            const slideUnitPct = eligible.length <= 1 ? 100 : 50;
            const rawUpHeading = recMode ? cfg.recsHeading : cfg.heading;
            const upHeadingText = !rawUpHeading || /^(complete the look|frequently bought together)$/i.test(rawUpHeading.trim()) ? "You May Also Like" : rawUpHeading;

            return (
              <div
                key={widget.id}
                role="presentation"
                onClick={() => onSelectWidget?.(widget.id)}
                onMouseEnter={() => setSliderPaused(true)}
                onMouseLeave={() => setSliderPaused(false)}
                style={{ outline: boxOutline, margin: "10px 12px 0", padding: "13px 14px", background: "#fff", borderRadius: "14px", border: "1px solid #e6ebf2", boxShadow: "0 1px 2px rgba(15, 23, 42, 0.025)", cursor: "pointer" }}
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
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                    <span style={{ color: design.accentColor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }} aria-hidden="true">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
                        <path d="M20 3v4M22 5h-4" />
                      </svg>
                    </span>
                    <span style={{ fontSize: "13px", fontWeight: 700, color: design.headingColor }}>
                      {upHeadingText}
                    </span>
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
              <div key={widget.id} role="presentation" onClick={() => onSelectWidget?.(widget.id)} style={{ outline: boxOutline, padding: "10px 12px 0", display: "flex", flexDirection: "column", gap: "6px", cursor: "pointer" }}>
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
            const isDiscExpanded = Boolean(discOpen || appliedCode);
            return (
              <div key={widget.id} role="presentation" onClick={() => onSelectWidget?.(widget.id)} style={{ outline: boxOutline, margin: "10px 12px 0", background: "#fff", borderRadius: "14px", border: "1px solid #e6ebf2", boxShadow: "0 1px 2px rgba(15, 23, 42, 0.025)", overflow: "hidden", cursor: "pointer" }}>
                <button
                  type="button"
                  aria-expanded={isDiscExpanded}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectWidget?.(widget.id);
                    setDiscOpen((v) => !v);
                  }}
                  style={{ width: "100%", border: 0, background: "transparent", padding: "12px 14px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", cursor: "pointer", textAlign: "left" }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "9px", fontSize: "13px", fontWeight: 700, color: design.headingColor }}>
                    <span style={{ color: design.accentColor, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <EditorIcon name="tag" size={15} />
                    </span>
                    <span>Add a discount code</span>
                  </span>
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#64748b"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ transform: isDiscExpanded ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 0.2s ease", flexShrink: 0 }}
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
                {isDiscExpanded ? (
                  <div role="presentation" style={{ padding: "0 14px 12px" }} onClick={(e) => e.stopPropagation()}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <input type="text" style={{ flex: 1, borderRadius: "8px", border: "1px solid #e2e8f0", padding: "7px 10px", outline: "none", fontSize: "12.5px", color: design.textColor, background: "#fff" }} value={discountCode} placeholder={cfg.placeholder || "Enter discount code"} onChange={(e) => setDiscountCode(e.target.value)} />
                      <button type="button" onClick={() => setAppliedCode(discountCode.trim() || null)} style={{ border: 0, borderRadius: "8px", padding: "7px 12px", background: design.accentColor, color: "#fff", fontSize: "12px", fontWeight: 600, cursor: "pointer", flexShrink: 0 }}>
                        {cfg.applyButtonText || "Apply"}
                      </button>
                    </div>
                    {appliedCode ? <div style={{ fontSize: "11px", color: "#065f46", marginTop: "6px" }}>Code <strong>{appliedCode}</strong> ready</div> : null}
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
            return (
              <div key={widget.id} style={{ marginTop: "12px", background: "#fff", borderTop: "1px solid #e5e7eb" }}>
                {topTrust.map(renderTrustBlock)}
                <div role="presentation" onClick={() => onSelectWidget?.(widget.id)} style={{ outline: boxOutline, padding: "12px 16px 14px", display: "flex", flexDirection: "column", gap: "8px", cursor: "pointer" }}>
                  {progressEval?.discountBreakdown?.length ? (
                    <>
                      {progressEval.discountBreakdown.map((item) => (
                        <div key={item.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", fontSize: "12px", color: "#4b5563" }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", minWidth: 0, flex: 1 }}>
                            <span style={{ color: design.savingsTextColor ?? "#059669", display: "inline-flex", flexShrink: 0 }}>
                              <EditorIcon name="tag" size={12} />
                            </span>
                            <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                              {item.title}
                            </span>
                          </span>
                          <span style={{ color: design.savingsTextColor ?? "#059669", fontWeight: 600, flexShrink: 0 }}>
                            -{formatMoneyCents(item.amountCents, currencyCode)}
                          </span>
                        </div>
                      ))}
                      {appliedCode ? (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", fontSize: "12px", color: "#4b5563" }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", minWidth: 0, flex: 1 }}>
                            <span style={{ color: design.savingsTextColor ?? "#059669", display: "inline-flex", flexShrink: 0 }}>
                              <EditorIcon name="tag" size={12} />
                            </span>
                            <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                              {appliedCode}
                            </span>
                          </span>
                          <span style={{ color: design.savingsTextColor ?? "#059669", fontWeight: 600, flexShrink: 0 }}>
                            Code ready
                          </span>
                        </div>
                      ) : null}
                    </>
                  ) : appliedCode || tierDiscountCents > 0 ? (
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
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", marginTop: "6px" }}>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ fontSize: "14.5px", fontWeight: 700, color: design.headingColor, display: "block", lineHeight: 1.25 }}>Subtotal</strong>
                        <div style={{ fontSize: "11.5px", color: "#64748b", marginTop: "3px", lineHeight: 1.3 }}>
                          Shipping and taxes calculated at checkout.
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "baseline", gap: "6px", flexShrink: 0 }}>
                        {totalSavingsCents > 0 ? (
                          <span style={{ fontSize: "12px", textDecoration: "line-through", color: "#9ca3af" }}>
                            {formatMoneyCents(preTotalCents, currencyCode)}
                          </span>
                        ) : null}
                        <strong style={{ fontSize: "20px", fontWeight: 800, letterSpacing: "-0.02em", color: design.headingColor, lineHeight: 1.15 }}>
                          {formatMoneyCents(estimatedTotalCents, currencyCode)}
                        </strong>
                      </div>
                    </div>
                  ) : null}
                  <button
                    type="button"
                    disabled={Boolean(addonsWidget && addonsCfg.enableTermsCheckbox && !termsAccepted)}
                    style={{ width: "100%", height: "46px", border: 0, borderRadius: "12px", padding: "0 18px", background: design.buttonBgColor, color: design.buttonTextColor, fontSize: "14px", fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", marginTop: "14px", boxShadow: `0 6px 16px color-mix(in srgb, ${design.buttonBgColor} 22%, transparent)` }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                    <span>{!cfg.checkoutText || /^proceed to checkout$/i.test(cfg.checkoutText.trim()) ? "Checkout" : cfg.checkoutText}</span>
                  </button>
                  {cartMode !== "FULL_CART" ? (
                    <button type="button" style={{ width: "100%", border: 0, padding: "4px 10px", marginTop: "8px", background: "transparent", color: design.accentColor, fontSize: "12.5px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "6px" }}>
                      <span aria-hidden="true">←</span>
                      <span>{!cfg.continueShoppingText || /^continue shopping$/i.test(cfg.continueShoppingText.trim()) ? "Continue Shopping" : cfg.continueShoppingText}</span>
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
