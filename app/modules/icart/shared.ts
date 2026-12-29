export const CART_MODES = ["SLIDE_DRAWER", "POPUP_CART", "FULL_CART"] as const;
export type CartModeValue = (typeof CART_MODES)[number];

export const CART_MODE_LABELS: Record<CartModeValue, string> = {
  SLIDE_DRAWER: "Slide Cart Drawer",
  POPUP_CART: "Cart Popup Modal",
  FULL_CART: "Full Cart Page",
};

export const CART_STATUSES = ["DRAFT", "ACTIVE"] as const;

export const CART_REPORTING_WINDOWS = [7, 30, 90] as const;

export function parseCartReportingDays(value: unknown, fallback: 7 | 30 = 30) {
  return CART_REPORTING_WINDOWS.find((days) => value === days || value === String(days)) ?? fallback;
}
export type CartStatusValue = (typeof CART_STATUSES)[number];

export const CART_WIDGET_TYPES = [
  "HEADER",
  "PROGRESS_BAR",
  "CART_ITEMS",
  "PRODUCT_UPSELL",
  "CHECKOUT_ADDONS",
  "DISCOUNT_BOX",
  "COUNTDOWN_TIMER",
  "TRUST_BADGES",
  "CHECKOUT_BUTTON",
] as const;
export type CartWidgetTypeValue = (typeof CART_WIDGET_TYPES)[number];

export const CART_WIDGET_META: Record<
  CartWidgetTypeValue,
  { label: string; description: string; badge: string }
> = {
  HEADER: {
    label: "Cart Header",
    description: "Title, live item count badge, and optional promo notice.",
    badge: "Header",
  },
  PROGRESS_BAR: {
    label: "Rewards Progress Bar",
    description:
      "Multi-tier bar for Free Shipping, discounts, and Auto Free Gifts.",
    badge: "Rewards",
  },
  CART_ITEMS: {
    label: "Cart Line Items",
    description: "Product thumbnails, quantity stepper, remove & savings.",
    badge: "Items",
  },
  PRODUCT_UPSELL: {
    label: "Cart Upsells",
    description: "Recommended 1-click add-ons with live Shopify variants.",
    badge: "Upsell",
  },
  CHECKOUT_ADDONS: {
    label: "Protection, Note & Terms",
    description: "Optional shipping protection, delivery notes & T&C checkbox.",
    badge: "Add-ons",
  },
  DISCOUNT_BOX: {
    label: "Promo Code Box",
    description: "Allow shoppers to pre-apply discount codes at checkout.",
    badge: "Promo",
  },
  COUNTDOWN_TIMER: {
    label: "Urgency Timer",
    description: "Session reservation countdown banner inside the drawer.",
    badge: "Timer",
  },
  TRUST_BADGES: {
    label: "Trust & Payments",
    description: "Security guarantee copy and accepted payment icons.",
    badge: "Trust",
  },
  CHECKOUT_BUTTON: {
    label: "Checkout Footer",
    description: "Estimated savings, live subtotal & primary Checkout CTA.",
    badge: "Checkout",
  },
};

export interface ShopifyCartVariant {
  id: string;
  title: string;
  priceCents: number;
  compareAtPriceCents: number | null;
  availableForSale: boolean;
  inventoryQuantity: number | null;
  imageUrl: string | null;
}

export interface CartUpsellProductSpec {
  shopifyProductId: string;
  title: string;
  handle: string;
  imageUrl: string | null;
  priceCents: number;
  compareAtPriceCents: number | null;
  variants: ShopifyCartVariant[];
}

export interface ProgressTierSpec {
  id: string;
  title: string;
  rewardType: "FREE_SHIPPING" | "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_GIFT";
  thresholdType: "SUBTOTAL" | "QUANTITY";
  thresholdValue: number; // cents when SUBTOTAL, integer count when QUANTITY
  discountValue: number; // % integer or fixed cents
  giftProductId?: string | null;
  giftVariantId?: string | null;
  giftTitle?: string | null;
  giftImageUrl?: string | null;
  rewardDescription?: string;
  titleBeforeAchieving?: string;
}

export interface HeaderWidgetConfig {
  heading: string;
  announcementText: string;
  showItemCount: boolean;
  height?: "slim" | "tall";
  bottomBorder?: "none" | "thin";
  headerBgColor?: string;
  titleMode?: "inherit" | "logo" | "custom";
  brandLogoUrl?: string;
  alignment?: "side" | "center" | "right";
  headingElement?: "h2" | "h3" | "h4";
  closeButtonLocation?: "left" | "right";
  closeBgColor?: string;
  closeIconColor?: string;
  headerTitleSizePx?: number;
  headerTitleColor?: string;
}

export interface ProgressBarWidgetConfig {
  tiers: ProgressTierSpec[];
  barColor: string;
  trackColor: string;
  autoAddFreeGift: boolean;
  showOnEmptyCart?: boolean;
  completeIconColor?: string;
  incompleteIconColor?: string;
  completionText?: string;
  defaultMessage?: string;
  unlockedMessage?: string;
  appearance?: "classic" | "bubbles" | "journey";
  showIcons?: boolean;
  showEmojis?: boolean;
  /** Diameter of the tier icon markers. */
  iconSizePx?: number;
  calculationMode?: "CART_TOTAL" | "SUBTOTAL_BEFORE_DISCOUNT" | "QUANTITY";
}

export type EmptyCartIconType =
  | "bag"
  | "cart"
  | "gift"
  | "sparkles"
  | "heart"
  | "package"
  | "tag"
  | "custom";

export interface CartItemsWidgetConfig {
  showCompareAtPrice: boolean;
  allowVariantChange: boolean;
  showSubtotalSavings: boolean;
  showQuantitySelector?: boolean;
  showUnitPrice?: boolean;
  itemsHeadingText?: string;
  freeLabel?: string;
  complimentaryLabel?: string;
  imageSizePx?: number;
  itemSpacingPx?: number;
  itemTextColor?: string;
  itemSecondaryColor?: string;
  emptyCartText: string;
  emptyCartSubtext?: string;
  emptyCartCta: string;
  showEmptyCta?: boolean;
  emptyCartCtaAction?: "link" | "close";
  emptyCartCtaUrl?: string;
  emptyCartCtaBgColor?: string;
  emptyCartCtaTextColor?: string;
  emptyCartCtaBorderColor?: string;
  emptyCartCtaRadiusPx?: number;
  emptyCartIcon?: EmptyCartIconType;
  emptyCartCustomIconUrl?: string;
  emptyCartIconColor?: string;
  emptyCartIconBgColor?: string;
  emptyCartBadgeBgColor?: string;
  showEmptyOrbitalDecor?: boolean;
  showEmptyCartBanner?: boolean;
  emptyCartBannerText?: string;
  showEmptyPerks?: boolean;
  emptyPerksHeading?: string;
  emptyCartProducts?: CartUpsellProductSpec[];
  emptyCartProductsHeading?: string;
  emptyCartAutoplay?: boolean;
  emptyCartAutoplayIntervalSec?: number;
}

export const UPSELL_STYLE_COLORS = [
  ["titleColor", "Title"],
  ["buttonColor", "Button"],
  ["buttonTextColor", "Button text"],
  ["backgroundColor", "Background"],
  ["textColor", "Text"],
  ["secondaryColor", "Secondary text"],
  ["arrowsColor", "Arrows"],
  ["badgeColor", "Badge"],
  ["badgeTextColor", "Badge text"],
] as const;

export interface ProductUpsellWidgetConfig {
  showSavingsBadge?: boolean;
  titleAlignment?: "left" | "center" | "right";
  titleSizePx?: number;
  colors?: Partial<Record<(typeof UPSELL_STYLE_COLORS)[number][0], string>>;
  heading: string;
  sourceMode?: "related" | "manual";
  showInEmptyCart?: boolean;
  layout: "carousel" | "list" | "grid";
  autoplaySlider?: boolean;
  autoplayIntervalSec?: number;
  ctaLabel: string;
  hideIfInCart: boolean;
  minCartCents: number;
  maxItemsToShow: number;
  products: CartUpsellProductSpec[];
  emptyHeaderText?: string;
  enableShopNowButton?: boolean;
  shopNowText?: string;
  shopNowUrl?: string;
  recsHeading?: string;
  recsMaxItems?: number;
  defaultOpen?: boolean;
}

/** No selling plan is applied yet, so the Subscribe & Save toggle stays hidden. */
export const SUBSCRIPTIONS_AVAILABLE = false;

export interface CheckoutAddonsWidgetConfig {
  enableShippingProtection: boolean;
  protectionTitle: string;
  protectionPriceCents: number;
  protectionVariantId: string | null;
  enableProductAddon?: boolean;
  productAddonTitle?: string;
  productAddonSubtitle?: string;
  productAddonPriceCents?: number;
  productAddonVariantId?: string | null;
  includeAddonsInCount?: boolean;
  includeAddonTracking?: boolean;
  enableSubscriptionUpgrade?: boolean;
  subscriptionDiscountPct?: number;
  subscriptionLabel?: string;
  overridePlanOptionsText?: boolean;
  preventDowngrades?: boolean;
  enableOrderNote: boolean;
  noteTitle?: string;
  orderNotePlaceholder: string;
  notePlacement?: "top_footer" | "below_items" | "bottom_footer";
  enableTermsCheckbox: boolean;
  termsLabel: string;
}

export interface DiscountBoxWidgetConfig {
  headingText?: string;
  placeholder: string;
  applyButtonText: string;
  defaultOpen?: boolean;
}

export interface CountdownTimerWidgetConfig {
  clearCartOnExpiry?: boolean;
  resetOnAdd?: boolean;
  minutes: number;
  messageTemplate: string; // e.g. "Your products are reserved for {TIMER} minutes!"
  height?: "slim" | "normal" | "thick";
  position?: "before_products" | "after_products";
  fontSizePx?: number;
  bgColor?: string;
  borderColor?: string;
  textColor?: string;
  appearance?: "classic" | "flip";
}

export interface TrustBadge {
  id: string;
  title: string;
  subtitle?: string;
  icon: "truck" | "returns" | "shield" | "payment";
}

export const DEFAULT_TRUST_BADGES: TrustBadge[] = [
  { id: "shipping", title: "Fast Shipping", subtitle: "Tracked delivery", icon: "truck" },
  { id: "returns", title: "Easy Returns", subtitle: "Hassle-free support", icon: "returns" },
  { id: "guarantee", title: "Secure Checkout", subtitle: "Protected checkout", icon: "shield" },
];

export function resolveTrustBadgesWithProgress(
  badges: TrustBadge[] | undefined,
  tiers: ProgressTierSpec[] | undefined,
  currencyCode?: string | null,
): TrustBadge[] {
  const list = Array.isArray(badges) ? badges : DEFAULT_TRUST_BADGES;
  const freeShipTier = (tiers ?? []).find(
    (t) => t.rewardType === "FREE_SHIPPING",
  );
  if (!freeShipTier) return list;

  const formattedThresh = formatMoneyCents(
    freeShipTier.thresholdValue || 0,
    currencyCode,
  ).replace(/\.00(?=\s*$)/, "");
  const thresholdLabel =
    freeShipTier.thresholdType === "QUANTITY"
      ? `${freeShipTier.thresholdValue}+ item${freeShipTier.thresholdValue === 1 ? "" : "s"}`
      : `Orders ${formattedThresh}+`;

  return list.map((badge) => {
    if (badge.id !== "shipping") return badge;
    const isDefaultCopy =
      !badge.subtitle ||
      badge.subtitle === "Tracked delivery" ||
      /^Orders\s+/i.test(badge.subtitle);
    if (!isDefaultCopy) return badge;
    return {
      ...badge,
      title: !badge.title || badge.title === "Fast Shipping" ? "Free Shipping" : badge.title,
      subtitle: thresholdLabel,
    };
  });
}

export interface TrustBadgesWidgetConfig {
  badges?: TrustBadge[];
  belowCheckout?: boolean;
  badgeBackgroundColor?: string;
  badgeTextColor?: string;
  badgeIconSizePx?: number;
  badgeTextSizePx?: number;
  badgesText: string;
  showTrustBar?: boolean;
  showPaymentIcons: boolean;
  paymentGateways?: string[];
  onlyAcceptedPayments?: boolean;
  expressCheckoutHeading?: string;
  autoplayPaymentSlider?: boolean;
  paymentMarqueeMode?: "auto" | "marquee" | "grid";
  paymentMarqueeSpeedSec?: number;
  presetStyle?: "benefits_bar" | "payment_pills" | "custom";
  badgeImageUrl?: string;
  position?: "top" | "bottom";
  customHtml: string;
}

export interface CheckoutButtonWidgetConfig {
  checkoutText: string;
  continueShoppingText: string;
  subtotalLabel?: string;
  shippingTaxesNote?: string;
  shippingLabel?: string;
  freeLabel?: string;
  showContinueShopping?: boolean;
  showViewCartLink: boolean;
  showEstimatedSavings: boolean;
}

export type StickyIconStyle = "bag" | "tote" | "cart" | "custom";
export type StickyPosition =
  | "bottom-right"
  | "bottom-left"
  | "middle-right"
  | "top-right"
  | "top-left";
export type StickyDevice = "all" | "desktop" | "mobile";

export const GOOGLE_FONT_OPTIONS = [
  "Poppins",
  "Inter",
  "DM Sans",
  "Plus Jakarta Sans",
  "Montserrat",
  "Lato",
  "Open Sans",
  "Roboto",
  "Nunito",
  "Raleway",
  "Work Sans",
  "Outfit",
  "Manrope",
  "Syne",
  "Playfair Display",
] as const;

export const DEFAULT_CART_FONT_FAMILY = "Poppins";

export function normalizeGoogleFontFamily(raw: unknown): string {
  const val = typeof raw === "string" ? raw.trim() : "";
  return (GOOGLE_FONT_OPTIONS as readonly string[]).includes(val)
    ? val
    : DEFAULT_CART_FONT_FAMILY;
}

export function cartFontStack(fontFamily?: string, inheritThemeFonts?: boolean): string {
  if (inheritThemeFonts) return "inherit";
  const fam = normalizeGoogleFontFamily(fontFamily);
  return `'${fam}', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
}

export function googleFontsCssHref(families: readonly string[] = GOOGLE_FONT_OPTIONS): string {
  const q = families
    .map((f) => `family=${encodeURIComponent(f)}:wght@400;500;600;700`)
    .join("&");
  return `https://fonts.googleapis.com/css2?${q}&display=swap`;
}

export interface CartDesignConfig {
  drawerWidgetOrder?: CartWidgetTypeValue[];
  drawerWidthPx: number;
  desktopWidthMode?: "default" | "narrow" | "wide";
  mobileWidthMode?: "full" | "compact";
  mobileDrawerPosition?: "drawer" | "bottom";
  inheritThemeFonts?: boolean;
  fontFamily?: string;
  showStrikethroughPrices?: boolean;
  enableSubtotalLine?: boolean;
  showDiscountRows?: boolean;
  footerBgColor?: string;
  footerTextColor?: string;
  footerSpacingPx?: number;
  backgroundColor: string;
  cardColor: string;
  textColor: string;
  headingColor: string;
  accentColor: string;
  savingsTextColor?: string;
  buttonBgColor: string;
  buttonTextColor: string;
  borderColor: string;
  autoOpenOnAdd: boolean;
  stickyCartEnabled: boolean;
  stickyCartPosition: StickyPosition;
  stickyCartBgColor: string;
  stickyCartIconStyle?: StickyIconStyle;
  stickyCartCustomIconUrl?: string;
  stickyCartIconColor?: string;
  stickyCartBadgeBgColor?: string;
  stickyCartBadgeTextColor?: string;
  stickyCartDevice?: StickyDevice;
}

export const DEFAULT_CART_DESIGN: CartDesignConfig = {
  drawerWidthPx: 460,
  desktopWidthMode: "default",
  mobileWidthMode: "full",
  mobileDrawerPosition: "drawer",
  inheritThemeFonts: false,
  fontFamily: DEFAULT_CART_FONT_FAMILY,
  showStrikethroughPrices: true,
  enableSubtotalLine: true,
  backgroundColor: "#f8faf8",
  cardColor: "#ffffff",
  textColor: "#414942",
  headingColor: "#191c1b",
  accentColor: "#144227",
  savingsTextColor: "#144227",
  buttonBgColor: "#144227",
  buttonTextColor: "#ffffff",
  borderColor: "#e2e7e1",
  autoOpenOnAdd: true,
  stickyCartEnabled: true,
  stickyCartPosition: "bottom-right",
  stickyCartBgColor: "#144227",
  stickyCartIconStyle: "bag",
  stickyCartCustomIconUrl: "",
  stickyCartIconColor: "#ffffff",
  stickyCartBadgeBgColor: "#191c1b",
  stickyCartBadgeTextColor: "#ffffff",
  stickyCartDevice: "all",
};

export interface StoreTriggeredDiscount {
  id: string;
  code: string;
  title: string;
  status: "DRAFT" | "ACTIVE";
  applicationMethod?: "CODE" | "AUTOMATIC";
  triggerMinCents: number;
  rewardType: "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_GIFT" | "FREE_SHIPPING";
  rewardValue: number;
  giftProductId?: string | null;
  giftVariantId?: string | null;
  giftTitle?: string | null;
  shopifyDiscountId?: string | null;
  syncVersion?: number;
}

export function resolveTriggeredDiscountMethod(
  d: Pick<StoreTriggeredDiscount, "applicationMethod" | "rewardType">,
): "CODE" | "AUTOMATIC" {
  if (d.rewardType === "FREE_GIFT") return "AUTOMATIC";
  return d.applicationMethod === "AUTOMATIC" ? "AUTOMATIC" : "CODE";
}

export interface DiscountCombinations {
  productDiscounts: boolean;
  orderDiscounts: boolean;
  shippingDiscounts: boolean;
}

export interface ShopICartMeta {
  discountCombinations: DiscountCombinations;
  triggeredDiscounts: StoreTriggeredDiscount[];
  stickyCustomCss: string;
}

export const DEFAULT_SHOP_ICART_META: ShopICartMeta = {
  discountCombinations: {
    productDiscounts: true,
    orderDiscounts: true,
    shippingDiscounts: true,
  },
  triggeredDiscounts: [],
  stickyCustomCss: "",
};

export function parseShopICartMeta(raw: unknown): ShopICartMeta {
  if (!raw || typeof raw !== "object") return DEFAULT_SHOP_ICART_META;
  const o = raw as Record<string, unknown>;
  const dc = (o.discountCombinations ?? {}) as Record<string, unknown>;
  const td = Array.isArray(o.triggeredDiscounts) ? o.triggeredDiscounts : [];
  return {
    discountCombinations: {
      productDiscounts: dc.productDiscounts === undefined ? true : Boolean(dc.productDiscounts),
      orderDiscounts: dc.orderDiscounts !== false,
      shippingDiscounts: dc.shippingDiscounts !== false,
    },
    triggeredDiscounts: td.map((item) => {
      const rec = (item ?? {}) as Record<string, unknown>;
      const rewardType = String(rec.rewardType || "PERCENTAGE") as StoreTriggeredDiscount["rewardType"];
      const method = rewardType === "FREE_GIFT"
        ? "AUTOMATIC"
        : rec.applicationMethod === "AUTOMATIC"
          ? "AUTOMATIC"
          : "CODE";
      return {
        ...(rec as unknown as StoreTriggeredDiscount),
        rewardType,
        applicationMethod: method,
      };
    }),
    stickyCustomCss: typeof o.stickyCustomCss === "string" ? o.stickyCustomCss : "",
  };
}

export function parseCartDesign(raw: unknown): CartDesignConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_CART_DESIGN;
  const o = raw as Record<string, unknown>;
  const str = (k: keyof CartDesignConfig, fb: string) =>
    typeof o[k] === "string" && String(o[k]).trim() ? String(o[k]).trim() : fb;
  const pos = str("stickyCartPosition", DEFAULT_CART_DESIGN.stickyCartPosition);
  const validPos: StickyPosition =
    pos === "bottom-left" ||
    pos === "middle-right" ||
    pos === "top-right" ||
    pos === "top-left"
      ? pos
      : "bottom-right";
  const iconStyle = str("stickyCartIconStyle", "bag");
  const dev = str("stickyCartDevice", "all");
  const dMode = str("desktopWidthMode", "default");
  const mMode = str("mobileWidthMode", "full");
  const mPos = str("mobileDrawerPosition", "drawer");
  return {
    showDiscountRows: o.showDiscountRows !== false,
    ...(typeof o.footerBgColor === "string" && /^#[0-9a-f]{6}$/i.test(o.footerBgColor) ? { footerBgColor: o.footerBgColor } : {}),
    ...(typeof o.footerTextColor === "string" && /^#[0-9a-f]{6}$/i.test(o.footerTextColor) ? { footerTextColor: o.footerTextColor } : {}),
    ...(typeof o.footerSpacingPx === "number" && Number.isFinite(o.footerSpacingPx) ? { footerSpacingPx: Math.max(0, Math.min(50, o.footerSpacingPx)) } : {}),
    ...(Array.isArray(o.drawerWidgetOrder) ? {
      drawerWidgetOrder: o.drawerWidgetOrder.filter((type): type is CartWidgetTypeValue => CART_WIDGET_TYPES.includes(type)),
    } : {}),
    drawerWidthPx:
      typeof o.drawerWidthPx === "number" && o.drawerWidthPx >= 320 && o.drawerWidthPx <= 640
        ? Math.round(o.drawerWidthPx)
        : DEFAULT_CART_DESIGN.drawerWidthPx,
    desktopWidthMode: dMode === "narrow" || dMode === "wide" ? dMode : "default",
    mobileWidthMode: mMode === "compact" ? "compact" : "full",
    mobileDrawerPosition: mPos === "bottom" ? "bottom" : "drawer",
    inheritThemeFonts: Boolean(o.inheritThemeFonts),
    fontFamily: normalizeGoogleFontFamily(o.fontFamily),
    showStrikethroughPrices: o.showStrikethroughPrices !== false,
    enableSubtotalLine: o.enableSubtotalLine !== false,
    backgroundColor: str("backgroundColor", DEFAULT_CART_DESIGN.backgroundColor),
    cardColor: str("cardColor", DEFAULT_CART_DESIGN.cardColor),
    textColor: str("textColor", DEFAULT_CART_DESIGN.textColor),
    headingColor: str("headingColor", DEFAULT_CART_DESIGN.headingColor),
    accentColor: str("accentColor", DEFAULT_CART_DESIGN.accentColor),
    savingsTextColor: str("savingsTextColor", DEFAULT_CART_DESIGN.savingsTextColor ?? "#008060"),
    buttonBgColor: str("buttonBgColor", DEFAULT_CART_DESIGN.buttonBgColor),
    buttonTextColor: str("buttonTextColor", DEFAULT_CART_DESIGN.buttonTextColor),
    borderColor: str("borderColor", DEFAULT_CART_DESIGN.borderColor),
    autoOpenOnAdd:
      typeof o.autoOpenOnAdd === "boolean"
        ? o.autoOpenOnAdd
        : DEFAULT_CART_DESIGN.autoOpenOnAdd,
    stickyCartEnabled:
      typeof o.stickyCartEnabled === "boolean"
        ? o.stickyCartEnabled
        : DEFAULT_CART_DESIGN.stickyCartEnabled,
    stickyCartPosition: validPos,
    stickyCartBgColor: str("stickyCartBgColor", DEFAULT_CART_DESIGN.stickyCartBgColor),
    stickyCartIconStyle:
      iconStyle === "tote" || iconStyle === "cart" || iconStyle === "custom" ? iconStyle : "bag",
    stickyCartCustomIconUrl: str("stickyCartCustomIconUrl", ""),
    stickyCartIconColor: str("stickyCartIconColor", "#ffffff"),
    stickyCartBadgeBgColor: str("stickyCartBadgeBgColor", "#111827"),
    stickyCartBadgeTextColor: str("stickyCartBadgeTextColor", "#ffffff"),
    stickyCartDevice: dev === "desktop" || dev === "mobile" ? dev : "all",
  };
}

export function defaultWidgetConfig(type: CartWidgetTypeValue): Record<string, unknown> {
  switch (type) {
    case "HEADER":
      return {
        heading: "Your Shopping Cart",
        announcementText: "",
        showItemCount: true,
      } satisfies HeaderWidgetConfig;
    case "PROGRESS_BAR":
      return {
        barColor: "#144227",
        trackColor: "#e6e9e7",
        completeIconColor: "#144227",
        incompleteIconColor: "#6b7280",
        autoAddFreeGift: true,
        iconSizePx: 34,
        tiers: [
          {
            id: "tier-shipping",
            title: "Free Shipping",
            rewardType: "FREE_SHIPPING",
            thresholdType: "SUBTOTAL",
            thresholdValue: 10000,
            discountValue: 0,
          },
        ],
      } satisfies ProgressBarWidgetConfig;
    case "CART_ITEMS":
      return {
        showCompareAtPrice: true,
        allowVariantChange: true,
        showSubtotalSavings: true,
        emptyCartText: "Your cart is empty",
        emptyCartSubtext: "Add your favourite items to your cart.",
        emptyCartCta: "Shop Now",
        showEmptyCta: true,
        emptyCartCtaAction: "link",
        emptyCartCtaUrl: "/collections",
        emptyCartCtaRadiusPx: 99,
        emptyCartIcon: "bag",
        showEmptyOrbitalDecor: true,
        showEmptyCartBanner: true,
        emptyCartBannerText: "FREE SHIPPING & GIFTS UNLOCK AS YOU SHOP!",
        showEmptyPerks: true,
        emptyPerksHeading: "CART PERKS",
        emptyCartProducts: [],
        emptyCartProductsHeading: "You May Also Like",
        emptyCartAutoplay: true,
        emptyCartAutoplayIntervalSec: 3,
      } satisfies CartItemsWidgetConfig;
    case "PRODUCT_UPSELL":
      return {
        heading: "You May Also Like",
        sourceMode: "related",
        showInEmptyCart: false,
        layout: "carousel",
        autoplaySlider: true,
        autoplayIntervalSec: 3,
        ctaLabel: "+ Add",
        hideIfInCart: true,
        minCartCents: 0,
        maxItemsToShow: 4,
        products: [],
      } satisfies ProductUpsellWidgetConfig;
    case "CHECKOUT_ADDONS":
      return {
        enableShippingProtection: false,
        protectionTitle: "Package Protection",
        protectionPriceCents: 299,
        protectionVariantId: null,
        enableOrderNote: false,
        orderNotePlaceholder: "Add delivery instructions or gift message...",
        enableTermsCheckbox: false,
        termsLabel: "I agree to the terms & conditions",
      } satisfies CheckoutAddonsWidgetConfig;
    case "DISCOUNT_BOX":
      return {
        placeholder: "Enter promo / discount code",
        applyButtonText: "Apply",
      } satisfies DiscountBoxWidgetConfig;
    case "COUNTDOWN_TIMER":
      return {
        minutes: 10,
        messageTemplate: "Your cart is reserved for {{time}}",
      } satisfies CountdownTimerWidgetConfig;
    case "TRUST_BADGES":
      return {
        badgesText: "Verified & Secure Checkout",
        showPaymentIcons: true,
        paymentGateways: [],
        onlyAcceptedPayments: true,
        customHtml: "",
      } satisfies TrustBadgesWidgetConfig;
    case "CHECKOUT_BUTTON":
      return {
        checkoutText: "Checkout",
        continueShoppingText: "Continue Shopping",
        showContinueShopping: true,
        showViewCartLink: false,
        showEstimatedSavings: true,
      } satisfies CheckoutButtonWidgetConfig;
  }
}

export function getCurrencySymbol(
  currencyCode?: string | null,
  locale?: string,
): string {
  const code = currencyCode?.trim();
  if (!code) return "";
  try {
    const parts = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
    }).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value ?? code;
  } catch {
    return code;
  }
}

export function formatMoneyCents(
  cents: number,
  currencyCode?: string | null,
  locale?: string,
): string {
  const code = currencyCode?.trim();
  if (code) {
    try {
      return new Intl.NumberFormat(locale, {
        style: "currency",
        currency: code,
      }).format(cents / 100);
    } catch {
      return `${code} ${(cents / 100).toFixed(2)}`;
    }
  }
  try {
    return new Intl.NumberFormat(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  } catch {
    return (cents / 100).toFixed(2);
  }
}

export interface EvaluatedTriggeredDiscountItem {
  id: string;
  code: string;
  title: string;
  method: "CODE" | "AUTOMATIC";
  rewardType: StoreTriggeredDiscount["rewardType"];
  amountCents: number;
}

export interface TriggeredDiscountsEvalResult {
  appliedItems: EvaluatedTriggeredDiscountItem[];
  totalDiscountCents: number;
  freeShippingUnlocked: boolean;
  matchedCodeRule: StoreTriggeredDiscount | null;
  matchedCodeUnlocked: boolean;
  shortfallCents: number;
  matchedCodeAmountCents: number;
}

export function evaluateTriggeredDiscounts(params: {
  discounts: StoreTriggeredDiscount[];
  paidSubtotalCents: number;
  enteredCode?: string | null;
  existingDiscountCents?: number;
  fxRate?: number;
}): TriggeredDiscountsEvalResult {
  const { discounts, paidSubtotalCents, enteredCode = "", existingDiscountCents = 0, fxRate = 1 } = params;
  const active = (discounts || []).filter((d) => d.status === "ACTIVE");
  const normEntered = String(enteredCode ?? "").trim().toUpperCase();

  let runningDisc = Math.max(0, Math.round(existingDiscountCents));
  let totalDiscountCents = 0;
  let freeShippingUnlocked = false;
  const appliedItems: EvaluatedTriggeredDiscountItem[] = [];

  const calcAmt = (rule: StoreTriggeredDiscount) => {
    const remaining = Math.max(0, paidSubtotalCents - runningDisc);
    if (remaining <= 0) return 0;
    let raw = 0;
    if (rule.rewardType === "PERCENTAGE" && rule.rewardValue > 0) {
      raw = Math.round((remaining * Math.min(95, Number(rule.rewardValue))) / 100);
    } else if (rule.rewardType === "FIXED_AMOUNT" && rule.rewardValue > 0) {
      raw = Math.round(Number(rule.rewardValue) * fxRate);
    }
    return Math.max(0, Math.min(remaining, raw));
  };

  for (const rule of active) {
    if (resolveTriggeredDiscountMethod(rule) !== "AUTOMATIC") continue;
    const minCents = Math.round(Math.max(0, Number(rule.triggerMinCents || 0)) * fxRate);
    if (paidSubtotalCents < minCents || paidSubtotalCents <= 0) continue;
    if (rule.rewardType === "FREE_SHIPPING") {
      freeShippingUnlocked = true;
      continue;
    }
    const amt = calcAmt(rule);
    if (amt > 0) {
      runningDisc += amt;
      totalDiscountCents += amt;
      appliedItems.push({
        id: `trig-${rule.id}`,
        code: rule.code,
        title: rule.title || rule.code || "Cart Discount",
        method: "AUTOMATIC",
        rewardType: rule.rewardType,
        amountCents: amt,
      });
    }
  }

  let matchedCodeRule: StoreTriggeredDiscount | null = null;
  let matchedCodeUnlocked = false;
  let shortfallCents = 0;
  let matchedCodeAmountCents = 0;

  if (normEntered) {
    matchedCodeRule =
      active.find(
        (d) =>
          resolveTriggeredDiscountMethod(d) === "CODE" &&
          String(d.code || "").trim().toUpperCase() === normEntered,
      ) ?? null;

    if (matchedCodeRule) {
      const minCents = Math.round(Math.max(0, Number(matchedCodeRule.triggerMinCents || 0)) * fxRate);
      if (paidSubtotalCents > 0 && paidSubtotalCents >= minCents) {
        matchedCodeUnlocked = true;
        if (matchedCodeRule.rewardType === "FREE_SHIPPING") {
          freeShippingUnlocked = true;
        } else {
          matchedCodeAmountCents = calcAmt(matchedCodeRule);
          if (matchedCodeAmountCents > 0) {
            runningDisc += matchedCodeAmountCents;
            totalDiscountCents += matchedCodeAmountCents;
            appliedItems.push({
              id: `code-${matchedCodeRule.id}`,
              code: matchedCodeRule.code,
              title: matchedCodeRule.code || matchedCodeRule.title,
              method: "CODE",
              rewardType: matchedCodeRule.rewardType,
              amountCents: matchedCodeAmountCents,
            });
          }
        }
      } else {
        shortfallCents = Math.max(0, minCents - paidSubtotalCents);
      }
    }
  }

  return {
    appliedItems,
    totalDiscountCents,
    freeShippingUnlocked,
    matchedCodeRule,
    matchedCodeUnlocked,
    shortfallCents,
    matchedCodeAmountCents,
  };
}
