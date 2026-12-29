import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

import {
  extractWebhookOrderAttribution,
  fetchShopifyOrderAnalytics,
} from "../../app/modules/analytics/orders.server";
import { resetDatabase, webhookRequest } from "../helpers/fixtures";

const db = new PrismaClient();

const { mockRequireShop } = vi.hoisted(() => ({
  mockRequireShop: vi.fn(),
}));

vi.mock("../../app/modules/shops/require-shop.server", () => ({
  requireShop: mockRequireShop,
}));

import { loader as analyticsLoader, action as analyticsAction } from "../../app/routes/app.analytics";
import { action as ordersCreateWebhookAction } from "../../app/routes/webhooks.orders.create";
import { shopScope } from "../../app/modules/tenancy/shop-scope.server";

describe("Shopify Order Analytics & Webhook Attribution QA", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("parses Store Orders (#1001, #1002), handles missing read_orders scope, and tracks Cartzen attribution", async () => {
    const mockAdminOk = {
      graphql: vi.fn(async () => ({
        json: async () => ({
          data: {
            orders: {
              nodes: [
                {
                  id: "gid://shopify/Order/1002",
                  name: "#1002",
                  createdAt: new Date().toISOString(),
                  test: true,
                  displayFinancialStatus: "PAID",
                  cancelledAt: null,
                  discountCodes: [],
                  totalPriceSet: { shopMoney: { amount: "225.00", currencyCode: "USD" } },
                  customAttributes: [
                    { key: "_cartzen_attributed", value: "true" },
                    { key: "_cartzen_template", value: "tmpl-1" },
                  ],
                  lineItems: {
                    nodes: [
                      {
                        title: "Main Product",
                        quantity: 3,
                        discountedTotalSet: { shopMoney: { amount: "200.00", currencyCode: "USD" } },
                        customAttributes: [],
                      },
                      {
                        title: "Cartzen Upsell Item",
                        quantity: 1,
                        discountedTotalSet: { shopMoney: { amount: "25.00", currencyCode: "USD" } },
                        customAttributes: [{ key: "_icart_upsell", value: "true" }],
                      },
                    ],
                  },
                },
                {
                  id: "gid://shopify/Order/1001",
                  name: "#1001",
                  createdAt: new Date().toISOString(),
                  test: true,
                  displayFinancialStatus: "PAID",
                  cancelledAt: null,
                  discountCodes: [],
                  totalPriceSet: { shopMoney: { amount: "634.99", currencyCode: "USD" } },
                  customAttributes: [],
                  lineItems: {
                    nodes: [
                      {
                        title: "Regular Item",
                        quantity: 4,
                        discountedTotalSet: { shopMoney: { amount: "634.99", currencyCode: "USD" } },
                        customAttributes: [],
                      },
                    ],
                  },
                },
              ],
            },
          },
        }),
      })),
    };

    const summary = await fetchShopifyOrderAnalytics(mockAdminOk as never, 30);
    expect(summary.status).toBe("ok");
    expect(summary.totalOrders).toBe(2);
    expect(summary.paidOrders).toBe(2);
    expect(summary.testOrders).toBe(2);
    expect(summary.storeRevenueCents).toBe(85999);
    expect(summary.attributedOrders).toBe(1);
    expect(summary.attributedRevenueCents).toBe(22500);
    expect(summary.cartzenUpsellRevenueCents).toBe(2500);
    expect(summary.orders[0]?.name).toBe("#1002");

    const mockAdminDenied = {
      graphql: vi.fn(async () => ({
        json: async () => ({
          errors: [
            {
              message: "Access denied for orders field. Required access: `read_orders` access scope.",
              extensions: { code: "ACCESS_DENIED" },
            },
          ],
        }),
      })),
    };
    const denied = await fetchShopifyOrderAnalytics(mockAdminDenied as never, 30);
    expect(denied.status).toBe("missing_scope");
    expect(denied.totalOrders).toBe(0);
  });

  it("extracts webhook attribution cleanly and deduplicates repeated orders/create deliveries", async () => {
    const shop = await db.shop.create({
      data: {
        domain: "orders-qa.myshopify.com",
        shopifyGid: "gid://shopify/Shop/999",
      },
    });
    const scope = shopScope(db, shop.id);
    const tmpl = await scope.cartTemplates.create({
      name: "Live Cart",
      cartMode: "SLIDE_DRAWER",
      status: "ACTIVE",
    });

    const webhookPayload = {
      id: 777002,
      admin_graphql_api_id: "gid://shopify/Order/777002",
      name: "#1002",
      note_attributes: [
        { name: "_cartzen_attributed", value: "true" },
        { name: "_cartzen_template", value: tmpl.id },
      ],
      discount_codes: [],
      line_items: [
        {
          variant_id: 5001,
          quantity: 1,
          price: "25.00",
          total_discount: "0.00",
          properties: [{ name: "_icart_upsell", value: "true" }],
        },
        {
          variant_id: 5002,
          quantity: 1,
          price: "5.00",
          total_discount: "0.00",
          properties: [{ name: "_icart_addon", value: "true" }],
        },
      ],
    };

    const parsed = extractWebhookOrderAttribution(webhookPayload);
    expect(parsed.attributedToCartzen).toBe(true);
    expect(parsed.upsellItems[0]?.revenueCents).toBe(2500);
    expect(parsed.addonItems[0]?.revenueCents).toBe(500);

    const prevSecret = process.env.SHOPIFY_API_SECRET;
    const prevUrl = process.env.SHOPIFY_APP_URL;
    process.env.SHOPIFY_API_SECRET = process.env.SHOPIFY_API_SECRET || "test-secret";
    process.env.SHOPIFY_APP_URL = process.env.SHOPIFY_APP_URL || "https://cartzen.test";

    try {
      const req1 = webhookRequest({
        topic: "orders/create",
        shop: shop.domain,
        payload: webhookPayload,
        secret: process.env.SHOPIFY_API_SECRET,
      });

      const res1 = await ordersCreateWebhookAction({
        request: req1,
        params: {},
        context: {},
      } as unknown as Parameters<typeof ordersCreateWebhookAction>[0]);
      expect(res1.status).toBe(200);

      // Duplicate delivery must not double count events
      const req2 = webhookRequest({
        topic: "orders/create",
        shop: shop.domain,
        payload: webhookPayload,
        secret: process.env.SHOPIFY_API_SECRET,
      });
      const res2 = await ordersCreateWebhookAction({
        request: req2,
        params: {},
        context: {},
      } as unknown as Parameters<typeof ordersCreateWebhookAction>[0]);
      expect(res2.status).toBe(200);

      const analytics = await scope.cartAnalytics.summary({ days: 7 });
      expect(analytics.upsellAdds).toBe(2);
      expect(analytics.upsellRevenueCents).toBe(2500);
      expect(analytics.addonsRevenueCents).toBe(500);
      expect(analytics.checkoutClicks).toBe(1);
    } finally {
      process.env.SHOPIFY_API_SECRET = prevSecret;
      process.env.SHOPIFY_APP_URL = prevUrl;
    }
  });

  it("loads Shopify Store Orders inside /app/analytics loader and sync-orders action", async () => {
    const shop = await db.shop.create({
      data: {
        domain: "analytics-loader.myshopify.com",
        shopifyGid: "gid://shopify/Shop/1001",
      },
    });
    const scope = shopScope(db, shop.id);
    const admin = {
      graphql: vi.fn(async (query: string) => {
        if (query.includes("shop { currencyCode }")) {
          return { json: async () => ({ data: { shop: { currencyCode: "USD" } } }) };
        }
        return {
          json: async () => ({
            data: {
              orders: {
                nodes: [
                  {
                    id: "gid://shopify/Order/1002",
                    name: "#1002",
                    createdAt: new Date().toISOString(),
                    test: true,
                    displayFinancialStatus: "PAID",
                    cancelledAt: null,
                    discountCodes: [],
                    totalPriceSet: { shopMoney: { amount: "225.00", currencyCode: "USD" } },
                    customAttributes: [],
                    lineItems: { nodes: [] },
                  },
                ],
              },
            },
          }),
        };
      }),
    };

    mockRequireShop.mockResolvedValue({ admin, shop, scope });

    const loaderData = await analyticsLoader({
      request: new Request("https://cartzen.test/app/analytics?days=30"),
      params: {},
      context: {},
    } as unknown as Parameters<typeof analyticsLoader>[0]);

    expect(loaderData.orderAnalytics.totalOrders).toBe(1);
    expect(loaderData.orderAnalytics.storeRevenueCents).toBe(22500);

    const form = new FormData();
    form.set("intent", "sync-orders");
    form.set("days", "30");
    const syncRes = (await analyticsAction({
      request: new Request("https://cartzen.test/app/analytics", {
        method: "POST",
        body: form,
      }),
      params: {},
      context: {},
    } as unknown as Parameters<typeof analyticsAction>[0])) as { ok?: boolean; message?: string };

    expect(syncRes.ok).toBe(true);
    expect(syncRes.message).toContain("Synced 1 Shopify store order(s)");
  });
});
