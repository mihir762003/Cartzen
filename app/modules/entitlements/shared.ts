export const PLAN_TIERS = ["FREE", "STARTER", "GROWTH", "PRO"] as const;
export type PlanTierValue = (typeof PLAN_TIERS)[number];

export const FEATURE_KEYS = [
  "feature.basic_cart",
  "feature.basic_conditions",
  "feature.upsells",
  "feature.addons",
  "feature.advanced_conditions",
  "feature.advanced_components",
  "feature.triggered_discounts",
  "feature.advanced_analytics",
  "feature.api_access",
  "feature.custom_css",
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  "feature.basic_cart": "Slide Cart Drawer & Sticky Button",
  "feature.basic_conditions": "Cart Announcements, Notes & Trust Badges",
  "feature.upsells": "Smart Product Upsells & Recommendations",
  "feature.addons": "Checkout Add-ons & Priority Handling",
  "feature.advanced_conditions": "Multi-tier Rewards & Cart Perks",
  "feature.advanced_components": "Cart Widget Layouts & Countdown Timers",
  "feature.triggered_discounts": "Automatic & Triggered Storefront Discounts",
  "feature.advanced_analytics": "Event Attribution Log & Funnel Analytics",
  "feature.api_access": "Shopify Function & Metafield API Sync Controls",
  "feature.custom_css": "Global & Sticky Cart Custom CSS Overrides",
};

export interface PlanLimits {
  /** Legacy alias kept compatible with existing consumers (mirrors activeCarts) */
  activeConfigurators: number | null;
  /** Legacy alias kept compatible with existing consumers (mirrors upsellProducts) */
  assignedProducts: number | null;
  /** Maximum active live cart configurations (`null` = unlimited) */
  activeCarts: number | null;
  /** Maximum total cart templates (active + draft) (`null` = unlimited) */
  totalCarts: number | null;
  /** Maximum upsell products per cart widget (`null` = unlimited) */
  upsellProducts: number | null;
  /** Maximum tiered reward milestones in Progress Bar (`null` = unlimited) */
  rewardTiers: number | null;
  /** Maximum triggered discount rules (`null` = unlimited) */
  triggeredDiscounts: number | null;
  /** Monthly tracked analytics events (`null` = unlimited) */
  monthlyTrackedEvents: number | null;
}

export interface PlanDefinition {
  tier: PlanTierValue;
  label: string;
  tagline: string;
  /** Monthly USD price. Set `0` for Free; update amounts here to adjust billing pricing globally. */
  priceMonthlyUsd: number;
  currencyCode: "USD";
  /** Billing interval length in days for recurring Shopify AppSubscriptions. */
  intervalDays: 30;
  /** Free trial duration passed to Shopify AppSubscription creation. */
  trialDays: number;
  /** Exact plan identifier sent to Shopify Billing API (`null` for non-billed Free tier). */
  billingPlanName: string | null;
  limits: PlanLimits;
  features: readonly FeatureKey[];
  highlights: readonly string[];
}

/**
 * Central configurable pricing, quota, and permission table for Cartzen.
 * Updating price, trialDays, limits, or features here automatically updates:
 * - Shopify Billing API recurring charge config (`shopify.server.ts`)
 * - Server-side quota enforcement (`billing.server.ts`, `entitlements.server.ts`)
 * - Plan page billing cards & entitlement matrix (`app.plan.tsx`)
 */
export const PLAN_DEFINITIONS: Record<PlanTierValue, PlanDefinition> = {
  FREE: {
    tier: "FREE",
    label: "Free",
    tagline: "Essential slide cart drawer to get started",
    priceMonthlyUsd: 0,
    currencyCode: "USD",
    intervalDays: 30,
    trialDays: 0,
    billingPlanName: null,
    limits: {
      activeConfigurators: 1,
      assignedProducts: 3,
      activeCarts: 1,
      totalCarts: 2,
      upsellProducts: 3,
      rewardTiers: 2,
      triggeredDiscounts: 1,
      monthlyTrackedEvents: 1000,
    },
    features: ["feature.basic_cart"],
    highlights: [
      "Up to 2 cart templates (1 active)",
      "3 upsells & 2 reward tiers",
      "1 triggered discount",
      "1,000 tracked events / mo",
    ],
  },
  STARTER: {
    tier: "STARTER",
    label: "Starter",
    tagline: "Growing stores unlocking upsells and add-ons",
    priceMonthlyUsd: 9.99,
    currencyCode: "USD",
    intervalDays: 30,
    trialDays: 7,
    billingPlanName: "Cartzen Starter",
    limits: {
      activeConfigurators: 3,
      assignedProducts: 10,
      activeCarts: 3,
      totalCarts: 5,
      upsellProducts: 10,
      rewardTiers: 4,
      triggeredDiscounts: 3,
      monthlyTrackedEvents: 15000,
    },
    features: [
      "feature.basic_cart",
      "feature.basic_conditions",
      "feature.upsells",
      "feature.addons",
    ],
    highlights: [
      "Up to 5 cart templates (3 active)",
      "10 upsells & 4 reward tiers",
      "Add-ons, announcements & 3 discounts",
      "15,000 tracked events / mo",
    ],
  },
  GROWTH: {
    tier: "GROWTH",
    label: "Growth",
    tagline: "Multi-tier rewards, triggered offers & attribution analytics",
    priceMonthlyUsd: 19.99,
    currencyCode: "USD",
    intervalDays: 30,
    trialDays: 7,
    billingPlanName: "Cartzen Growth",
    limits: {
      activeConfigurators: 10,
      assignedProducts: 50,
      activeCarts: 10,
      totalCarts: 20,
      upsellProducts: 50,
      rewardTiers: 8,
      triggeredDiscounts: 10,
      monthlyTrackedEvents: 75000,
    },
    features: [
      "feature.basic_cart",
      "feature.basic_conditions",
      "feature.upsells",
      "feature.addons",
      "feature.advanced_conditions",
      "feature.advanced_components",
      "feature.triggered_discounts",
      "feature.advanced_analytics",
    ],
    highlights: [
      "Up to 20 cart templates (10 active)",
      "50 upsells & 8 reward tiers",
      "10 discounts & revenue attribution",
      "75,000 tracked events / mo",
    ],
  },
  PRO: {
    tier: "PRO",
    label: "Pro",
    tagline: "Unlimited carts, Custom CSS & priority Shopify integration",
    priceMonthlyUsd: 39.99,
    currencyCode: "USD",
    intervalDays: 30,
    trialDays: 14,
    billingPlanName: "Cartzen Pro",
    limits: {
      activeConfigurators: null,
      assignedProducts: null,
      activeCarts: null,
      totalCarts: null,
      upsellProducts: null,
      rewardTiers: null,
      triggeredDiscounts: null,
      monthlyTrackedEvents: null,
    },
    features: [
      "feature.basic_cart",
      "feature.basic_conditions",
      "feature.upsells",
      "feature.addons",
      "feature.advanced_conditions",
      "feature.advanced_components",
      "feature.triggered_discounts",
      "feature.advanced_analytics",
      "feature.api_access",
      "feature.custom_css",
    ],
    highlights: [
      "Unlimited templates, upsells & tiers",
      "Unlimited tracked events / mo",
      "Global & Sticky Cart Custom CSS",
      "Full Shopify Function access + 14d trial",
    ],
  },
};

export const DEVELOPMENT_PLAN = {
  ...PLAN_DEFINITIONS.PRO,
  tier: "DEVELOPMENT",
  label: "Development stores",
  tagline: "Free for all Shopify development stores.",
  priceMonthlyUsd: 0,
  trialDays: 0,
  billingPlanName: null,
  features: FEATURE_KEYS,
  highlights: ["All Cartzen features included", "Unlimited Cartzen plan usage"],
} satisfies Omit<PlanDefinition, "tier"> & { tier: "DEVELOPMENT" };

export const ANNUAL_DISCOUNT_PCT = 20;

export type BillingIntervalChoice = "monthly" | "annual";

export interface PaidBillingPlanSpec {
  tier: Exclude<PlanTierValue, "FREE">;
  billingPlanName: string;
  annualBillingPlanName: string;
  priceMonthlyUsd: number;
  annualTotalUsd: number;
  annualMonthlyEquivalentUsd: number;
  currencyCode: "USD";
  trialDays: number;
}

export function getAnnualTotalUsd(priceMonthlyUsd: number): number {
  if (priceMonthlyUsd <= 0) return 0;
  return Number((priceMonthlyUsd * 12 * (1 - ANNUAL_DISCOUNT_PCT / 100)).toFixed(2));
}

export function getAnnualMonthlyEquivalentUsd(priceMonthlyUsd: number): number {
  if (priceMonthlyUsd <= 0) return 0;
  return Number((priceMonthlyUsd * (1 - ANNUAL_DISCOUNT_PCT / 100)).toFixed(2));
}

export const PAID_BILLING_PLANS: readonly PaidBillingPlanSpec[] = PLAN_TIERS.filter(
  (t): t is Exclude<PlanTierValue, "FREE"> => t !== "FREE" && Boolean(PLAN_DEFINITIONS[t].billingPlanName),
).map((tier) => {
  const def = PLAN_DEFINITIONS[tier];
  return {
    tier,
    billingPlanName: def.billingPlanName!,
    annualBillingPlanName: `${def.billingPlanName!} (Annual)`,
    priceMonthlyUsd: def.priceMonthlyUsd,
    annualTotalUsd: getAnnualTotalUsd(def.priceMonthlyUsd),
    annualMonthlyEquivalentUsd: getAnnualMonthlyEquivalentUsd(def.priceMonthlyUsd),
    currencyCode: def.currencyCode,
    trialDays: def.trialDays,
  };
});

export const ALL_SHOPIFY_BILLING_NAMES: readonly string[] = PAID_BILLING_PLANS.flatMap((p) => [
  p.billingPlanName,
  p.annualBillingPlanName,
]);

export function getBillingPlanName(
  tier: PlanTierValue,
  interval: BillingIntervalChoice = "monthly",
): string | null {
  const def = PLAN_DEFINITIONS[tier];
  if (!def.billingPlanName) return null;
  return interval === "annual" ? `${def.billingPlanName} (Annual)` : def.billingPlanName;
}

export function getPlanByBillingName(name: string | null | undefined): PlanDefinition | null {
  if (!name) return null;
  const normalized = name.trim().toLowerCase().replace(/\s*\(annual\)$/, "");
  for (const tier of PLAN_TIERS) {
    const def = PLAN_DEFINITIONS[tier];
    if (
      def.billingPlanName?.toLowerCase() === normalized ||
      def.label.toLowerCase() === normalized ||
      def.tier.toLowerCase() === normalized
    ) {
      return def;
    }
  }
  return null;
}

export function formatPlanPrice(plan: Pick<PlanDefinition, "priceMonthlyUsd">): string {
  if (plan.priceMonthlyUsd <= 0) return "Free";
  return `$${plan.priceMonthlyUsd.toFixed(2)}/mo`;
}

export function formatLimitValue(limit: number | null): string {
  return limit === null ? "Unlimited" : limit.toLocaleString();
}

export function hasFeature(
  planTier: PlanTierValue,
  featureKey: FeatureKey,
  isDevelopmentStore = false,
): boolean {
  const plan = isDevelopmentStore ? DEVELOPMENT_PLAN : PLAN_DEFINITIONS[planTier];
  return plan?.features.includes(featureKey) ?? false;
}

export function getFeatureMatrix() {
  return FEATURE_KEYS.map((featureKey) => ({
    featureKey,
    label: FEATURE_LABELS[featureKey],
    availability: Object.fromEntries(
      PLAN_TIERS.map((tier) => [tier, hasFeature(tier, featureKey)]),
    ) as Record<PlanTierValue, boolean>,
  }));
}
