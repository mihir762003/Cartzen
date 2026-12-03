export const PLAN_TIERS = ["FREE", "STARTER", "GROWTH", "PRO"] as const;
export type PlanTierValue = (typeof PLAN_TIERS)[number];

export const FEATURE_KEYS = [
  "feature.basic_conditions",
  "feature.advanced_conditions",
  "feature.advanced_components",
  "feature.advanced_analytics",
  "feature.api_access",
  "feature.custom_css",
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

export interface PlanDefinition {
  tier: PlanTierValue;
  label: string;
  tagline: string;
  limits: {
    activeConfigurators: number | null;
    assignedProducts: number | null;
  };
  features: readonly FeatureKey[];
  highlights: readonly string[];
}

export const PLAN_DEFINITIONS: Record<PlanTierValue, PlanDefinition> = {
  FREE: {
    tier: "FREE",
    label: "Free",
    tagline: "Essential configurators for getting started",
    limits: { activeConfigurators: 1, assignedProducts: 3 },
    features: [],
    highlights: [
      "1 active configurator, up to 3 products",
      "Essential input components & basic preview",
      "Standard visual styling",
    ],
  },
  STARTER: {
    tier: "STARTER",
    label: "Starter",
    tagline: "Growing stores with multiple products",
    limits: { activeConfigurators: 5, assignedProducts: 25 },
    features: ["feature.basic_conditions"],
    highlights: [
      "5 active configurators, up to 25 products",
      "Basic conditional visibility rules",
      "Reusable saved components",
    ],
  },
  GROWTH: {
    tier: "GROWTH",
    label: "Growth",
    tagline: "Advanced logic, components & analytics",
    limits: { activeConfigurators: 25, assignedProducts: 250 },
    features: [
      "feature.basic_conditions",
      "feature.advanced_conditions",
      "feature.advanced_components",
      "feature.advanced_analytics",
    ],
    highlights: [
      "25 active configurators, up to 250 products",
      "Nested AND/OR conditional logic & advanced components",
      "Funnel & option performance analytics",
    ],
  },
  PRO: {
    tier: "PRO",
    label: "Pro",
    tagline: "Full developer power, API access & Custom CSS",
    limits: { activeConfigurators: null, assignedProducts: null },
    features: [
      "feature.basic_conditions",
      "feature.advanced_conditions",
      "feature.advanced_components",
      "feature.advanced_analytics",
      "feature.api_access",
      "feature.custom_css",
    ],
    highlights: [
      "Unlimited active configurators & products",
      "Custom CSS editor & scoped storefront styling (Pro only)",
      "Developer API credentials, webhooks & diagnostics",
    ],
  },
};

export function hasFeature(
  planTier: PlanTierValue,
  featureKey: FeatureKey,
): boolean {
  return PLAN_DEFINITIONS[planTier].features.includes(featureKey);
}

export function getFeatureMatrix() {
  return FEATURE_KEYS.map((featureKey) => ({
    featureKey,
    availability: Object.fromEntries(
      PLAN_TIERS.map((tier) => [tier, hasFeature(tier, featureKey)]),
    ) as Record<PlanTierValue, boolean>,
  }));
}
