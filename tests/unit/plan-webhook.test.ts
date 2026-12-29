import { describe, expect, it, vi } from "vitest";

import { applyActiveSubscriptions } from "../../app/modules/billing/billing.server";
import { PLAN_DEFINITIONS } from "../../app/modules/entitlements/shared";
import type { ShopScope } from "../../app/modules/tenancy/shop-scope.server";

function fakeScope(planTier: string) {
  const setPlan = vi.fn();
  return { setPlan, scope: { subscription: { get: async () => ({ planTier }), setPlan } } as unknown as ShopScope };
}

describe("app_subscriptions/update", () => {
  it("downgrades to Free when Shopify reports no active subscription", async () => {
    const { scope, setPlan } = fakeScope("PRO");
    expect(await applyActiveSubscriptions(scope, [])).toBe("FREE");
    expect(setPlan).toHaveBeenCalledWith("FREE");
  });

  it("keeps the plan that is still active", async () => {
    const name = PLAN_DEFINITIONS.PRO.billingPlanName;
    expect(name).toBeTruthy();
    const { scope, setPlan } = fakeScope("PRO");
    expect(await applyActiveSubscriptions(scope, [{ name: name!, status: "ACTIVE" }])).toBe("PRO");
    expect(setPlan).not.toHaveBeenCalled();
  });
});
