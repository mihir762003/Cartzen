import {
  formatMoneyCents,
  type CartUpsellProductSpec,
  type ProductUpsellWidgetConfig,
  type ProgressBarWidgetConfig,
  type ProgressTierSpec,
} from "./shared";

export interface SimCartLine {
  productId: string;
  variantId: string;
  title: string;
  variantTitle?: string;
  priceCents: number;
  compareAtPriceCents?: number | null;
  quantity: number;
  imageUrl?: string | null;
}

export interface ProgressBarEvaluation {
  tiers: ProgressTierSpec[];
  unlockedTiers: ProgressTierSpec[];
  nextTier: ProgressTierSpec | null;
  highestThresholdValue: number;
  currentValue: number;
  progressPercent: number;
  statusMessage: string;
  discountCents: number;
  freeGiftVariantIdsToEnsure: string[];
  freeGiftVariantIdsToRemove: string[];
}

export function evaluateProgressBar(
  subtotalCents: number,
  itemCount: number,
  config: ProgressBarWidgetConfig,
  currencyRate = 1,
  currencyCode?: string | null,
): ProgressBarEvaluation {
  const fx = Number.isFinite(currencyRate) && currencyRate > 0 ? currencyRate : 1;
  const tiers = [...(config.tiers ?? [])].sort(
    (a, b) => a.thresholdValue - b.thresholdValue,
  );
  if (tiers.length === 0) {
    return {
      tiers: [],
      unlockedTiers: [],
      nextTier: null,
      highestThresholdValue: 0,
      currentValue: subtotalCents,
      progressPercent: 100,
      statusMessage: "",
      discountCents: 0,
      freeGiftVariantIdsToEnsure: [],
      freeGiftVariantIdsToRemove: [],
    };
  }

  const thresholdOf = (tier: ProgressTierSpec) =>
    tier.thresholdType === "QUANTITY"
      ? tier.thresholdValue
      : Math.round(tier.thresholdValue * fx);

  const unlockedTiers: ProgressTierSpec[] = [];
  let nextTier: ProgressTierSpec | null = null;
  const freeGiftVariantIdsToEnsure: string[] = [];
  const freeGiftVariantIdsToRemove: string[] = [];

  for (const tier of tiers) {
    const val = tier.thresholdType === "QUANTITY" ? itemCount : subtotalCents;
    const target = thresholdOf(tier);
    if (val >= target) {
      unlockedTiers.push(tier);
      if (
        tier.rewardType === "FREE_GIFT" &&
        config.autoAddFreeGift !== false &&
        tier.giftVariantId
      ) {
        freeGiftVariantIdsToEnsure.push(tier.giftVariantId);
      }
    } else {
      if (!nextTier) nextTier = tier;
      if (
        tier.rewardType === "FREE_GIFT" &&
        config.autoAddFreeGift !== false &&
        tier.giftVariantId
      ) {
        freeGiftVariantIdsToRemove.push(tier.giftVariantId);
      }
    }
  }

  const lastTier = tiers[tiers.length - 1];
  const metricForLast =
    lastTier.thresholdType === "QUANTITY" ? itemCount : subtotalCents;
  const maxThresh = Math.max(1, thresholdOf(lastTier));
  const progressPercent = Math.min(
    100,
    Math.round((metricForLast / maxThresh) * 100),
  );

  let discountCents = 0;
  for (const tier of unlockedTiers) {
    if (tier.rewardType === "PERCENTAGE" && tier.discountValue > 0) {
      discountCents = Math.max(
        discountCents,
        Math.round((subtotalCents * Math.min(95, tier.discountValue)) / 100),
      );
    } else if (tier.rewardType === "FIXED_AMOUNT" && tier.discountValue > 0) {
      discountCents = Math.max(
        discountCents,
        Math.min(subtotalCents, Math.round(tier.discountValue * fx)),
      );
    }
  }

  let statusMessage = "";
  if (nextTier) {
    const val = nextTier.thresholdType === "QUANTITY" ? itemCount : subtotalCents;
    const rem = Math.max(1, thresholdOf(nextTier) - val);
    const amtOnly =
      nextTier.thresholdType === "QUANTITY"
        ? `${rem} item${rem === 1 ? "" : "s"}`
        : formatMoneyCents(rem, currencyCode);
    const remFormatted =
      nextTier.thresholdType === "QUANTITY"
        ? `${rem} more item${rem === 1 ? "" : "s"}`
        : `${amtOnly} more`;
    const tmpl = nextTier.titleBeforeAchieving?.trim();
    statusMessage = tmpl
      ? tmpl.replace(/\{AMOUNT\}/gi, amtOnly)
      : unlockedTiers.length > 0
        ? `Unlocked ${unlockedTiers[unlockedTiers.length - 1].title}. Add ${remFormatted} for ${nextTier.title}.`
        : `Add ${remFormatted} to unlock ${nextTier.title}`;
  } else {
    statusMessage =
      config.completionText?.trim() ||
      `Unlocked: ${unlockedTiers.map((t) => t.title).join(" + ")}`;
  }

  return {
    tiers,
    unlockedTiers,
    nextTier,
    highestThresholdValue: maxThresh,
    currentValue: metricForLast,
    progressPercent,
    statusMessage,
    discountCents,
    freeGiftVariantIdsToEnsure,
    freeGiftVariantIdsToRemove,
  };
}

export function filterEligibleUpsells(
  cartLines: SimCartLine[],
  subtotalCents: number,
  config: ProductUpsellWidgetConfig,
): CartUpsellProductSpec[] {
  if (subtotalCents < (config.minCartCents ?? 0)) return [];

  const inCartProdIds = new Set(cartLines.map((l) => l.productId));
  const eligible = (config.products ?? []).filter((p) => {
    if (config.hideIfInCart && inCartProdIds.has(p.shopifyProductId)) {
      return false;
    }
    const hasAvailVariant =
      p.variants.length === 0 || p.variants.some((v) => v.availableForSale !== false);
    return hasAvailVariant;
  });

  const cap = Math.max(1, Math.min(12, config.maxItemsToShow || 4));
  return eligible.slice(0, cap);
}
