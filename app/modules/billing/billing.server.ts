import { getShopEntitlements } from "../entitlements/entitlements.server";
import {
  ALL_SHOPIFY_BILLING_NAMES,
  PLAN_DEFINITIONS,
  PLAN_TIERS,
  getBillingPlanName,
  getPlanByBillingName,
  type BillingIntervalChoice,
  type FeatureKey,
  type PlanTierValue,
} from "../entitlements/shared";
import type { ProductUpsellWidgetConfig, ProgressBarWidgetConfig } from "../icart/shared";
import type { ShopScope } from "../tenancy/shop-scope.server";

export interface ShopifyBillingSubscriptionItem {
  id: string;
  name: string;
  status?: string;
  test?: boolean;
  trialDays?: number | null;
  currentPeriodEnd?: string | null;
}

export interface ShopifyBillingContextLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  check: (options?: any) => Promise<{
    hasActivePayment: boolean;
    appSubscriptions: ShopifyBillingSubscriptionItem[];
  }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  request: (options: any) => Promise<unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cancel: (options: any) => Promise<unknown>;
}

const TIER_RANK: Record<PlanTierValue, number> = {
  FREE: 0,
  STARTER: 1,
  GROWTH: 2,
  PRO: 3,
};

/**
 * Uses test charges in development / staging unless explicitly disabled (`SHOPIFY_BILLING_TEST=false`).
 */
export function isBillingTestMode(): boolean {
  const flag = process.env.SHOPIFY_BILLING_TEST;
  if (flag === "false") return false;
  if (flag === "true") return true;
  return process.env.NODE_ENV !== "production";
}

/**
 * Sets the plan from what Shopify currently reports as active. Reading the live
 * list (not the webhook payload) keeps a plan switch from downgrading the shop
 * when the old subscription's CANCELLED event arrives late.
 */
export async function applyActiveSubscriptions(
  scope: ShopScope,
  subscriptions: Array<{ name: string; status?: string }>,
): Promise<PlanTierValue> {
  let tier: PlanTierValue = "FREE";
  for (const sub of subscriptions) {
    if (sub.status && sub.status.toUpperCase() !== "ACTIVE") continue;
    const def = getPlanByBillingName(sub.name);
    if (def && TIER_RANK[def.tier] > TIER_RANK[tier]) tier = def.tier;
  }
  if ((await scope.subscription.get()).planTier !== tier) {
    await scope.subscription.setPlan(tier);
  }
  return tier;
}

export async function syncBillingWithShopify(
  billing: ShopifyBillingContextLike | undefined,
  scope: ShopScope,
  options?: {
    isTest?: boolean;
    downgradeIfAbsent?: boolean;
    developmentStore?: boolean;
  },
): Promise<{
  synced: boolean;
  planTier: PlanTierValue;
  activeSubscription: ShopifyBillingSubscriptionItem | null;
  error?: string;
}> {
  const currentSub = await scope.subscription.get();
  const localTier = (currentSub.planTier as PlanTierValue) ?? "FREE";

  if (!billing || typeof billing.check !== "function") {
    return {
      synced: false,
      planTier: localTier,
      activeSubscription: null,
      error: "Billing client unavailable",
    };
  }

  try {
    const isTest = options?.developmentStore || (options?.isTest ?? isBillingTestMode());
    const res = await billing.check({
      plans: [...ALL_SHOPIFY_BILLING_NAMES],
      isTest,
      returnObject: true,
    });

    const activeSubs = (res.appSubscriptions ?? []).filter(
      (s) => (!s.status || s.status.toUpperCase() === "ACTIVE") &&
        (!options?.developmentStore || s.test === true),
    );

    let bestSub: ShopifyBillingSubscriptionItem | null = null;
    let bestTier: PlanTierValue = "FREE";

    for (const sub of activeSubs) {
      const def = getPlanByBillingName(sub.name);
      if (!def) continue;
      if (TIER_RANK[def.tier] > TIER_RANK[bestTier]) {
        bestTier = def.tier;
        bestSub = sub;
      }
    }

    if (bestTier !== "FREE") {
      if (!options?.developmentStore && bestTier !== localTier) {
        await scope.subscription.setPlan(bestTier);
      }
      return {
        synced: true,
        planTier: bestTier,
        activeSubscription: bestSub,
      };
    }

    if (options?.developmentStore) {
      return { synced: true, planTier: "FREE", activeSubscription: null };
    }

    if (options?.downgradeIfAbsent && localTier !== "FREE") {
      await scope.subscription.setPlan("FREE");
      return {
        synced: true,
        planTier: "FREE",
        activeSubscription: null,
      };
    }

    return {
      synced: true,
      planTier: localTier,
      activeSubscription: null,
    };
  } catch (err) {
    return {
      synced: false,
      planTier: localTier,
      activeSubscription: null,
      error: err instanceof Error ? err.message : "Failed to verify Shopify billing",
    };
  }
}

export async function requestOrCancelPlan(
  billing: ShopifyBillingContextLike | undefined,
  scope: ShopScope,
  targetTier: PlanTierValue,
  options: {
    returnUrl: string;
    isTest?: boolean;
    billingInterval?: BillingIntervalChoice;
  },
): Promise<{
  ok: boolean;
  action: "downgraded" | "requested" | "noop";
  planTier: PlanTierValue;
  message?: string;
  error?: string;
}> {
  if (!PLAN_TIERS.includes(targetTier)) {
    return { ok: false, action: "noop", planTier: "FREE", error: "Invalid subscription tier." };
  }

  const isTest = options.isTest ?? isBillingTestMode();

  if (targetTier === "FREE") {
    if (billing && typeof billing.check === "function" && typeof billing.cancel === "function") {
      try {
        const res = await billing.check({
          plans: [...ALL_SHOPIFY_BILLING_NAMES],
          isTest,
          returnObject: true,
        });
        for (const sub of res.appSubscriptions ?? []) {
          if (!sub.id) continue;
          await billing.cancel({
            subscriptionId: sub.id,
            prorate: true,
            isTest,
          });
        }
      } catch (err) {
        return {
          ok: false,
          action: "noop",
          planTier: (await scope.subscription.get()).planTier as PlanTierValue,
          error:
            err instanceof Error
              ? `Could not cancel Shopify subscription: ${err.message}`
              : "Could not cancel Shopify subscription.",
        };
      }
    }
    await scope.subscription.setPlan("FREE");
    return {
      ok: true,
      action: "downgraded",
      planTier: "FREE",
      message: "Downgraded to Free plan ($0.00/mo).",
    };
  }

  const billingPlanName = getBillingPlanName(
    targetTier,
    options.billingInterval ?? "monthly",
  );
  if (!billingPlanName) {
    return { ok: false, action: "noop", planTier: targetTier, error: "Plan billing name missing." };
  }

  if (!billing || typeof billing.request !== "function") {
    return {
      ok: false,
      action: "noop",
      planTier: (await scope.subscription.get()).planTier as PlanTierValue,
      error: "Shopify Billing API context is unavailable.",
    };
  }

  // Note: Shopify's React Router SDK throws a redirect Response inside billing.request()
  // to send the merchant to Shopify's charge confirmation page. Do NOT catch Response!
  await billing.request({
    plan: billingPlanName,
    isTest,
    returnUrl: options.returnUrl,
  });

  const def = PLAN_DEFINITIONS[targetTier];

  return {
    ok: true,
    action: "requested",
    planTier: targetTier,
    message: `Billing confirmation requested for ${def.label} ($${def.priceMonthlyUsd.toFixed(2)}/mo).`,
  };
}

export interface PlanUsageSnapshot {
  planTier: PlanTierValue;
  usage: {
    totalCarts: number;
    activeCarts: number;
    maxUpsellsInCart: number;
    maxRewardTiersInCart: number;
    triggeredDiscounts: number;
    monthlyTrackedEvents: number;
  };
  limits: (typeof PLAN_DEFINITIONS)[PlanTierValue]["limits"];
}

export async function getPlanUsageSnapshot(scope: ShopScope): Promise<PlanUsageSnapshot> {
  const [entitlements, templates, icartMeta, monthlyTrackedEvents] = await Promise.all([
    getShopEntitlements(scope),
    scope.cartTemplates.list(),
    scope.icartMeta.get(),
    scope.cartAnalytics.monthlyEventCount(),
  ]);

  let maxUpsellsInCart = 0;
  let maxRewardTiersInCart = 0;
  let activeCarts = 0;

  for (const t of templates) {
    if (t.status === "ACTIVE") activeCarts += 1;
    for (const w of t.widgets) {
      if (w.widgetType === "PRODUCT_UPSELL") {
        const cfg = (w.configJson ?? {}) as Partial<ProductUpsellWidgetConfig>;
        const count = Array.isArray(cfg.products) ? cfg.products.length : 0;
        if (count > maxUpsellsInCart) maxUpsellsInCart = count;
      }
      if (w.widgetType === "PROGRESS_BAR") {
        const cfg = (w.configJson ?? {}) as Partial<ProgressBarWidgetConfig>;
        const count = Array.isArray(cfg.tiers) ? cfg.tiers.length : 0;
        if (count > maxRewardTiersInCart) maxRewardTiersInCart = count;
      }
    }
  }

  const activeTriggeredCount = icartMeta.triggeredDiscounts.filter(
    (d) => d.status === "ACTIVE",
  ).length;

  return {
    planTier: entitlements.planTier,
    usage: {
      totalCarts: templates.length,
      activeCarts,
      maxUpsellsInCart,
      maxRewardTiersInCart,
      triggeredDiscounts: activeTriggeredCount,
      monthlyTrackedEvents,
    },
    limits: entitlements.plan.limits,
  };
}

export type LimitCheckResult =
  | { allowed: true }
  | { allowed: false; reason: string; requiredFeature?: FeatureKey };

export async function checkTotalCartLimit(scope: ShopScope): Promise<LimitCheckResult> {
  const [entitlements, templates] = await Promise.all([
    getShopEntitlements(scope),
    scope.cartTemplates.list(),
  ]);
  const limit = entitlements.plan.limits.totalCarts;
  if (limit !== null && templates.length >= limit) {
    return {
      allowed: false,
      reason: `Your ${entitlements.plan.label} plan allows up to ${limit} cart template(s). Upgrade your plan in Settings to create more.`,
    };
  }
  return { allowed: true };
}

export async function checkTriggeredDiscountLimit(scope: ShopScope): Promise<LimitCheckResult> {
  const [entitlements, meta] = await Promise.all([
    getShopEntitlements(scope),
    scope.icartMeta.get(),
  ]);
  const limit = entitlements.plan.limits.triggeredDiscounts;
  const activeCount = meta.triggeredDiscounts.filter((d) => d.status === "ACTIVE").length;
  if (limit !== null && activeCount >= limit) {
    return {
      allowed: false,
      reason: `Your ${entitlements.plan.label} plan allows up to ${limit} live active discount rule(s) (${activeCount}/${limit} active). Move an existing live discount to Draft or Delete it first to add a new working discount, or upgrade in Settings.`,
      requiredFeature: "feature.triggered_discounts",
    };
  }
  return { allowed: true };
}

export async function checkWidgetPlanLimits(
  scope: ShopScope,
  widgetType: string,
  configJson: Record<string, unknown>,
): Promise<LimitCheckResult> {
  const entitlements = await getShopEntitlements(scope);
  const limits = entitlements.plan.limits;

  if (widgetType === "PRODUCT_UPSELL") {
    const products = Array.isArray(configJson.products) ? configJson.products : [];
    if (limits.upsellProducts !== null && products.length > limits.upsellProducts) {
      return {
        allowed: false,
        reason: `Your ${entitlements.plan.label} plan allows up to ${limits.upsellProducts} upsell product(s) per cart (selected: ${products.length}). Upgrade in Settings for higher limits.`,
        requiredFeature: "feature.upsells",
      };
    }
  }

  if (widgetType === "PROGRESS_BAR") {
    const tiers = Array.isArray(configJson.tiers) ? configJson.tiers : [];
    if (limits.rewardTiers !== null && tiers.length > limits.rewardTiers) {
      return {
        allowed: false,
        reason: `Your ${entitlements.plan.label} plan allows up to ${limits.rewardTiers} reward milestone(s) (configured: ${tiers.length}). Upgrade in Settings for more tiers.`,
        requiredFeature: "feature.advanced_conditions",
      };
    }
  }

  return { allowed: true };
}
