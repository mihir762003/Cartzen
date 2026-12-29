import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../app/shopify.server", () => ({
  authenticate: {
    public: { appProxy: vi.fn() },
    admin: vi.fn(),
  },
}));

import {
  checkTotalCartLimit,
  checkTriggeredDiscountLimit,
  checkWidgetPlanLimits,
  getPlanUsageSnapshot,
  requestOrCancelPlan,
  syncBillingWithShopify,
  type ShopifyBillingContextLike,
} from "../../app/modules/billing/billing.server";
import { validateCustomCss } from "../../app/modules/entitlements/entitlements.server";
import {
  PAID_BILLING_PLANS,
  PLAN_DEFINITIONS,
  PLAN_TIERS,
  formatLimitValue,
  formatPlanPrice,
  getAnnualMonthlyEquivalentUsd,
  getAnnualTotalUsd,
  getBillingPlanName,
  getFeatureMatrix,
  getPlanByBillingName,
  hasFeature,
  type PlanTierValue,
} from "../../app/modules/entitlements/shared";
import { DEFAULT_CART_DESIGN } from "../../app/modules/icart/shared";
import {
  deleteTriggeredDiscountRule,
  ensureUnifiedDiscountSynced,
  syncICartToStorefront,
  toggleTriggeredDiscountRule,
  validateDiscountActivationEligibility,
} from "../../app/modules/icart/sync-icart.server";
import type { ShopScope } from "../../app/modules/tenancy/shop-scope.server";
import { handleTrackEventRequest } from "../../app/modules/analytics/track.server";
import { DiscountClass } from "../../extensions/cartzen-discount/generated/api";
import { cartDeliveryOptionsDiscountsGenerateRun } from "../../extensions/cartzen-discount/src/cart_delivery_options_discounts_generate_run";

function makeMockScope(overrides?: {
  planTier?: PlanTierValue;
  templates?: Array<{
    id: string;
    name: string;
    cartMode: "SLIDE_DRAWER";
    status: "ACTIVE" | "DRAFT";
    isDefault: boolean;
    customCss?: string | null;
    designJson?: unknown;
    widgets: Array<{
      id: string;
      widgetType: string;
      title: string;
      enabled: boolean;
      position: number;
      configJson: Record<string, unknown>;
    }>;
    discountSyncs: Array<{
      id: string;
      shopifyDiscountId?: string | null;
      syncKey?: string;
    }>;
  }>;
  stickyCustomCss?: string;
  triggeredDiscounts?: Array<{
    id: string;
    code: string;
    title: string;
    status: "DRAFT" | "ACTIVE";
    applicationMethod?: "CODE" | "AUTOMATIC";
    triggerMinCents: number;
    rewardType: "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_GIFT" | "FREE_SHIPPING";
    rewardValue: number;
    shopifyDiscountId?: string | null;
  }>;
  monthlyEventCount?: number;
}) {
  let currentTier: PlanTierValue = overrides?.planTier ?? "FREE";
  const templates = overrides?.templates ?? [];
  const recordedEvents: Array<Record<string, unknown>> = [];
  const updatedTemplates: Array<Record<string, unknown>> = [];
  let currentTriggeredDiscounts = overrides?.triggeredDiscounts ?? [];

  const scope = {
    shopId: "shop_test_1",
    subscription: {
      get: vi.fn(async () => ({
        id: "sub_1",
        shopId: "shop_test_1",
        planTier: currentTier,
        status: "ACTIVE",
        createdAt: new Date(0),
        updatedAt: new Date(0),
      })),
      setPlan: vi.fn(async (next: PlanTierValue) => {
        currentTier = next;
        return {
          id: "sub_1",
          shopId: "shop_test_1",
          planTier: next,
          status: "ACTIVE",
        };
      }),
    },
    customCss: {
      get: vi.fn(async () => ({
        planTier: currentTier,
        enabled: hasFeature(currentTier, "feature.custom_css"),
        savedCss: ".global-test { color: red; }",
        effectiveCss: hasFeature(currentTier, "feature.custom_css")
          ? ".global-test { color: red; }"
          : "",
      })),
    },
    icartMeta: {
      get: vi.fn(async () => ({
        discountCombinations: {
          productDiscounts: false,
          orderDiscounts: true,
          shippingDiscounts: true,
        },
        triggeredDiscounts: currentTriggeredDiscounts,
        stickyCustomCss: overrides?.stickyCustomCss ?? "",
      })),
      update: vi.fn(async (patch: { triggeredDiscounts?: typeof currentTriggeredDiscounts }) => {
        if (patch?.triggeredDiscounts) currentTriggeredDiscounts = patch.triggeredDiscounts;
        return null;
      }),
    },
    cartTemplates: {
      list: vi.fn(async () => templates),
      listActive: vi.fn(async () => templates.filter((t) => t.status === "ACTIVE")),
      find: vi.fn(async (id: string) => templates.find((t) => t.id === id) ?? null),
      update: vi.fn(async (id: string, patch: Record<string, unknown>) => {
        updatedTemplates.push({ id, ...patch });
        return null;
      }),
    },
    cartDiscounts: {
      listForShop: vi.fn(async () => []),
      listForTemplate: vi.fn(async () => []),
      upsert: vi.fn(async () => null),
      removeById: vi.fn(async () => true),
    },
    cartAnalytics: {
      monthlyEventCount: vi.fn(async () => overrides?.monthlyEventCount ?? 0),
      recordEvent: vi.fn(async (data: Record<string, unknown>) => {
        const rec = { id: `evt_${recordedEvents.length + 1}`, ...data };
        recordedEvents.push(rec);
        return rec;
      }),
    },
  } as unknown as ShopScope;

  return { scope, recordedEvents, updatedTemplates, getTier: () => currentTier };
}

describe("Cartzen Billing Configuration & Entitlements", () => {
  it("defines Free ($0), Starter ($9.99), Growth ($19.99), and Pro ($39.99) centrally", () => {
    expect(PLAN_TIERS).toEqual(["FREE", "STARTER", "GROWTH", "PRO"]);
    expect(formatPlanPrice(PLAN_DEFINITIONS.FREE)).toBe("Free");
    expect(formatPlanPrice(PLAN_DEFINITIONS.STARTER)).toBe("$9.99/mo");
    expect(formatPlanPrice(PLAN_DEFINITIONS.GROWTH)).toBe("$19.99/mo");
    expect(formatPlanPrice(PLAN_DEFINITIONS.PRO)).toBe("$39.99/mo");

    expect(PAID_BILLING_PLANS.map((p) => p.billingPlanName)).toEqual([
      "Cartzen Starter",
      "Cartzen Growth",
      "Cartzen Pro",
    ]);
    expect(getPlanByBillingName("Cartzen Growth")?.tier).toBe("GROWTH");
    expect(getPlanByBillingName("Cartzen Growth (Annual)")?.tier).toBe("GROWTH");
    expect(getBillingPlanName("PRO", "annual")).toBe("Cartzen Pro (Annual)");
    expect(getAnnualMonthlyEquivalentUsd(39.99)).toBe(31.99);
    expect(getAnnualTotalUsd(19.99)).toBe(191.9);
    expect(formatLimitValue(PLAN_DEFINITIONS.PRO.limits.totalCarts)).toBe("Unlimited");
  });

  it("assigns granular permissions per tier in the feature matrix", () => {
    const matrix = getFeatureMatrix();
    expect(hasFeature("FREE", "feature.basic_cart")).toBe(true);
    expect(hasFeature("FREE", "feature.upsells")).toBe(false);
    expect(hasFeature("FREE", "feature.custom_css")).toBe(false);

    expect(hasFeature("STARTER", "feature.upsells")).toBe(true);
    expect(hasFeature("STARTER", "feature.addons")).toBe(true);
    expect(hasFeature("STARTER", "feature.advanced_analytics")).toBe(false);

    expect(hasFeature("GROWTH", "feature.advanced_analytics")).toBe(true);
    expect(hasFeature("GROWTH", "feature.triggered_discounts")).toBe(true);
    expect(hasFeature("GROWTH", "feature.custom_css")).toBe(false);

    expect(hasFeature("PRO", "feature.custom_css")).toBe(true);
    expect(hasFeature("PRO", "feature.api_access")).toBe(true);
    expect(matrix.length).toBeGreaterThanOrEqual(10);
  });

  it("syncs active paid Shopify subscription to local Subscription table", async () => {
    const { scope, getTier } = makeMockScope({ planTier: "FREE" });
    const billing: ShopifyBillingContextLike = {
      check: vi.fn(async () => ({
        hasActivePayment: true,
        appSubscriptions: [
          { id: "gid://shopify/AppSubscription/111", name: "Cartzen Growth", status: "ACTIVE", test: true },
        ],
      })),
      request: vi.fn(),
      cancel: vi.fn(),
    };

    const res = await syncBillingWithShopify(billing, scope, { isTest: true });
    expect(res.synced).toBe(true);
    expect(res.planTier).toBe("GROWTH");
    expect(getTier()).toBe("GROWTH");
  });

  it("chooses highest tier when Shopify reports multiple active subscriptions and downgrades safely if absent", async () => {
    const { scope, getTier } = makeMockScope({ planTier: "FREE" });
    const billing: ShopifyBillingContextLike = {
      check: vi
        .fn()
        .mockResolvedValueOnce({
          hasActivePayment: true,
          appSubscriptions: [
            { id: "s1", name: "Cartzen Starter", status: "ACTIVE" },
            { id: "s2", name: "Cartzen Pro", status: "ACTIVE" },
          ],
        })
        .mockResolvedValueOnce({
          hasActivePayment: false,
          appSubscriptions: [],
        }),
      request: vi.fn(),
      cancel: vi.fn(),
    };

    await syncBillingWithShopify(billing, scope, { isTest: true });
    expect(getTier()).toBe("PRO");

    const downgrade = await syncBillingWithShopify(billing, scope, {
      isTest: true,
      downgradeIfAbsent: true,
    });
    expect(downgrade.planTier).toBe("FREE");
    expect(getTier()).toBe("FREE");
  });

  it("requests Shopify Billing approval for paid upgrades and cancels recurring charges on downgrade to Free", async () => {
    const { scope, getTier } = makeMockScope({ planTier: "STARTER" });
    const redirectErr = new Response(null, { status: 302, headers: { Location: "https://shop/confirm" } });
    const billing: ShopifyBillingContextLike = {
      check: vi.fn(async () => ({
        hasActivePayment: true,
        appSubscriptions: [{ id: "gid://shopify/AppSubscription/555", name: "Cartzen Starter" }],
      })),
      request: vi.fn(async () => {
        throw redirectErr;
      }),
      cancel: vi.fn(async () => ({})),
    };

    await expect(
      requestOrCancelPlan(billing, scope, "PRO", { returnUrl: "https://app.test/app/settings" }),
    ).rejects.toBe(redirectErr);
    expect(billing.request).toHaveBeenCalledWith({
      plan: "Cartzen Pro",
      isTest: true,
      returnUrl: "https://app.test/app/settings",
    });

    const freeRes = await requestOrCancelPlan(billing, scope, "FREE", {
      returnUrl: "https://app.test/app/settings",
    });
    expect(freeRes.ok).toBe(true);
    expect(billing.cancel).toHaveBeenCalledWith({
      subscriptionId: "gid://shopify/AppSubscription/555",
      prorate: true,
      isTest: true,
    });
    expect(getTier()).toBe("FREE");
  });

  it("enforces configurable plan usage limits for carts, upsells, reward tiers, and discounts", async () => {
    const twoCarts = [
      {
        id: "t1",
        name: "Cart 1",
        cartMode: "SLIDE_DRAWER" as const,
        status: "ACTIVE" as const,
        isDefault: true,
        designJson: DEFAULT_CART_DESIGN,
        widgets: [
          {
            id: "w1",
            widgetType: "PRODUCT_UPSELL",
            title: "Upsells",
            enabled: true,
            position: 1,
            configJson: { products: [{ id: "1" }, { id: "2" }] },
          },
          {
            id: "w2",
            widgetType: "PROGRESS_BAR",
            title: "Rewards",
            enabled: true,
            position: 2,
            configJson: { tiers: [{ id: "r1" }, { id: "r2" }] },
          },
        ],
        discountSyncs: [],
      },
      {
        id: "t2",
        name: "Cart 2",
        cartMode: "SLIDE_DRAWER" as const,
        status: "DRAFT" as const,
        isDefault: false,
        designJson: DEFAULT_CART_DESIGN,
        widgets: [],
        discountSyncs: [],
      },
    ];

    const freeScope = makeMockScope({
      planTier: "FREE",
      templates: twoCarts,
      triggeredDiscounts: [
        {
          id: "d1",
          code: "SAVE10",
          title: "10% off",
          status: "ACTIVE",
          triggerMinCents: 5000,
          rewardType: "PERCENTAGE",
          rewardValue: 10,
        },
      ],
      monthlyEventCount: 250,
    }).scope;

    expect((await checkTotalCartLimit(freeScope)).allowed).toBe(false);
    expect((await checkTriggeredDiscountLimit(freeScope)).allowed).toBe(false);
    expect(
      (await checkWidgetPlanLimits(freeScope, "PRODUCT_UPSELL", { products: [1, 2, 3, 4] })).allowed,
    ).toBe(false);
    expect(
      (await checkWidgetPlanLimits(freeScope, "PROGRESS_BAR", { tiers: [1, 2, 3] })).allowed,
    ).toBe(false);

    const snap = await getPlanUsageSnapshot(freeScope);
    expect(snap.usage).toEqual({
      totalCarts: 2,
      activeCarts: 1,
      maxUpsellsInCart: 2,
      maxRewardTiersInCart: 2,
      triggeredDiscounts: 1,
      monthlyTrackedEvents: 250,
    });

    const proScope = makeMockScope({ planTier: "PRO", templates: twoCarts }).scope;
    expect((await checkTotalCartLimit(proScope)).allowed).toBe(true);
    expect(
      (await checkWidgetPlanLimits(proScope, "PRODUCT_UPSELL", { products: [1, 2, 3, 4, 5, 6] })).allowed,
    ).toBe(true);
  });
});

describe("Confirmed Bug Regression Suite (BUG-001 to BUG-006)", () => {
  it("BUG-001: validates CSS safety and strips stickyCustomCss from storefront sync on non-Pro plans", async () => {
    expect(validateCustomCss("@import url('https://evil.test/x.css');").ok).toBe(false);
    expect(validateCustomCss(".icart-drawer { border-radius: 12px; }").ok).toBe(true);

    const adminCalls: Array<{ query: string; variables?: Record<string, unknown> }> = [];
    const mockAdmin = {
      graphql: vi.fn(async (query: string, opts?: { variables?: Record<string, unknown> }) => {
        adminCalls.push({ query, variables: opts?.variables });
        return {
          json: async () => ({
            data: {
              shopifyFunctions: { nodes: [{ id: "gid://shopify/ShopifyFunction/1", apiType: "discount", title: "cartzen-discount" }] },
              discountNodes: { nodes: [] },
              discountAutomaticAppCreate: { automaticAppDiscount: { discountId: "gid://shopify/DiscountAutomaticNode/9" }, userErrors: [] },
              metafieldsSet: { metafields: [{ id: "m1" }], userErrors: [] },
            },
          }),
        };
      }),
    };

    const free = makeMockScope({
      planTier: "FREE",
      stickyCustomCss: ".icart-sticky-bubble { background: red; }",
      templates: [
        {
          id: "t1",
          name: "Main",
          cartMode: "SLIDE_DRAWER",
          status: "ACTIVE",
          isDefault: true,
          customCss: ".tmpl-css { border: 2px solid green; }",
          designJson: DEFAULT_CART_DESIGN,
          widgets: [],
          discountSyncs: [],
        },
      ],
    });

    await syncICartToStorefront(mockAdmin as never, free.scope, "gid://shopify/Shop/1");
    const metafieldCallFree = adminCalls.find((c) => c.query.includes("metafieldsSet"));
    const payloadFree = JSON.parse(
      String((metafieldCallFree?.variables?.metafields as Array<{ value: string }>)[0].value),
    );
    expect(payloadFree.customCss).toBe("");
    expect(payloadFree.slideDrawer.customCss).toBeUndefined();

    adminCalls.length = 0;
    const pro = makeMockScope({
      planTier: "PRO",
      stickyCustomCss: ".icart-sticky-bubble { background: red; }",
      templates: [
        {
          id: "t1",
          name: "Main",
          cartMode: "SLIDE_DRAWER",
          status: "ACTIVE",
          isDefault: true,
          customCss: ".tmpl-css { border: 2px solid green; }",
          designJson: DEFAULT_CART_DESIGN,
          widgets: [],
          discountSyncs: [],
        },
      ],
    });
    await syncICartToStorefront(mockAdmin as never, pro.scope, "gid://shopify/Shop/1");
    const metafieldCallPro = adminCalls.find((c) => c.query.includes("metafieldsSet"));
    const payloadPro = JSON.parse(
      String((metafieldCallPro?.variables?.metafields as Array<{ value: string }>)[0].value),
    );
    expect(payloadPro.customCss).toContain(".icart-sticky-bubble");
    expect(payloadPro.slideDrawer.customCss).toContain(".tmpl-css");
  });

  it("BUG-003: syncs ACTIVE triggeredDiscounts into Shopify Function config while ignoring DRAFT ones", async () => {
    const adminCalls: Array<{ query: string; variables?: Record<string, unknown> }> = [];
    const mockAdmin = {
      graphql: vi.fn(async (query: string, opts?: { variables?: Record<string, unknown> }) => {
        adminCalls.push({ query, variables: opts?.variables });
        return {
          json: async () => ({
            data: {
              shopifyFunctions: { nodes: [{ id: "gid://shopify/ShopifyFunction/1", apiType: "discount", title: "cartzen-discount" }] },
              discountNodes: { nodes: [] },
              discountAutomaticAppCreate: {
                automaticAppDiscount: { discountId: "gid://shopify/DiscountAutomaticNode/77" },
                userErrors: [],
              },
              discountCodeBasicCreate: {
                codeDiscountNode: { id: "gid://shopify/DiscountCodeNode/88" },
                userErrors: [],
              },
              codeDiscountNodeByCode: null,
              metafieldsSet: { metafields: [{ id: "m1" }], userErrors: [] },
            },
          }),
        };
      }),
    };

    const { scope } = makeMockScope({
      planTier: "GROWTH",
      triggeredDiscounts: [
        {
          id: "td-live",
          code: "VIP20",
          title: "VIP $20 Off",
          status: "ACTIVE",
          applicationMethod: "AUTOMATIC",
          triggerMinCents: 12000,
          rewardType: "FIXED_AMOUNT",
          rewardValue: 2000,
        },
        {
          id: "td-code",
          code: "WELCOME10",
          title: "WELCOME10 · 30$ CART DRAWER",
          status: "ACTIVE",
          triggerMinCents: 3000,
          rewardType: "PERCENTAGE",
          rewardValue: 10,
        },
        {
          id: "td-draft",
          code: "DRAFT50",
          title: "Draft 50%",
          status: "DRAFT",
          applicationMethod: "AUTOMATIC",
          triggerMinCents: 5000,
          rewardType: "PERCENTAGE",
          rewardValue: 50,
        },
      ],
      templates: [
        {
          id: "t1",
          name: "Main",
          cartMode: "SLIDE_DRAWER",
          status: "ACTIVE",
          isDefault: true,
          designJson: DEFAULT_CART_DESIGN,
          widgets: [],
          discountSyncs: [],
        },
      ],
    });

    const res = await syncICartToStorefront(mockAdmin as never, scope, "gid://shopify/Shop/1");
    expect(res.syncedDiscounts).toBe(2);
    const codeCreateCall = adminCalls.find((c) => c.query.includes("discountCodeBasicCreate"));
    expect(codeCreateCall).toBeDefined();
    const fnMetaCall = adminCalls.find(
      (c) =>
        c.query.includes("metafieldsSet") &&
        (c.variables?.metafields as Array<{ ownerId: string }>)?.[0]?.ownerId ===
          "gid://shopify/DiscountAutomaticNode/77",
    );
    const metafields = fnMetaCall?.variables?.metafields as Array<{ value: string }>;
    const fnCfg = JSON.parse(metafields[0].value);
    expect(fnCfg.orderDiscounts).toHaveLength(1);
    expect(fnCfg.orderDiscounts[0]).toMatchObject({
      id: "triggered-td-live",
      title: "VIP $20 Off",
      thresholdCents: 12000,
      valueType: "FIXED_AMOUNT",
      value: 2000,
    });
  });

  it("BUG-004: selects the highest unlocked FREE_SHIPPING threshold deterministically", () => {
    const res = cartDeliveryOptionsDiscountsGenerateRun({
      presentmentCurrencyRate: "1.0",
      cart: {
        lines: [
          {
            quantity: 1,
            cost: { subtotalAmount: { amount: "120.00" } },
            attribute: null,
          },
          {
            quantity: 1,
            cost: { subtotalAmount: { amount: "90.00" } },
            attribute: { value: "true" },
          },
        ],
        deliveryGroups: [{ id: "gid://shopify/CartDeliveryGroup/1" }],
      },
      discount: {
        discountClasses: [DiscountClass.Shipping],
        metafield: {
          jsonValue: {
            freeShippings: [
              { id: "fs-low", title: "Standard Free Shipping ($50)", thresholdType: "CART_VALUE", thresholdCents: 5000 },
              { id: "fs-mid", title: "Express Free Shipping ($100)", thresholdType: "CART_VALUE", thresholdCents: 10000 },
              { id: "fs-high", title: "VIP Free Shipping ($200)", thresholdType: "CART_VALUE", thresholdCents: 20000 },
            ],
          },
        },
      },
    } as never);

    expect(res.operations).toHaveLength(1);
    const candidate = res.operations[0].deliveryDiscountsAdd?.candidates[0];
    expect(candidate?.message).toBe("Express Free Shipping ($100)");
  });

  it("BUG-002 & BUG-005: App Proxy track endpoint verifies HMAC, prevents spoofed methods/events, and records telemetry", async () => {
    const { scope, recordedEvents } = makeMockScope({
      templates: [
        {
          id: "tmpl-live",
          name: "Live Cart",
          cartMode: "SLIDE_DRAWER",
          status: "ACTIVE",
          isDefault: true,
          designJson: DEFAULT_CART_DESIGN,
          widgets: [],
          discountSyncs: [],
        },
      ],
    });

    const mockDb = {
      shop: { findUnique: vi.fn(async () => ({ id: "shop_test_1" })) },
      cartTemplate: {
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
          where.id === "tmpl-live" ? { id: "tmpl-live" } : null,
        ),
        findMany: vi.fn(async () => [{ id: "tmpl-live" }]),
      },
      subscription: { findUnique: vi.fn(async () => null) },
      cartAnalyticsEvent: {
        count: vi.fn(async () => 0),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) =>
          scope.cartAnalytics.recordEvent(data as never),
        ),
      },
    };

    const badSig = await handleTrackEventRequest(
      new Request("https://app.test/apps/cartzen/track", { method: "POST", body: "{}" }),
      {
        db: mockDb as never,
        authenticateAppProxy: async () => {
          throw new Error("Invalid HMAC");
        },
      },
    );
    expect(badSig.status).toBe(401);

    const badEvent = await handleTrackEventRequest(
      new Request("https://app.test/apps/cartzen/track", {
        method: "POST",
        body: JSON.stringify({ eventType: "DROP_TABLES" }),
      }),
      {
        db: mockDb as never,
        authenticateAppProxy: async () => ({ session: { shop: "demo.myshopify.com" } }),
      },
    );
    expect(badEvent.status).toBe(400);

    const goodAddon = await handleTrackEventRequest(
      new Request("https://app.test/apps/cartzen/track", {
        method: "POST",
        body: JSON.stringify({
          eventType: "UPSELL_ADD",
          templateId: "foreign-tenant-id",
          upsellProductId: "addon:999",
          revenueCents: 499,
        }),
      }),
      {
        db: mockDb as never,
        authenticateAppProxy: async () => ({ session: { shop: "demo.myshopify.com" } }),
      },
    );
    expect(goodAddon.status).toBe(200);
    // Foreign templateId ignored and cleanly resolved to the shop's own active template
    expect(recordedEvents[0]).toMatchObject({
      templateId: "tmpl-live",
      eventType: "UPSELL_ADD",
      upsellProductId: "addon:999",
      revenueCents: 499,
    });
  });

  it("BUG-005 & BUG-006: storefront assets stay within Shopify size limits and preserve telemetry + checkout discount", () => {
    const coreMin = fs.readFileSync(
      path.resolve("extensions/configurator-theme/assets/icart-core.js"),
      "utf8",
    );
    const guardSize = fs.statSync(
      path.resolve("extensions/configurator-theme/assets/icart-guard.js"),
    ).size;
    expect(guardSize).toBeLessThan(10_000);
    expect(coreMin).toContain("/apps/cartzen/track");
    expect(coreMin).toContain("CART_OPEN");
    expect(coreMin).toContain("UPSELL_ADD");
    expect(coreMin).toContain("REWARD_UNLOCK");
    expect(coreMin).toContain("CHECKOUT_CLICK");
    expect(coreMin).toContain("checkout?discount=");

    const dashboardSrc = fs.readFileSync(
      path.resolve("app/routes/app._index.tsx"),
      "utf8",
    );
    expect(dashboardSrc).toContain("addonsRevenueCents");
    expect(dashboardSrc).toContain("storefrontPreviewUrl");
    expect(dashboardSrc).toContain("target=\"_blank\"");
  });

  it("toggles code discounts between ACTIVE and DRAFT (deactivating/activating in Shopify) and deletes cleanly", async () => {
    const adminQueries: string[] = [];
    const mockAdmin = {
      graphql: vi.fn(async (query: string) => {
        adminQueries.push(query);
        return {
          json: async () => ({
            data: {
              shopifyFunctions: { nodes: [] },
              discountNodes: { nodes: [] },
              discountCodeBasicUpdate: {
                codeDiscountNode: { id: "gid://shopify/DiscountCodeNode/99" },
                userErrors: [],
              },
              discountCodeDeactivate: { userErrors: [] },
              discountCodeActivate: { userErrors: [] },
              discountCodeDelete: { deletedCodeDiscountId: "gid://shopify/DiscountCodeNode/99" },
              metafieldsSet: { metafields: [{ id: "m1" }], userErrors: [] },
            },
          }),
        };
      }),
    };

    const { scope } = makeMockScope({
      planTier: "GROWTH",
      triggeredDiscounts: [
        {
          id: "d-1",
          code: "WELCOME10",
          title: "30$ CART DRAWER",
          status: "ACTIVE",
          applicationMethod: "CODE",
          triggerMinCents: 3000,
          rewardType: "PERCENTAGE",
          rewardValue: 10,
          shopifyDiscountId: "gid://shopify/DiscountCodeNode/99",
        },
      ],
    });

    const draftRes = await toggleTriggeredDiscountRule(
      mockAdmin as never,
      scope,
      "gid://shopify/Shop/1",
      "d-1",
    );
    expect(draftRes.status).toBe("DRAFT");
    expect(adminQueries.some((q) => q.includes("discountCodeDeactivate"))).toBe(true);
    expect((await scope.icartMeta.get()).triggeredDiscounts[0].status).toBe("DRAFT");

    const activeRes = await toggleTriggeredDiscountRule(
      mockAdmin as never,
      scope,
      "gid://shopify/Shop/1",
      "d-1",
    );
    expect(activeRes.status).toBe("ACTIVE");
    expect(adminQueries.some((q) => q.includes("discountCodeActivate"))).toBe(true);
    expect((await scope.icartMeta.get()).triggeredDiscounts[0].status).toBe("ACTIVE");

    const delRes = await deleteTriggeredDiscountRule(
      mockAdmin as never,
      scope,
      "gid://shopify/Shop/1",
      "d-1",
    );
    expect(delRes.ok).toBe(true);
    expect(adminQueries.some((q) => q.includes("discountCodeDelete"))).toBe(true);
    expect((await scope.icartMeta.get()).triggeredDiscounts).toHaveLength(0);
  });

  it("forces productDiscounts combination on code discounts when Cartzen has active free gifts and upgrades stale syncVersion", async () => {
    const codeCalls: Array<Record<string, unknown>> = [];
    const mockAdmin = {
      graphql: vi.fn(async (query: string, opts?: { variables?: Record<string, unknown> }) => {
        if (query.includes("discountCodeBasicUpdate") && opts?.variables) {
          codeCalls.push(opts.variables);
        }
        return {
          json: async () => ({
            data: {
              shopifyFunctions: { nodes: [{ id: "gid://shopify/ShopifyFunction/1", apiType: "discount", title: "cartzen-discount" }] },
              discountNodes: { nodes: [] },
              discountAutomaticAppCreate: {
                automaticAppDiscount: { discountId: "gid://shopify/DiscountAutomaticNode/77" },
                userErrors: [],
              },
              discountCodeBasicUpdate: {
                codeDiscountNode: { id: "gid://shopify/DiscountCodeNode/99" },
                userErrors: [],
              },
              discountCodeActivate: { userErrors: [] },
              metafieldsSet: { metafields: [{ id: "m1" }], userErrors: [] },
            },
          }),
        };
      }),
    };

    const { scope } = makeMockScope({
      planTier: "GROWTH",
      triggeredDiscounts: [
        {
          id: "d-welcome",
          code: "WELCOME10",
          title: "30$ CART DRAWER",
          status: "ACTIVE",
          applicationMethod: "CODE",
          triggerMinCents: 3000,
          rewardType: "PERCENTAGE",
          rewardValue: 10,
          shopifyDiscountId: "gid://shopify/DiscountCodeNode/99",
        },
      ],
      templates: [
        {
          id: "t1",
          name: "Main",
          cartMode: "SLIDE_DRAWER",
          status: "ACTIVE",
          isDefault: true,
          designJson: DEFAULT_CART_DESIGN,
          widgets: [
            {
              id: "w-pb",
              widgetType: "PROGRESS_BAR",
              title: "Rewards Progress Bar",
              position: 1,
              enabled: true,
              configJson: {
                tiers: [
                  {
                    id: "t-gift",
                    title: "Free Product",
                    rewardType: "FREE_GIFT",
                    thresholdType: "SUBTOTAL",
                    thresholdValue: 20000,
                    discountValue: 0,
                    giftProductId: "gid://shopify/Product/123",
                    giftVariantId: "gid://shopify/ProductVariant/456",
                  },
                ],
              },
            },
          ],
          discountSyncs: [
            {
              id: "s-1",
              shopifyDiscountId: "gid://shopify/DiscountAutomaticNode/77",
              syncKey: "cartzen-discount",
            },
          ],
        },
      ],
    });

    const res = await ensureUnifiedDiscountSynced(mockAdmin as never, scope, "gid://shopify/Shop/1");
    expect(res.migrated).toBe(true);
    expect(codeCalls).toHaveLength(1);
    const basicInput = codeCalls[0].basicCodeDiscount as { combinesWith: Record<string, boolean> };
    expect(basicInput.combinesWith).toEqual({
      productDiscounts: true,
      orderDiscounts: true,
      shippingDiscounts: true,
    });
    expect((await scope.icartMeta.get()).triggeredDiscounts[0].syncVersion).toBe(2);
  });

  it("blocks activating/creating live discounts when limit is hit or Shopify automatic capacity is full, and unlocks after drafting or deleting old one", async () => {
    const cleanAdmin = {
      graphql: vi.fn(async () => ({
        json: async () => ({
          data: {
            discountNodes: { nodes: [] },
            discountCodeBasicCreate: { codeDiscountNode: { id: "gid://shopify/DiscountCodeNode/202" }, userErrors: [] },
            discountCodeDeactivate: { userErrors: [] },
            discountCodeActivate: { userErrors: [] },
            metafieldsSet: { metafields: [{ id: "m1" }], userErrors: [] },
          },
        }),
      })),
    };

    const { scope } = makeMockScope({
      planTier: "FREE",
      triggeredDiscounts: [
        {
          id: "d-live",
          code: "FIRST10",
          title: "10% Off",
          status: "ACTIVE",
          applicationMethod: "CODE",
          triggerMinCents: 5000,
          rewardType: "PERCENTAGE",
          rewardValue: 10,
          shopifyDiscountId: "gid://shopify/DiscountCodeNode/201",
        },
        {
          id: "d-draft",
          code: "SECOND15",
          title: "15% Off",
          status: "DRAFT",
          applicationMethod: "CODE",
          triggerMinCents: 7500,
          rewardType: "PERCENTAGE",
          rewardValue: 15,
        },
      ],
    });

    // Free plan allows 1 active rule: activating d-draft is blocked while d-live is ACTIVE
    const blocked = await toggleTriggeredDiscountRule(cleanAdmin as never, scope, "gid://shopify/Shop/1", "d-draft");
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe("DRAFT");
    expect(blocked.warning).toMatch(/Draft or Delete/i);

    // Move d-live to Draft -> frees slot, now d-draft can be activated!
    const drafted = await toggleTriggeredDiscountRule(cleanAdmin as never, scope, "gid://shopify/Shop/1", "d-live");
    expect(drafted.ok).toBe(true);
    expect(drafted.status).toBe("DRAFT");

    const activated = await toggleTriggeredDiscountRule(cleanAdmin as never, scope, "gid://shopify/Shop/1", "d-draft");
    expect(activated.ok).toBe(true);
    expect(activated.status).toBe("ACTIVE");

    // Shopify 5/5 active app automatic discount limit reached on a GROWTH shop without Cartzen Rewards
    const fullShopifyAdmin = {
      graphql: vi.fn(async () => ({
        json: async () => ({
          data: {
            discountNodes: {
              nodes: [1, 2, 3, 4, 5].map((i) => ({
                id: `gid://shopify/DiscountAutomaticNode/${i}`,
                discount: { __typename: "DiscountAutomaticApp", title: `Other App ${i}` },
              })),
            },
          },
        }),
      })),
    };
    const growthShop = makeMockScope({ planTier: "GROWTH", triggeredDiscounts: [] }).scope;
    const shopifyBlocked = await validateDiscountActivationEligibility(fullShopifyAdmin as never, growthShop, {
      code: "AUTO10",
      applicationMethod: "AUTOMATIC",
    });
    expect(shopifyBlocked.allowed).toBe(false);
    if (!shopifyBlocked.allowed) {
      expect(shopifyBlocked.reason).toMatch(/5\/5 app discounts/);
    }
  });
});
