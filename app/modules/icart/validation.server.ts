import { z } from "zod";

import {
  CART_STATUSES,
  CART_WIDGET_TYPES,
  UPSELL_STYLE_COLORS,
  DEFAULT_CART_DESIGN,
  normalizeGoogleFontFamily,
  type CartDesignConfig,
  type CartModeValue,
  type CartStatusValue,
  type CartUpsellProductSpec,
  type CartWidgetTypeValue,
  type ProgressTierSpec,
} from "./shared";

function str(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function intOr(raw: string, fallback: number): number {
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) ? n : fallback;
}

export function moneyToCents(raw: string): number {
  const clean = raw.replace(/[^0-9.-]/g, "").trim();
  if (!clean) return 0;
  const f = Number.parseFloat(clean);
  return Number.isFinite(f) ? Math.max(0, Math.round(f * 100)) : 0;
}

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; errors: Record<string, string> };

export function parseCartTemplateInput(formData: FormData): ValidationResult<{
  name: string;
  cartMode: CartModeValue;
  status: CartStatusValue;
}> {
  const name = str(formData, "name");
  if (!name || name.length > 100) {
    return {
      ok: false,
      errors: { name: "Cart template name is required (max 100 chars)." },
    };
  }
  const cartMode: CartModeValue = "SLIDE_DRAWER";

  const statusRaw = str(formData, "status") as CartStatusValue;
  const status: CartStatusValue = CART_STATUSES.includes(statusRaw)
    ? statusRaw
    : "DRAFT";

  return { ok: true, data: { name, cartMode, status } };
}

export function parseCartDesignInput(
  formData: FormData,
): ValidationResult<CartDesignConfig> {
  const hexRe = /^#[0-9a-fA-F]{6}$/;
  const colorKeys = [
    "backgroundColor",
    "cardColor",
    "textColor",
    "headingColor",
    "accentColor",
    "savingsTextColor",
    "buttonBgColor",
    "buttonTextColor",
    "borderColor",
    "stickyCartBgColor",
    "stickyCartIconColor",
    "stickyCartBadgeBgColor",
    "stickyCartBadgeTextColor",
  ] as const;

  const colors: Record<string, string> = {};
  for (const key of colorKeys) {
    const val = str(formData, key) || String(DEFAULT_CART_DESIGN[key] ?? "#008060");
    if (!hexRe.test(val)) {
      return {
        ok: false,
        errors: {
          design: `Color "${key}" must be a valid 6-digit hex code (e.g. #111827).`,
        },
      };
    }
    colors[key] = val;
  }

  const desktopWidthRaw = str(formData, "desktopWidthMode");
  const desktopWidthMode =
    desktopWidthRaw === "narrow" || desktopWidthRaw === "wide" ? desktopWidthRaw : "default";
  const mobileWidthRaw = str(formData, "mobileWidthMode");
  const mobileWidthMode = mobileWidthRaw === "compact" ? "compact" : "full";
  const mobilePosRaw = str(formData, "mobileDrawerPosition");
  const mobileDrawerPosition = mobilePosRaw === "bottom" ? "bottom" : "drawer";
  const widthFromMode =
    desktopWidthMode === "narrow" ? 380 : desktopWidthMode === "wide" ? 520 : 460;
  const widthRaw = intOr(str(formData, "drawerWidthPx"), widthFromMode);
  const drawerWidthPx = Math.min(640, Math.max(320, widthRaw));
  const posRaw = str(formData, "stickyCartPosition");
  const stickyCartPosition =
    posRaw === "bottom-left" ||
    posRaw === "middle-right" ||
    posRaw === "top-right" ||
    posRaw === "top-left"
      ? posRaw
      : "bottom-right";
  const iconStyleRaw = str(formData, "stickyCartIconStyle");
  const stickyCartIconStyle =
    iconStyleRaw === "tote" || iconStyleRaw === "cart" || iconStyleRaw === "custom"
      ? iconStyleRaw
      : "bag";
  const stickyCartCustomIconUrl = str(formData, "stickyCartCustomIconUrl");
  const devRaw = str(formData, "stickyCartDevice");
  const stickyCartDevice =
    devRaw === "desktop" || devRaw === "mobile" ? devRaw : "all";

  return {
    ok: true,
    data: {
      drawerWidthPx,
      desktopWidthMode,
      mobileWidthMode,
      mobileDrawerPosition,
      inheritThemeFonts:
        formData.get("inheritThemeFonts") === "on" ||
        str(formData, "inheritThemeFonts") === "true",
      fontFamily: normalizeGoogleFontFamily(formData.get("fontFamily")),
      showStrikethroughPrices:
        !formData.has("hasGeneralToggles")
          ? true
          : formData.get("showStrikethroughPrices") === "on" ||
            str(formData, "showStrikethroughPrices") === "true",
      enableSubtotalLine:
        !formData.has("hasGeneralToggles")
          ? true
          : formData.get("enableSubtotalLine") === "on" ||
            str(formData, "enableSubtotalLine") === "true",
      backgroundColor: colors.backgroundColor,
      cardColor: colors.cardColor,
      textColor: colors.textColor,
      headingColor: colors.headingColor,
      accentColor: colors.accentColor,
      savingsTextColor: colors.savingsTextColor,
      buttonBgColor: colors.buttonBgColor,
      buttonTextColor: colors.buttonTextColor,
      borderColor: colors.borderColor,
      stickyCartBgColor: colors.stickyCartBgColor,
      stickyCartIconStyle,
      stickyCartCustomIconUrl,
      stickyCartIconColor: colors.stickyCartIconColor,
      stickyCartBadgeBgColor: colors.stickyCartBadgeBgColor,
      stickyCartBadgeTextColor: colors.stickyCartBadgeTextColor,
      stickyCartDevice,
      autoOpenOnAdd:
        formData.get("autoOpenOnAdd") === "on" ||
        str(formData, "autoOpenOnAdd") === "true",
      stickyCartEnabled:
        formData.get("stickyCartEnabled") === "on" ||
        str(formData, "stickyCartEnabled") === "true",
      stickyCartPosition,
    },
  };
}

export function parseWidgetType(raw: string): CartWidgetTypeValue | null {
  return CART_WIDGET_TYPES.includes(raw as CartWidgetTypeValue)
    ? (raw as CartWidgetTypeValue)
    : null;
}

const variantSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  priceCents: z.number().int().min(0),
  compareAtPriceCents: z.number().int().nullable().default(null),
  availableForSale: z.boolean().default(true),
  inventoryQuantity: z.number().int().nullable().default(null),
  imageUrl: z.string().nullable().default(null),
});

const upsellProductSchema = z.object({
  shopifyProductId: z.string().min(1),
  title: z.string().min(1),
  handle: z.string().min(1),
  imageUrl: z.string().nullable().default(null),
  priceCents: z.number().int().min(0),
  compareAtPriceCents: z.number().int().nullable().default(null),
  variants: z.array(variantSchema).default([]),
});

const tierSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  rewardType: z.enum(["FREE_SHIPPING", "PERCENTAGE", "FIXED_AMOUNT", "FREE_GIFT"]),
  thresholdType: z.enum(["SUBTOTAL", "QUANTITY"]).default("SUBTOTAL"),
  thresholdValue: z.number().int().min(1),
  discountValue: z.number().int().min(0).default(0),
  giftProductId: z.string().nullable().optional(),
  giftVariantId: z.string().nullable().optional(),
  giftTitle: z.string().nullable().optional(),
  giftImageUrl: z.string().nullable().optional(),
  rewardDescription: z.string().max(120).optional(),
  titleBeforeAchieving: z.string().max(160).optional(),
});

export function parseFooterStyleInput(formData: FormData) {
  const footerBgColor = str(formData, "footerBgColor");
  const footerTextColor = str(formData, "footerTextColor");
  if (![footerBgColor, footerTextColor].every((value) => /^#[0-9a-f]{6}$/i.test(value))) return null;
  return { footerBgColor, footerTextColor, footerSpacingPx: Math.max(0, Math.min(50, intOr(str(formData, "footerSpacingPx"), 10))) };
}

export function parseWidgetUpdateInput(
  widgetType: CartWidgetTypeValue,
  formData: FormData,
): ValidationResult<{
  title: string;
  enabled: boolean;
  configJson: Record<string, unknown>;
}> {
  const title = str(formData, "title") || "Widget";
  const enabled =
    formData.get("enabled") === "on" || str(formData, "enabled") === "true";

  if (widgetType === "HEADER") {
    const hVal = str(formData, "height");
    const bVal = str(formData, "bottomBorder");
    const mVal = str(formData, "titleMode");
    const aVal = str(formData, "alignment");
    const elVal = str(formData, "headingElement");
    const cLoc = str(formData, "closeButtonLocation");
    return {
      ok: true,
      data: {
        title,
        enabled,
        configJson: {
          heading: str(formData, "heading") || "Cart • {{cart_quantity}}",
          announcementText: str(formData, "announcementText"),
          showItemCount: formData.get("showItemCount") === "on",
          height: hVal === "slim" ? "slim" : "tall",
          bottomBorder: bVal === "none" ? "none" : "thin",
          headerBgColor: str(formData, "headerBgColor") || "#ffffff",
          titleMode: mVal === "logo" || mVal === "custom" ? mVal : "inherit",
          brandLogoUrl: str(formData, "brandLogoUrl"),
          alignment: aVal === "center" || aVal === "right" ? aVal : "side",
          headingElement: elVal === "h2" || elVal === "h4" ? elVal : "h3",
          closeButtonLocation: cLoc === "left" ? "left" : "right",
          closeBgColor: str(formData, "closeBgColor") || "#f2f4f2",
          closeIconColor: str(formData, "closeIconColor") || "#191c1b",
          headerTitleSizePx: Math.max(12, Math.min(36, intOr(str(formData, "headerTitleSizePx"), 16))),
          headerTitleColor: str(formData, "headerTitleColor") || "",
        },
      },
    };
  }

  if (widgetType === "PROGRESS_BAR") {
    let tiers: ProgressTierSpec[] = [];
    const rawTiers = str(formData, "tiersJson");
    if (rawTiers) {
      try {
        const parsed = z.array(tierSchema).safeParse(JSON.parse(rawTiers));
        if (!parsed.success) {
          return {
            ok: false,
            errors: { widget: parsed.error.issues[0]?.message ?? "Invalid tier configuration." },
          };
        }
        tiers = parsed.data;
      } catch {
        return { ok: false, errors: { widget: "Invalid tiers JSON." } };
      }
    }
    const barColor = str(formData, "barColor") || "#008060";
    const trackColor = str(formData, "trackColor") || "#e5e7eb";
    const calcMode = str(formData, "calculationMode");
    return {
      ok: true,
      data: {
        title,
        enabled,
        configJson: {
          barColor,
          trackColor,
          autoAddFreeGift: formData.get("autoAddFreeGift") === "on",
          showOnEmptyCart: formData.get("showOnEmptyCart") === "on",
          completeIconColor: str(formData, "completeIconColor") || "#008060",
          incompleteIconColor: str(formData, "incompleteIconColor") || "#6b7280",
          completionText: str(formData, "completionText"),
          ...(formData.has("progressAppearance") ? {
            defaultMessage: str(formData, "defaultMessage"),
            unlockedMessage: str(formData, "unlockedMessage"),
            appearance: ["bubbles", "journey"].includes(str(formData, "progressAppearance")) ? str(formData, "progressAppearance") : "classic",
            showIcons: formData.has("showProgressIcons"),
            showEmojis: formData.has("showProgressEmojis"),
          } : {}),
          ...(formData.has("progressIconSizePx") ? {
            iconSizePx: Math.round(Math.min(56, Math.max(20, Number(str(formData, "progressIconSizePx")) || 34))),
          } : {}),
          calculationMode:
            calcMode === "SUBTOTAL_BEFORE_DISCOUNT" || calcMode === "QUANTITY"
              ? calcMode
              : "CART_TOTAL",
          tiers,
        },
      },
    };
  }

  if (widgetType === "CART_ITEMS") {
    const iconRaw = str(formData, "emptyCartIcon");
    const validIcon =
      iconRaw === "cart" ||
      iconRaw === "gift" ||
      iconRaw === "sparkles" ||
      iconRaw === "heart" ||
      iconRaw === "package" ||
      iconRaw === "tag" ||
      iconRaw === "custom"
        ? iconRaw
        : "bag";
    const ctaActionRaw = str(formData, "emptyCartCtaAction");
    const hasEmptyFields = formData.has("hasEmptyCartFields");
    const hasEmptyProducts = formData.has("hasEmptyCartProducts");
    let emptyCartProducts: CartUpsellProductSpec[] = [];
    const rawEmptyProds = str(formData, "emptyCartProductsJson");
    if (rawEmptyProds) {
      try {
        const parsed = z
          .array(upsellProductSchema)
          .safeParse(JSON.parse(rawEmptyProds));
        if (!parsed.success) {
          return {
            ok: false,
            errors: { widget: "Invalid empty cart products list." },
          };
        }
        emptyCartProducts = parsed.data;
      } catch {
        return { ok: false, errors: { widget: "Invalid empty cart products JSON." } };
      }
    }
    return {
      ok: true,
      data: {
        title,
        enabled,
        configJson: {
          showCompareAtPrice: formData.get("showCompareAtPrice") === "on",
          allowVariantChange: formData.get("allowVariantChange") === "on",
          showSubtotalSavings: formData.get("showSubtotalSavings") === "on",
          ...(formData.has("itemsHeadingText") ? { itemsHeadingText: str(formData, "itemsHeadingText") } : {}),
          ...(formData.has("freeLabel") ? { freeLabel: str(formData, "freeLabel") } : {}),
          ...(formData.has("complimentaryLabel") ? { complimentaryLabel: str(formData, "complimentaryLabel") } : {}),
          ...(formData.has("hasItemAppearance") ? {
            showQuantitySelector: formData.has("showQuantitySelector"),
            showUnitPrice: formData.has("showUnitPrice"),
            imageSizePx: Math.max(40, Math.min(120, intOr(str(formData, "imageSizePx"), 80))),
            itemSpacingPx: Math.max(0, Math.min(60, intOr(str(formData, "itemSpacingPx"), 8))),
            itemTextColor: str(formData, "itemTextColor"),
            itemSecondaryColor: str(formData, "itemSecondaryColor"),
          } : {}),
          emptyCartText:
            str(formData, "emptyCartText") || "Your cart is empty",
          emptyCartSubtext:
            str(formData, "emptyCartSubtext") ||
            "Add your favourite items to your cart.",
          emptyCartCta: str(formData, "emptyCartCta") || "Shop Now",
          showEmptyCta: hasEmptyFields ? formData.get("showEmptyCta") === "on" : true,
          emptyCartCtaAction: ctaActionRaw === "close" ? "close" : "link",
          emptyCartCtaUrl: str(formData, "emptyCartCtaUrl") || "/collections",
          emptyCartCtaBgColor: str(formData, "emptyCartCtaBgColor") || "",
          emptyCartCtaTextColor: str(formData, "emptyCartCtaTextColor") || "",
          emptyCartCtaBorderColor: str(formData, "emptyCartCtaBorderColor") || "",
          emptyCartCtaRadiusPx: Math.max(
            0,
            Math.min(99, intOr(str(formData, "emptyCartCtaRadiusPx"), 99)),
          ),
          emptyCartIcon: validIcon,
          emptyCartCustomIconUrl: str(formData, "emptyCartCustomIconUrl") || "",
          emptyCartIconColor: str(formData, "emptyCartIconColor") || "",
          emptyCartIconBgColor: str(formData, "emptyCartIconBgColor") || "",
          emptyCartBadgeBgColor: str(formData, "emptyCartBadgeBgColor") || "#ffffff",
          showEmptyOrbitalDecor: hasEmptyFields
            ? formData.get("showEmptyOrbitalDecor") === "on"
            : true,
          showEmptyCartBanner: hasEmptyFields
            ? formData.get("showEmptyCartBanner") === "on"
            : true,
          emptyCartBannerText:
            str(formData, "emptyCartBannerText") ||
            "FREE SHIPPING & GIFTS UNLOCK AS YOU SHOP!",
          showEmptyPerks: hasEmptyFields
            ? formData.get("showEmptyPerks") === "on"
            : true,
          emptyPerksHeading:
            str(formData, "emptyPerksHeading") || "CART PERKS",
          ...(hasEmptyProducts ? {
            emptyCartProducts,
            emptyCartProductsHeading:
              str(formData, "emptyCartProductsHeading") || "You May Also Like",
            emptyCartAutoplay: formData.get("emptyCartAutoplay") === "on",
            emptyCartAutoplayIntervalSec: Math.max(
              2,
              Math.min(15, intOr(str(formData, "emptyCartAutoplayIntervalSec"), 3)),
            ),
          } : {}),
        },
      },
    };
  }

  if (widgetType === "PRODUCT_UPSELL") {
    let products: CartUpsellProductSpec[] = [];
    const rawProds = str(formData, "productsJson");
    if (rawProds) {
      try {
        const parsed = z
          .array(upsellProductSchema)
          .safeParse(JSON.parse(rawProds));
        if (!parsed.success) {
          return {
            ok: false,
            errors: { widget: "Invalid upsell products list." },
          };
        }
        products = parsed.data;
      } catch {
        return { ok: false, errors: { widget: "Invalid upsell JSON." } };
      }
    }
    const layout = str(formData, "layout");
    const sourceMode = str(formData, "sourceMode") === "manual" ? "manual" : "related";
    const showInEmptyCart =
      sourceMode === "manual" &&
      (formData.get("showInEmptyCart") === "on" || formData.get("showInEmptyCart") === "true");
    const hasUpsellAutoplayField = formData.has("hasUpsellAutoplay");
    return {
      ok: true,
      data: {
        title,
        enabled,
        configJson: {
          heading: str(formData, "heading") || "You May Also Like",
          ...(formData.has("hasUpsellStyle") ? {
            showSavingsBadge: formData.has("showSavingsBadge"),
            titleAlignment: ["center", "right"].includes(str(formData, "titleAlignment")) ? str(formData, "titleAlignment") : "left",
            titleSizePx: Math.max(10, Math.min(32, intOr(str(formData, "titleSizePx"), 16))),
            colors: Object.fromEntries(UPSELL_STYLE_COLORS.flatMap(([key]) => {
              const color = str(formData, key);
              return /^#[0-9a-f]{6}$/i.test(color) ? [[key, color]] : [];
            })),
          } : {}),
          sourceMode,
          showInEmptyCart,
          layout:
            layout === "carousel" || layout === "grid" ? layout : "list",
          autoplaySlider: hasUpsellAutoplayField
            ? formData.get("autoplaySlider") === "on"
            : true,
          autoplayIntervalSec: Math.max(
            2,
            Math.min(15, intOr(str(formData, "autoplayIntervalSec"), 3)),
          ),
          ctaLabel: str(formData, "ctaLabel") || "+ Add",
          hideIfInCart: formData.get("hideIfInCart") === "on",
          minCartCents: moneyToCents(str(formData, "minCartDollars")),
          maxItemsToShow: Math.max(
            1,
            Math.min(12, intOr(str(formData, "maxItemsToShow"), 4)),
          ),
          products,
          emptyHeaderText:
            str(formData, "emptyHeaderText") || "Add your favourite items to your cart.",
          enableShopNowButton: formData.get("enableShopNowButton") === "on",
          shopNowText: str(formData, "shopNowText") || "Shop Now",
          shopNowUrl: str(formData, "shopNowUrl") || "/collections",
          recsHeading: str(formData, "recsHeading") || "You may also like",
          recsMaxItems: Math.max(
            1,
            Math.min(12, intOr(str(formData, "recsMaxItems"), 3)),
          ),
          defaultOpen: str(formData, "defaultOpen") !== "false",
        },
      },
    };
  }

  if (widgetType === "CHECKOUT_ADDONS") {
    const placementRaw = str(formData, "notePlacement");
    return {
      ok: true,
      data: {
        title,
        enabled,
        configJson: {
          enableShippingProtection: false,
          protectionTitle:
            str(formData, "protectionTitle") || "Package Protection",
          protectionPriceCents: moneyToCents(
            str(formData, "protectionPriceDollars") || "2.99",
          ),
          protectionVariantId: str(formData, "protectionVariantId") || null,
          enableProductAddon: formData.get("enableProductAddon") === "on",
          productAddonTitle: str(formData, "productAddonTitle") || "Priority Handling",
          ...(formData.has("productAddonSubtitle") ? { productAddonSubtitle: str(formData, "productAddonSubtitle") } : {}),
          productAddonPriceCents: moneyToCents(
            str(formData, "productAddonPriceDollars") || "4.99",
          ),
          productAddonVariantId: str(formData, "productAddonVariantId") || null,
          includeAddonsInCount: formData.get("includeAddonsInCount") === "on",
          includeAddonTracking: formData.get("includeAddonTracking") === "on",
          enableSubscriptionUpgrade:
            formData.get("enableSubscriptionUpgrade") === "on",
          subscriptionDiscountPct: Math.max(
            1,
            Math.min(50, intOr(str(formData, "subscriptionDiscountPct"), 10)),
          ),
          subscriptionLabel:
            str(formData, "subscriptionLabel") || "Upgrade to {{selling_plan_group_name}}",
          overridePlanOptionsText: formData.get("overridePlanOptionsText") === "on",
          preventDowngrades: formData.get("preventDowngrades") === "on",
          enableOrderNote: formData.has("enableOrderNote"),
          noteTitle: str(formData, "noteTitle"),
          orderNotePlaceholder:
            str(formData, "orderNotePlaceholder") ||
            "Add delivery instructions or gift message...",
          notePlacement:
            placementRaw === "below_items" || placementRaw === "bottom_footer"
              ? placementRaw
              : "top_footer",
          enableTermsCheckbox: formData.get("enableTermsCheckbox") === "on",
          termsLabel:
            str(formData, "termsLabel") || "I agree to the terms & conditions",
        },
      },
    };
  }

  if (widgetType === "DISCOUNT_BOX") {
    return {
      ok: true,
      data: {
        title,
        enabled,
        configJson: {
          ...(formData.has("headingText") ? { headingText: str(formData, "headingText") } : {}),
          placeholder:
            str(formData, "placeholder") || "Enter promo / discount code",
          applyButtonText: str(formData, "applyButtonText") || "Apply",
          defaultOpen: str(formData, "defaultOpen") === "true",
        },
      },
    };
  }

  if (widgetType === "COUNTDOWN_TIMER") {
    const h = str(formData, "height");
    const pos = str(formData, "position");
    return {
      ok: true,
      data: {
        title,
        enabled,
        configJson: {
          minutes: Math.max(0, Math.min(120, intOr(str(formData, "minutes"), 10))),
          ...(formData.has("timerBehavior") ? {
            clearCartOnExpiry: formData.has("clearCartOnExpiry"),
            resetOnAdd: formData.has("resetOnAdd"),
          } : {}),
          messageTemplate:
            str(formData, "messageTemplate") ||
            "Your cart is reserved for {TIMER} minutes!",
          height: h === "slim" || h === "thick" ? h : "normal",
          position: pos === "after_products" ? "after_products" : "before_products",
          fontSizePx: Math.max(10, Math.min(24, intOr(str(formData, "fontSizePx"), 13))),
          bgColor: str(formData, "bgColor") || "#CDF0F0",
          borderColor: str(formData, "borderColor") || "#C5F6FD",
          ...(formData.has("appearance") ? {
            appearance: str(formData, "appearance") === "flip" ? "flip" : "classic",
            textColor: str(formData, "textColor"),
          } : {}),
        },
      },
    };
  }

  if (widgetType === "TRUST_BADGES") {
    let badgeSettings = {};
    if (formData.has("badgesJson")) {
      const badgeSchema = z.array(z.object({
        id: z.string().min(1).max(80),
        title: z.string().trim().max(100),
        subtitle: z.string().trim().max(100).optional(),
        icon: z.enum(["truck", "returns", "shield", "payment"]),
      })).max(6);
      try {
        const badges = badgeSchema.safeParse(JSON.parse(str(formData, "badgesJson")));
        if (!badges.success || new Set(badges.data.map((badge) => badge.id)).size !== badges.data.length) {
          return { ok: false, errors: { widget: "Check your trust badges." } };
        }
        badgeSettings = {
          badges: badges.data,
          belowCheckout: formData.has("belowCheckout"),
          badgeBackgroundColor: str(formData, "badgeBackgroundColor"),
          badgeTextColor: str(formData, "badgeTextColor"),
          badgeIconSizePx: Math.max(12, Math.min(48, intOr(str(formData, "badgeIconSizePx"), 25))),
          badgeTextSizePx: Math.max(10, Math.min(24, intOr(str(formData, "badgeTextSizePx"), 13))),
        };
      } catch {
        return { ok: false, errors: { widget: "Invalid trust badges." } };
      }
    }
    const gatewaysRaw = formData.getAll("paymentGateways").map(String).filter(Boolean);
    const presetRaw = str(formData, "presetStyle");
    const posRaw = str(formData, "position");
    const mqRaw = str(formData, "paymentMarqueeMode");
    const hasTrustBar = formData.has("hasTrustBarField");
    const hasMqField = formData.has("hasPaymentMarqueeField");
    return {
      ok: true,
      data: {
        title,
        enabled,
        configJson: {
          ...badgeSettings,
          badgesText:
            str(formData, "badgesText") ||
            "Verified & Secure Checkout",
          showTrustBar: hasTrustBar ? formData.get("showTrustBar") === "on" : true,
          showPaymentIcons: formData.get("showPaymentIcons") === "on",
          paymentGateways: gatewaysRaw,
          onlyAcceptedPayments: formData.has("hasOnlyAcceptedPaymentsField")
            ? formData.get("onlyAcceptedPayments") === "on"
            : true,
          ...(formData.has("expressCheckoutHeading") ? { expressCheckoutHeading: str(formData, "expressCheckoutHeading") } : {}),
          autoplayPaymentSlider: hasMqField
            ? formData.get("autoplayPaymentSlider") === "on"
            : true,
          paymentMarqueeMode:
            mqRaw === "marquee" || mqRaw === "grid" ? mqRaw : "auto",
          paymentMarqueeSpeedSec: Math.max(
            6,
            Math.min(40, intOr(str(formData, "paymentMarqueeSpeedSec"), 14)),
          ),
          presetStyle:
            presetRaw === "payment_pills" || presetRaw === "custom"
              ? presetRaw
              : "benefits_bar",
          badgeImageUrl: str(formData, "badgeImageUrl"),
          position: posRaw === "bottom" ? "bottom" : "top",
          customHtml: str(formData, "customHtml"),
        },
      },
    };
  }

  return {
    ok: true,
    data: {
      title,
      enabled,
      configJson: {
        checkoutText: str(formData, "checkoutText") || "Checkout",
        continueShoppingText:
          str(formData, "continueShoppingText") || "Continue Shopping",
        showContinueShopping: formData.has("hasShowContinueShoppingField")
          ? formData.get("showContinueShopping") === "on"
          : true,
        showViewCartLink: formData.get("showViewCartLink") === "on",
        showEstimatedSavings: formData.get("showEstimatedSavings") === "on",
        subtotalLabel: str(formData, "subtotalLabel") || undefined,
        shippingTaxesNote: str(formData, "shippingTaxesNote") || undefined,
        shippingLabel: str(formData, "shippingLabel") || undefined,
        freeLabel: str(formData, "freeLabel") || undefined,
      },
    },
  };
}
