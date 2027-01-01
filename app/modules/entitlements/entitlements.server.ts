import {
  DEVELOPMENT_PLAN,
  PLAN_DEFINITIONS,
  type FeatureKey,
  type PlanTierValue,
} from "./shared";
import type { ShopScope } from "../tenancy/shop-scope.server";

export class EntitlementError extends Error {
  readonly status = 403;
  readonly featureKey: FeatureKey;
  readonly requiredPlan: PlanTierValue;

  constructor(featureKey: FeatureKey, requiredPlan: PlanTierValue = "PRO") {
    super(`Feature "${featureKey}" requires the ${requiredPlan} plan.`);
    this.featureKey = featureKey;
    this.requiredPlan = requiredPlan;
  }
}

export async function getShopEntitlements(scope: ShopScope) {
  const subscription = await scope.subscription.get();
  const planTier = subscription.planTier as PlanTierValue;
  const plan = subscription.isDevelopmentStore ? DEVELOPMENT_PLAN : PLAN_DEFINITIONS[planTier];

  return {
    planTier,
    plan,
    status: subscription.status,
    can: (featureKey: FeatureKey) => plan.features.includes(featureKey),
  };
}

/**
 * Enforces feature entitlement on the backend. Never rely on UI gating alone.
 */
export async function requireEntitlement(
  scope: ShopScope,
  featureKey: FeatureKey,
) {
  const entitlements = await getShopEntitlements(scope);
  if (!entitlements.can(featureKey)) {
    throw new EntitlementError(featureKey, "PRO");
  }
  return entitlements;
}

const MAX_CSS_BYTES = 20_000;
const FORBIDDEN_CSS_PATTERNS = [
  /<\/?style/i,
  /<\/?script/i,
  /javascript\s*:/i,
  /expression\s*\(/i,
  /@import\b/i,
  /behavior\s*:/i,
  /-moz-binding\s*:/i,
];

/**
 * Validates and normalizes Pro Custom CSS before storage or publishing.
 */
export function validateCustomCss(
  rawCss: string,
): { ok: true; css: string } | { ok: false; error: string } {
  const trimmed = rawCss.trim();
  if (Buffer.byteLength(trimmed, "utf8") > MAX_CSS_BYTES) {
    return { ok: false, error: "Custom CSS must be 20 KB or smaller." };
  }

  for (const pattern of FORBIDDEN_CSS_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        ok: false,
        error:
          "Custom CSS contains disallowed directives (@import, script/style tags, or legacy expressions).",
      };
    }
  }

  return { ok: true, css: trimmed };
}
