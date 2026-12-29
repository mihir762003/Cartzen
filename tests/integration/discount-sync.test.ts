import { afterAll, beforeEach, describe, expect, it } from "vitest";

import db from "../../app/db.server";
import { extractWebhookOrderAttribution } from "../../app/modules/analytics/orders.server";
import {
  deleteTriggeredDiscountRule,
  ensureUnifiedDiscountSynced,
  syncICartToStorefront,
  toggleTriggeredDiscountRule,
} from "../../app/modules/icart/sync-icart.server";
import type { StoreTriggeredDiscount } from "../../app/modules/icart/shared";
import { shopScope } from "../../app/modules/tenancy/shop-scope.server";
import { action as ordersCreate } from "../../app/routes/webhooks.orders.create";
import { createShop, resetDatabase, webhookRequest } from "../helpers/fixtures";
import { json } from "../helpers/network";

type Call = { op: string; variables: Record<string, unknown> };

/** Answers every Admin operation; the merchant already owns code SUMMER10. */
function fakeAdmin(responses: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const data: Record<string, unknown> = {
    ICartFindCodeDiscount: { codeDiscountNodeByCode: { id: "gid://shopify/DiscountCodeNode/merchant" } },
    ICartCreateAppDiscount: {
      discountAutomaticAppCreate: { automaticAppDiscount: { discountId: "gid://app/1" }, userErrors: [] },
    },
    ICartUpdateBasicCodeDiscount: {
      discountCodeBasicUpdate: { codeDiscountNode: { id: "gid://code/1" }, userErrors: [] },
    },
    ICartCreateBasicCodeDiscount: {
      discountCodeBasicCreate: { codeDiscountNode: { id: "gid://code/1" }, userErrors: [] },
    },
    ...responses,
  };
  return {
    calls,
    graphql: async (query: string, options?: { variables?: Record<string, unknown> }) => {
      const op = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "";
      calls.push({ op, variables: options?.variables ?? {} });
      return json({ data: data[op] ?? {} });
    },
  };
}

const rule = (patch: Partial<StoreTriggeredDiscount> = {}): StoreTriggeredDiscount => ({
  id: "disc-1",
  code: "SUMMER10",
  title: "Summer",
  status: "DRAFT",
  applicationMethod: "CODE",
  triggerMinCents: 0,
  rewardType: "PERCENTAGE",
  rewardValue: 10,
  ...patch,
});

let shopId: string;
let shopDomain: string;
let scope: ReturnType<typeof shopScope>;

beforeEach(async () => {
  await resetDatabase();
  const shop = await createShop("discount-sync");
  shopId = shop.id;
  shopDomain = shop.domain;
  scope = shopScope(db, shop.id);
});

afterAll(() => db.$disconnect());

async function liveCart() {
  const template = await scope.cartTemplates.create({ name: "Live", cartMode: "SLIDE_DRAWER", status: "ACTIVE" });
  return (await scope.cartTemplates.find(template.id))!;
}

describe("triggered discount sync", () => {
  it("leaves a merchant's own code alone for a draft rule that was never synced", async () => {
    await scope.icartMeta.update({ triggeredDiscounts: [rule()] });
    const admin = fakeAdmin();

    await syncICartToStorefront(admin, scope);
    await deleteTriggeredDiscountRule(admin, scope, null, "disc-1");

    expect(admin.calls.map((c) => c.op).filter((op) => /CodeDiscount$/.test(op))).toEqual([]);
  });

  it("activates a discount even when the add-on product only warns", async () => {
    const template = await liveCart();
    const addons = template.widgets.find((w) => w.widgetType === "CHECKOUT_ADDONS")!;
    await scope.cartWidgets.update(addons.id, { enabled: true, configJson: { enableProductAddon: true } });
    await scope.icartMeta.update({ triggeredDiscounts: [rule()] });

    const result = await toggleTriggeredDiscountRule(fakeAdmin(), scope, null, "disc-1");

    expect(result).toMatchObject({ ok: true, status: "ACTIVE" });
    expect(result.warning).toContain("add-on product");
    expect((await scope.icartMeta.get()).triggeredDiscounts[0].status).toBe("ACTIVE");
  });

  it("sends an automatic offer to checkout even when a progress tier matches it", async () => {
    const template = await liveCart();
    const bar = template.widgets.find((w) => w.widgetType === "PROGRESS_BAR")!;
    await scope.cartWidgets.update(bar.id, {
      configJson: {
        tiers: [{ id: "t1", title: "10%", rewardType: "PERCENTAGE", thresholdType: "SUBTOTAL", thresholdValue: 5000, discountValue: 10 }],
      },
    });
    await scope.icartMeta.update({
      triggeredDiscounts: [rule({ status: "ACTIVE", applicationMethod: "AUTOMATIC", triggerMinCents: 5000 })],
    });
    const admin = fakeAdmin();

    await syncICartToStorefront(admin, scope);

    const set = admin.calls.find((c) => c.op === "ICartSetFunctionConfig")!;
    const config = JSON.parse((set.variables.metafields as Array<{ value: string }>)[0].value);
    expect(config.orderDiscounts.map((d: { id: string }) => d.id)).toEqual(["t1", "triggered-disc-1"]);
  });

  it("notices an unsynced automatic free gift offer", async () => {
    const template = await liveCart();
    const bar = template.widgets.find((w) => w.widgetType === "PROGRESS_BAR")!;
    await scope.cartWidgets.update(bar.id, { configJson: { tiers: [] } });
    await scope.icartMeta.update({
      triggeredDiscounts: [
        rule({ status: "ACTIVE", rewardType: "FREE_GIFT", applicationMethod: "AUTOMATIC", giftProductId: "gid://shopify/Product/1" }),
      ],
    });

    expect((await ensureUnifiedDiscountSynced(fakeAdmin(), scope)).migrated).toBe(true);
  });
});

describe("orders/create analytics", () => {
  const order = (id: number, variant = 5001, extra: Record<string, unknown> = {}) => ({
    admin_graphql_api_id: `gid://shopify/Order/${id}`,
    note_attributes: [{ name: "_cartzen_attributed", value: "true" }],
    line_items: [
      { variant_id: variant, quantity: 1, price: "25.00", properties: [{ name: "_icart_upsell", value: "true" }], ...extra },
    ],
  });

  const deliver = (payload: Record<string, unknown>) =>
    ordersCreate({
      request: webhookRequest({ topic: "orders/create", shop: shopDomain, payload }),
      params: {},
      context: {},
    } as never);

  it("replaces the add-to-cart revenue with the ordered revenue instead of adding it twice", async () => {
    // What the storefront sends through the app proxy.
    await scope.cartAnalytics.recordEvent({ eventType: "UPSELL_ADD", upsellProductId: "5001", revenueCents: 2500 });
    await scope.cartAnalytics.recordEvent({ eventType: "UPSELL_ADD", upsellProductId: "addon:5002", revenueCents: 499 });
    const payload = order(10);
    payload.line_items.push({ variant_id: 5002, quantity: 1, price: "4.99", properties: [{ name: "_icart_addon", value: "true" }] });

    await deliver(payload);
    await deliver(payload);

    const summary = await scope.cartAnalytics.summary({ days: 7 });
    expect(summary.upsellAdds).toBe(2);
    expect(summary.upsellRevenueCents).toBe(2500);
    expect(summary.addonsRevenueCents).toBe(499);
  });

  it("does not treat order 12 as already seen because order 123 was", async () => {
    await deliver(order(123));
    await deliver(order(12));

    expect((await db.cartAnalyticsEvent.count({ where: { shopId, eventType: "UPSELL_ADD" } }))).toBe(2);
  });

  it("subtracts checkout discounts from upsell revenue", () => {
    const payload = order(1, 5001, { total_discount: "0.00", discount_allocations: [{ amount: "2.50" }] });
    expect(extractWebhookOrderAttribution(payload).upsellItems[0].revenueCents).toBe(2250);
  });
});
