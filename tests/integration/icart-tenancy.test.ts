import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import db from "../../app/db.server";
import { syncICartToStorefront } from "../../app/modules/icart/sync-icart.server";
import { shopScope } from "../../app/modules/tenancy/shop-scope.server";
import { createShop, resetDatabase } from "../helpers/fixtures";

describe("iCart multi-tenant CRUD, Pro CSS gate & Shopify sync", () => {
  let shopAId: string;
  let shopBId: string;
  let scopeA: ReturnType<typeof shopScope>;
  let scopeB: ReturnType<typeof shopScope>;

  beforeEach(async () => {
    await resetDatabase();
    const [a, b] = await Promise.all([createShop("icart-a"), createShop("icart-b")]);
    shopAId = a.id;
    shopBId = b.id;
    scopeA = shopScope(db, shopAId);
    scopeB = shopScope(db, shopBId);
  });

  afterAll(() => db.$disconnect());

  it("creates starter widget stack, duplicates cleanly, and blocks cross-shop access", async () => {
    const created = await scopeA.cartTemplates.create({
      name: "Holiday Drawer",
      cartMode: "SLIDE_DRAWER",
      status: "ACTIVE",
      isDefault: true,
    });

    const foundA = await scopeA.cartTemplates.find(created.id);
    expect(foundA?.widgets).toHaveLength(9);
    expect(await scopeB.cartTemplates.find(created.id)).toBeNull();
    expect(await scopeB.cartTemplates.remove(created.id)).toBe(false);

    const copy = await scopeA.cartTemplates.duplicate(created.id);
    expect(copy?.name).toBe("Holiday Drawer (Copy)");
    expect(copy?.status).toBe("DRAFT");
  });

  it("reorders widgets deterministically up/down and respects shop tenancy", async () => {
    const created = await scopeA.cartTemplates.create({
      name: "Order Test",
      cartMode: "POPUP_CART",
    });
    const loaded = await scopeA.cartTemplates.find(created.id);
    const secondWidget = loaded!.widgets[1];
    expect(secondWidget.position).toBe(1);

    await scopeA.cartWidgets.move(secondWidget.id, "UP");
    const updated = await scopeA.cartTemplates.find(created.id);
    expect(updated!.widgets[0].id).toBe(secondWidget.id);

    // Other shop cannot move or remove shop A widgets
    expect(await scopeB.cartWidgets.move(secondWidget.id, "DOWN")).toBe(false);
    expect(await scopeB.cartWidgets.remove(secondWidget.id)).toBe(false);
  });

  it("enforces Pro plan gating on custom CSS persistence", async () => {
    const created = await scopeA.cartTemplates.create({
      name: "CSS Gate Cart",
      cartMode: "SLIDE_DRAWER",
    });

    const freeAttempt = await scopeA.cartTemplates.saveCustomCss(
      created.id,
      ".icart-drawer { background: red; }",
    );
    expect(freeAttempt).toEqual({ ok: false, reason: "PRO_REQUIRED" });

    const freeGlobal = await scopeA.customCss.save(".icart-drawer {}");
    expect(freeGlobal).toEqual({ ok: false, reason: "PRO_REQUIRED" });

    await scopeA.subscription.setPlan("PRO");
    const proAttempt = await scopeA.cartTemplates.saveCustomCss(
      created.id,
      ".icart-drawer { border-radius: 16px; }",
    );
    expect(proAttempt).toEqual({ ok: true });
  });

  it("syncs active cart payload & automatic discounts to mocked Shopify GraphQL", async () => {
    const created = await scopeA.cartTemplates.create({
      name: "Active Slide Cart",
      cartMode: "SLIDE_DRAWER",
      status: "ACTIVE",
      isDefault: true,
    });
    const full = await scopeA.cartTemplates.find(created.id);
    const pb = full!.widgets.find((w) => w.widgetType === "PROGRESS_BAR")!;
    await scopeA.cartWidgets.update(pb.id, {
      configJson: {
        barColor: "#008060",
        trackColor: "#e5e7eb",
        autoAddFreeGift: true,
        tiers: [
          {
            id: "tier-shipping",
            title: "Free Shipping",
            rewardType: "FREE_SHIPPING",
            thresholdType: "SUBTOTAL",
            thresholdValue: 10000,
            discountValue: 0,
          },
          {
            id: "tier-discount",
            title: "10% Off",
            rewardType: "PERCENTAGE",
            thresholdType: "SUBTOTAL",
            thresholdValue: 15000,
            discountValue: 10,
          },
        ],
      },
    });

    const graphqlCalls: string[] = [];
    const mockAdmin = {
      graphql: vi.fn(async (query: string) => {
        graphqlCalls.push(query);
        if (query.includes("discountAutomaticAppCreate")) {
          return new Response(
            JSON.stringify({
              data: {
                discountAutomaticAppCreate: {
                  automaticAppDiscount: {
                    discountId: "gid://shopify/DiscountAutomaticNode/501",
                  },
                  userErrors: [],
                },
              },
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              metafieldsSet: {
                metafields: [{ id: "gid://shopify/Metafield/1", namespace: "configura", key: "icart_config" }],
                userErrors: [],
              },
            },
          }),
          { status: 200 },
        );
      }),
    };

    const result = await syncICartToStorefront(
      mockAdmin,
      scopeA,
      "gid://shopify/Shop/icart-a",
    );
    expect(result.ok).toBe(true);
    expect(result.syncedDiscounts).toBe(1); // unified app discount covers PERCENTAGE + FREE_SHIPPING tiers
    expect(graphqlCalls.some((q) => q.includes("discountAutomaticAppCreate"))).toBe(
      true,
    );
    expect(graphqlCalls.some((q) => q.includes("metafieldsSet"))).toBe(true);
  });
});
