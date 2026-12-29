import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireShop } = vi.hoisted(() => ({
  mockRequireShop: vi.fn(),
}));

vi.mock("../../app/modules/shops/require-shop.server", () => ({
  requireShop: mockRequireShop,
}));

import { fetchStoreProductsDetailed } from "../../app/modules/products/shopify-products.server";
import { shopScope } from "../../app/modules/tenancy/shop-scope.server";
import { action as cartEditorAction } from "../../app/routes/app.carts.$id";
import { createShop, resetDatabase } from "../helpers/fixtures";

afterEach(() => {
  vi.clearAllMocks();
});

beforeEach(async () => {
  await resetDatabase();
});

describe("Sold-out Free Gift Prevention", () => {
  it("marks tracked zero-inventory DENY variants and DRAFT products as sold out even if raw availableForSale is true", async () => {
    const admin = {
      graphql: vi.fn(async () => ({
        json: async () => ({
          data: {
            products: {
              nodes: [
                {
                  id: "gid://shopify/Product/mules",
                  title: "Mules SEASALT",
                  handle: "mules-seasalt",
                  status: "ACTIVE",
                  tracksInventory: true,
                  totalInventory: 0,
                  featuredMedia: null,
                  variants: {
                    nodes: [
                      {
                        id: "gid://shopify/ProductVariant/mules-6",
                        title: "Mules Multi Blue / 6",
                        price: "4299.00",
                        compareAtPrice: null,
                        availableForSale: true,
                        inventoryQuantity: 0,
                        inventoryPolicy: "DENY",
                        inventoryItem: { tracked: true },
                      },
                    ],
                  },
                },
                {
                  id: "gid://shopify/Product/untracked",
                  title: "The Inventory Not Tracked Snowboard",
                  handle: "untracked-snowboard",
                  status: "ACTIVE",
                  tracksInventory: false,
                  totalInventory: 0,
                  featuredMedia: null,
                  variants: {
                    nodes: [
                      {
                        id: "gid://shopify/ProductVariant/untracked-1",
                        title: "Default Title",
                        price: "949.95",
                        compareAtPrice: null,
                        availableForSale: true,
                        inventoryQuantity: 0,
                        inventoryPolicy: "DENY",
                        inventoryItem: { tracked: false },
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

    const res = await fetchStoreProductsDetailed(admin as never);
    expect(res.error).toBeNull();
    expect(res.products).toHaveLength(2);
    expect(res.products[0].variants[0].availableForSale).toBe(false);
    expect(res.products[1].variants[0].availableForSale).toBe(true);
  });

  it("blocks saving a sold-out product/variant as a FREE_GIFT tier in Cart Editor", async () => {
    const shop = await createShop("gift-guard");
    const scope = shopScope(
      (await import("../../app/db.server")).default,
      shop.id,
    );
    const created = await scope.cartTemplates.create({
      name: "New Testing Cart",
      cartMode: "SLIDE_DRAWER",
      status: "DRAFT",
    });

    const admin = {
      graphql: vi.fn(async () => ({
        json: async () => ({
          data: {
            nodes: [
              {
                id: "gid://shopify/Product/mules",
                title: "Mules SEASALT",
                handle: "mules-seasalt",
                status: "ACTIVE",
                tracksInventory: true,
                totalInventory: 0,
                featuredMedia: null,
                variants: {
                  nodes: [
                    {
                      id: "gid://shopify/ProductVariant/mules-6",
                      title: "Mules Multi Blue / 6",
                      price: "4299.00",
                      compareAtPrice: null,
                      availableForSale: true,
                      inventoryQuantity: 0,
                      inventoryPolicy: "DENY",
                      inventoryItem: { tracked: true },
                    },
                  ],
                },
              },
            ],
          },
        }),
      })),
    };

    mockRequireShop.mockResolvedValue({ admin, shop, scope });

    const payload = {
      forms: [
        {
          section: "tiered_rewards",
          entries: [
            ["rewardMode", "cart_value"],
            [
              "tiersJson",
              JSON.stringify([
                {
                  id: "tier-gift",
                  title: "Free Gift Product",
                  thresholdType: "SUBTOTAL",
                  thresholdValue: 20000,
                  rewardType: "FREE_GIFT",
                  discountValue: 0,
                  giftProductId: "gid://shopify/Product/mules",
                  giftVariantId: "gid://shopify/ProductVariant/mules-6",
                  giftTitle: "Mules SEASALT (Mules Multi Blue / 6)",
                  giftImageUrl: null,
                },
              ]),
            ],
          ],
        },
      ],
      toggles: [{ type: "PROGRESS_BAR", enabled: true }],
      resetDesign: false,
      added: [],
    };

    const res = (await cartEditorAction({
      request: new Request(`https://cartzen.test/app/carts/${created.id}`, {
        method: "POST",
        body: new URLSearchParams({
          intent: "save-editor",
          draft: JSON.stringify(payload),
        }),
      }),
      params: { id: created.id },
      context: {},
    } as unknown as Parameters<typeof cartEditorAction>[0])) as { error?: string };

    expect(res.error).toContain("Sold out product");
    expect(res.error).toContain("Mules SEASALT");
  });
});
