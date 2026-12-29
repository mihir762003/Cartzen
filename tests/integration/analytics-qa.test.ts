import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import db from "../../app/db.server";
import { handleTrackEventRequest } from "../../app/modules/analytics/track.server";
import { fetchShopCurrency } from "../../app/modules/products/shopify-products.server";
import { requireShop } from "../../app/modules/shops/require-shop.server";
import { shopScope } from "../../app/modules/tenancy/shop-scope.server";
import { action, loader } from "../../app/routes/app.analytics";
import { createShop, resetDatabase } from "../helpers/fixtures";

vi.mock("../../app/modules/shops/require-shop.server", () => ({ requireShop: vi.fn() }));
vi.mock("../../app/modules/products/shopify-products.server", () => ({
  fetchShopCurrency: vi.fn(),
}));

describe("Analytics end-to-end QA pipeline", () => {
  let shopDomain: string;
  let scope: ReturnType<typeof shopScope>;
  let shopId: string;
  let activeTemplateId: string;
  let draftTemplateId: string;
  let otherScope: ReturnType<typeof shopScope>;

  beforeEach(async () => {
    await resetDatabase();
    const shop = await createShop("analytics-qa");
    const otherShop = await createShop("other-analytics-qa");
    shopId = shop.id;
    shopDomain = shop.domain;
    scope = shopScope(db, shop.id);
    otherScope = shopScope(db, otherShop.id);

    vi.mocked(fetchShopCurrency).mockResolvedValue({
      currencyCode: "USD",
      moneyFormat: "${{amount}}",
    } as Awaited<ReturnType<typeof fetchShopCurrency>>);

    vi.mocked(requireShop).mockResolvedValue({
      scope,
      shop,
      admin: {},
    } as unknown as Awaited<ReturnType<typeof requireShop>>);

    activeTemplateId = (
      await scope.cartTemplates.create({
        name: "Live Cart",
        cartMode: "SLIDE_DRAWER",
        status: "ACTIVE",
        isDefault: true,
      })
    ).id;
    draftTemplateId = (
      await scope.cartTemplates.create({
        name: "Draft Cart",
        cartMode: "SLIDE_DRAWER",
        status: "DRAFT",
      })
    ).id;
  });

  afterAll(() => db.$disconnect());

  function sendProxyTrack(body: unknown, method = "POST", domain = shopDomain) {
    return handleTrackEventRequest(
      new Request("https://app.example.com/apps/cartzen/track", {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "POST" ? JSON.stringify(body) : undefined,
      }),
      {
        db,
        authenticateAppProxy: async () => ({ session: { shop: domain } }),
      },
    );
  }

  it("rejects non-POST, invalid proxy signature, and unsupported event types", async () => {
    const getRes = await sendProxyTrack({}, "GET");
    expect(getRes.status).toBe(405);

    const badSig = await handleTrackEventRequest(
      new Request("https://app.example.com/apps/cartzen/track", {
        method: "POST",
        body: JSON.stringify({ eventType: "CART_OPEN" }),
      }),
      {
        db,
        authenticateAppProxy: async () => {
          throw new Error("Invalid HMAC");
        },
      },
    );
    expect(badSig.status).toBe(401);

    const badEvent = await sendProxyTrack({ eventType: "INVALID_TYPE" });
    expect(badEvent.status).toBe(400);
  });

  it("stops storing events once the Free plan's monthly limit is reached", async () => {
    await db.cartAnalyticsEvent.createMany({
      data: Array.from({ length: 1000 }, () => ({ shopId, eventType: "CART_OPEN" as const })),
    });
    const res = await sendProxyTrack({ eventType: "CART_OPEN" });
    expect(res.status).toBe(200);
    expect(await db.cartAnalyticsEvent.count({ where: { shopId } })).toBe(1000);
  });

  it("records storefront events via App Proxy, splits upsell vs addon revenue, and enforces template/shop isolation", async () => {
    expect((await sendProxyTrack({ eventType: "CART_OPEN" })).status).toBe(200);
    expect((await sendProxyTrack({ eventType: "CART_OPEN" })).status).toBe(200);
    expect((await sendProxyTrack({ eventType: "UPSELL_CLICK", upsellProductId: "var-1" })).status).toBe(200);
    expect(
      (await sendProxyTrack({ eventType: "UPSELL_ADD", upsellProductId: "var-1", revenueCents: 2500 })).status,
    ).toBe(200);
    expect(
      (await sendProxyTrack({ eventType: "UPSELL_ADD", upsellProductId: "addon:var-2", revenueCents: 499 })).status,
    ).toBe(200);
    expect((await sendProxyTrack({ eventType: "REWARD_UNLOCK", upsellProductId: "tier-shipping" })).status).toBe(200);
    expect((await sendProxyTrack({ eventType: "CHECKOUT_CLICK", revenueCents: 99999 })).status).toBe(200);

    // Other shop isolation: record an event on draft/other shop
    await otherScope.cartAnalytics.recordEvent({
      eventType: "UPSELL_ADD",
      revenueCents: 9900,
    });
    await scope.cartAnalytics.recordEvent({
      templateId: draftTemplateId,
      eventType: "CART_OPEN",
    });

    const allSummary = await scope.cartAnalytics.summary({ days: 30, templateId: "all" });
    expect(allSummary.cartOpens).toBe(3); // 2 active + 1 draft
    expect(allSummary.upsellClicks).toBe(1);
    expect(allSummary.upsellAdds).toBe(2);
    expect(allSummary.rewardUnlocks).toBe(1);
    expect(allSummary.checkoutClicks).toBe(1);
    expect(allSummary.upsellRevenueCents).toBe(2500);
    expect(allSummary.addonsRevenueCents).toBe(499);
    expect(allSummary.totalRevenueCents).toBe(2999);
    expect(allSummary.dailySeries).toHaveLength(30);
    const todayBucket = allSummary.dailySeries[allSummary.dailySeries.length - 1];
    expect(todayBucket.cartOpens).toBe(3);
    expect(todayBucket.checkoutClicks).toBe(1);
    expect(todayBucket.upsellRevenueCents).toBe(2500);
    expect(todayBucket.addonsRevenueCents).toBe(499);

    const activeOnly = await scope.cartAnalytics.summary({ days: 7, templateId: activeTemplateId });
    expect(activeOnly.cartOpens).toBe(2);
    expect(activeOnly.checkoutClicks).toBe(1);
    expect(activeOnly.totalRevenueCents).toBe(2999);

    const monthly = await scope.cartAnalytics.monthlyEventCount();
    expect(monthly).toBe(8);
  });

  it("handles Test events action, normalizes invalid cartId filter, and enforces Growth plan gate on event log", async () => {
    const form = new URLSearchParams({
      intent: "record-test-event",
      templateId: activeTemplateId,
      eventType: "UPSELL_ADD",
      channel: "addon",
      revenueDollars: "12.50",
    });
    const actRes = await action({
      request: new Request("http://localhost/app/analytics?tab=test", {
        method: "POST",
        body: form,
      }),
      params: {},
      context: {},
      url: new URL("http://localhost/app/analytics?tab=test"),
      pattern: "/app/analytics",
    } as never);
    expect(actRes).toMatchObject({ ok: true });

    // Free plan: advanced analytics locked, invalid cartId falls back to "all"
    const freeLoader = await loader({
      request: new Request("http://localhost/app/analytics?days=7&cartId=nonexistent_id"),
      params: {},
      context: {},
      url: new URL("http://localhost/app/analytics?days=7&cartId=nonexistent_id"),
      pattern: "/app/analytics",
    } as never);
    expect(freeLoader.cartId).toBe("all");
    expect(freeLoader.canAdvancedAnalytics).toBe(false);
    expect(freeLoader.summary.addonsRevenueCents).toBe(1250);

    // Upgrade to GROWTH -> unlocks Event Attribution Log
    await db.subscription.create({
      data: {
        shopId,
        planTier: "GROWTH",
        status: "ACTIVE",
      },
    });
    const growthLoader = await loader({
      request: new Request(`http://localhost/app/analytics?days=7&cartId=${activeTemplateId}`),
      params: {},
      context: {},
      url: new URL(`http://localhost/app/analytics?days=7&cartId=${activeTemplateId}`),
      pattern: "/app/analytics",
    } as never);
    expect(growthLoader.cartId).toBe(activeTemplateId);
    expect(growthLoader.canAdvancedAnalytics).toBe(true);
    expect(growthLoader.summary.recentEvents).toHaveLength(1);
    expect(growthLoader.summary.recentEvents[0].revenueCents).toBe(1250);
  });
});
