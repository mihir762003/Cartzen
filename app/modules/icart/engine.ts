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

export interface DiscountBreakdownItem {
  id: string;
  title: string;
  amountCents: number;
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
  discountBreakdown: DiscountBreakdownItem[];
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
      discountBreakdown: [],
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
  let firstLockedIdx = -1;
  const freeGiftVariantIdsToEnsure: string[] = [];
  const freeGiftVariantIdsToRemove: string[] = [];

  for (let i = 0; i < tiers.length; i += 1) {
    const tier = tiers[i];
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
      if (!nextTier) {
        nextTier = tier;
        firstLockedIdx = i;
      }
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
  const nodeCount = tiers.length;
  let progressPercent = 100;
  if (firstLockedIdx !== -1) {
    const currTier = tiers[firstLockedIdx];
    const currMetric =
      currTier.thresholdType === "QUANTITY" ? itemCount : subtotalCents;
    const currTarget = thresholdOf(currTier);
    const prevPos =
      firstLockedIdx === 0 ? 0 : ((firstLockedIdx - 1 + 0.5) / nodeCount) * 100;
    const currPos = ((firstLockedIdx + 0.5) / nodeCount) * 100;
    let ratio = 0;
    if (firstLockedIdx === 0) {
      ratio =
        currTarget > 0
          ? Math.max(0, Math.min(1, currMetric / currTarget))
          : 0;
    } else {
      const prevTier = tiers[firstLockedIdx - 1];
      if (prevTier.thresholdType === currTier.thresholdType) {
        const prevTarget = thresholdOf(prevTier);
        const span = currTarget - prevTarget;
        ratio =
          span > 0
            ? Math.max(0, Math.min(1, (currMetric - prevTarget) / span))
            : 0;
      } else {
        ratio =
          currTarget > 0
            ? Math.max(0, Math.min(1, currMetric / currTarget))
            : 0;
      }
    }
    progressPercent =
      Math.round((prevPos + ratio * (currPos - prevPos)) * 100) / 100;
  }

  let discountCents = 0;
  const discountBreakdown: DiscountBreakdownItem[] = [];
  for (const tier of unlockedTiers) {
    let raw = 0;
    if (tier.rewardType === "PERCENTAGE" && tier.discountValue > 0) {
      raw = Math.round((subtotalCents * Math.min(95, tier.discountValue)) / 100);
    } else if (tier.rewardType === "FIXED_AMOUNT" && tier.discountValue > 0) {
      raw = Math.round(tier.discountValue * fx);
    }
    const amt = Math.max(0, Math.min(subtotalCents - discountCents, raw));
    if (amt > 0) {
      discountCents += amt;
      discountBreakdown.push({
        id: tier.id,
        title:
          tier.title ||
          (tier.rewardType === "PERCENTAGE"
            ? `${tier.discountValue}% Off`
            : "Discount"),
        amountCents: amt,
      });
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
    const tmpl = nextTier.titleBeforeAchieving?.trim() || config.defaultMessage?.trim();
    const unlockedTitle = unlockedTiers.at(-1)?.title ?? "";
    const unlockedMessage = unlockedTitle && config.unlockedMessage?.trim()
      ? config.unlockedMessage.replaceAll("{{unlocked_promo_title}}", unlockedTitle)
      : "";
    if (tmpl || unlockedMessage) {
      const nextMessage = tmpl
        ? tmpl.replace(/\{AMOUNT\}/gi, amtOnly)
          .replaceAll("{{progress_needed}}", amtOnly)
          .replaceAll("{{next_promo_title}}", nextTier.title)
        : `Add ${remFormatted} to unlock ${nextTier.title}`;
      statusMessage = [unlockedMessage, nextMessage].filter(Boolean).join(" ");
    } else {
      statusMessage = unlockedTitle
        ? `Unlocked ${unlockedTitle}. Add ${remFormatted} for ${nextTier.title}.`
        : `Add ${remFormatted} to unlock ${nextTier.title}`;
    }
  } else {
    const unlockedTitle = unlockedTiers.at(-1)?.title ?? "";
    statusMessage = config.completionText?.trim() ||
      (unlockedTitle && config.unlockedMessage?.trim()
        ? config.unlockedMessage.replaceAll("{{unlocked_promo_title}}", unlockedTitle)
        : `${unlockedTiers.map((t) => t.title).join(" & ")} Unlocked`);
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
    discountBreakdown,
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
