import { describe, expect, it } from "vitest";

import { evaluateProgressBar, filterEligibleUpsells, type SimCartLine } from "../../app/modules/icart/engine";
import type { ProductUpsellWidgetConfig, ProgressBarWidgetConfig } from "../../app/modules/icart/shared";

describe("iCart engine — evaluateProgressBar & filterEligibleUpsells", () => {
  const pbConfig: ProgressBarWidgetConfig = {
    barColor: "#008060",
    trackColor: "#e5e7eb",
    autoAddFreeGift: true,
    tiers: [
      {
        id: "t-shipping",
        title: "Free Shipping",
        rewardType: "FREE_SHIPPING",
        thresholdType: "SUBTOTAL",
        thresholdValue: 5000,
        discountValue: 0,
      },
      {
        id: "t-discount",
        title: "15% Off",
        rewardType: "PERCENTAGE",
        thresholdType: "SUBTOTAL",
        thresholdValue: 10000,
        discountValue: 15,
      },
      {
        id: "t-gift",
        title: "Free Tote Bag",
        rewardType: "FREE_GIFT",
        thresholdType: "SUBTOTAL",
        thresholdValue: 15000,
        discountValue: 0,
        giftProductId: "gid://shopify/Product/999",
        giftVariantId: "gid://shopify/ProductVariant/888",
        giftTitle: "Canvas Tote",
      },
    ],
  };

  it("reports progress before first tier and removes locked free gifts", () => {
    const res = evaluateProgressBar(2500, 1, pbConfig);
    expect(res.unlockedTiers).toHaveLength(0);
    expect(res.nextTier?.id).toBe("t-shipping");
    expect(res.discountCents).toBe(0);
    expect(res.freeGiftVariantIdsToEnsure).toEqual([]);
    expect(res.freeGiftVariantIdsToRemove).toEqual([
      "gid://shopify/ProductVariant/888",
    ]);
    expect(res.progressPercent).toBe(17);
  });

  it("unlocks percentage tier and auto-adds free gift once highest tier is crossed", () => {
    const res = evaluateProgressBar(16000, 3, pbConfig);
    expect(res.unlockedTiers.map((t) => t.id)).toEqual([
      "t-shipping",
      "t-discount",
      "t-gift",
    ]);
    expect(res.nextTier).toBeNull();
    expect(res.discountCents).toBe(2400);
    expect(res.freeGiftVariantIdsToEnsure).toEqual([
      "gid://shopify/ProductVariant/888",
    ]);
    expect(res.freeGiftVariantIdsToRemove).toEqual([]);
    expect(res.progressPercent).toBe(100);
  });

  it("supports quantity-based progress milestones", () => {
    const qtyConfig: ProgressBarWidgetConfig = {
      barColor: "#008060",
      trackColor: "#e5e7eb",
      autoAddFreeGift: false,
      tiers: [
        {
          id: "t-qty",
          title: "$10 Off 3+ Items",
          rewardType: "FIXED_AMOUNT",
          thresholdType: "QUANTITY",
          thresholdValue: 3,
          discountValue: 1000,
        },
      ],
    };

    const twoItems = evaluateProgressBar(5000, 2, qtyConfig);
    expect(twoItems.unlockedTiers).toHaveLength(0);
    expect(twoItems.discountCents).toBe(0);

    const threeItems = evaluateProgressBar(7500, 3, qtyConfig);
    expect(threeItems.unlockedTiers).toHaveLength(1);
    expect(threeItems.discountCents).toBe(1000);
  });

  it("filters eligible upsells by minCartCents and hideIfInCart", () => {
    const cartLines: SimCartLine[] = [
      {
        productId: "gid://shopify/Product/1",
        variantId: "gid://shopify/ProductVariant/11",
        title: "Sneakers",
        priceCents: 9000,
        quantity: 1,
      },
    ];
    const upsellCfg: ProductUpsellWidgetConfig = {
      heading: "Add-ons",
      layout: "list",
      ctaLabel: "+ Add",
      hideIfInCart: true,
      minCartCents: 5000,
      maxItemsToShow: 2,
      products: [
        {
          shopifyProductId: "gid://shopify/Product/1",
          title: "Sneakers",
          handle: "sneakers",
          imageUrl: null,
          priceCents: 9000,
          compareAtPriceCents: null,
          variants: [],
        },
        {
          shopifyProductId: "gid://shopify/Product/2",
          title: "Socks",
          handle: "socks",
          imageUrl: null,
          priceCents: 1200,
          compareAtPriceCents: null,
          variants: [
            {
              id: "gid://shopify/ProductVariant/22",
              title: "One Size",
              priceCents: 1200,
              compareAtPriceCents: null,
              availableForSale: true,
              inventoryQuantity: 10,
              imageUrl: null,
            },
          ],
        },
        {
          shopifyProductId: "gid://shopify/Product/3",
          title: "Sold Out",
          handle: "sold-out",
          imageUrl: null,
          priceCents: 1500,
          compareAtPriceCents: null,
          variants: [
            {
              id: "gid://shopify/ProductVariant/33",
              title: "Default",
              priceCents: 1500,
              compareAtPriceCents: null,
              availableForSale: false,
              inventoryQuantity: 0,
              imageUrl: null,
            },
          ],
        },
      ],
    };

    expect(filterEligibleUpsells(cartLines, 2000, upsellCfg)).toEqual([]);
    const eligible = filterEligibleUpsells(cartLines, 9000, upsellCfg);
    expect(eligible.map((p) => p.title)).toEqual(["Socks"]);
  });

  it("converts $100 USD free shipping threshold into INR so Rs 4,000 cart does not unlock prematurely", () => {
    const shippingOnly: ProgressBarWidgetConfig = {
      barColor: "#008060",
      trackColor: "#e5e7eb",
      autoAddFreeGift: false,
      tiers: [
        {
          id: "t-ship-100",
          title: "Free Shipping",
          rewardType: "FREE_SHIPPING",
          thresholdType: "SUBTOTAL",
          thresholdValue: 10000, // $100.00 USD in base shop currency
          discountValue: 0,
        },
      ],
    };

    // 4,000 INR = 400,000 paise; USD->INR rate = 85.0 => $100 USD = 850,000 paise (Rs 8,500)
    const inr4000 = evaluateProgressBar(400000, 1, shippingOnly, 85, "INR");
    expect(inr4000.unlockedTiers).toHaveLength(0);
    expect(inr4000.nextTier?.id).toBe("t-ship-100");
    expect(inr4000.progressPercent).toBe(47);
    expect(inr4000.statusMessage).toContain("4,500.00");

    // 9,000 INR = 900,000 paise >= 850,000 paise -> unlocked!
    const inr9000 = evaluateProgressBar(900000, 1, shippingOnly, 85, "INR");
    expect(inr9000.unlockedTiers).toHaveLength(1);
    expect(inr9000.progressPercent).toBe(100);
  });
});
