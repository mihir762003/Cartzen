import { describe, expect, it } from "vitest";

import { evaluateProgressBar, filterEligibleUpsells, type SimCartLine } from "../../app/modules/icart/engine";
import {
  DEFAULT_CART_FONT_FAMILY,
  GOOGLE_FONT_OPTIONS,
  evaluateTriggeredDiscounts,
  parseCartDesign,
  resolveTriggeredDiscountMethod,
  type ProductUpsellWidgetConfig,
  type ProgressBarWidgetConfig,
  type StoreTriggeredDiscount,
} from "../../app/modules/icart/shared";
import { buildFunctionConfigFromTiers } from "../../app/modules/icart/sync-icart.server";
import { parseCartDesignInput, parseWidgetUpdateInput } from "../../app/modules/icart/validation.server";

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
    expect(res.progressPercent).toBeCloseTo(8.33, 2);
  });

  it("aligns bar width with multi-milestone node centers without overshooting incomplete tiers", () => {
    // 3 tiers ($50, $100, $150) sit at 16.67%, 50%, 83.33%
    expect(evaluateProgressBar(4500, 1, pbConfig).progressPercent).toBeLessThan(16.67);
    expect(evaluateProgressBar(5000, 1, pbConfig).progressPercent).toBeCloseTo(16.67, 2);
    expect(evaluateProgressBar(7500, 1, pbConfig).progressPercent).toBeCloseTo(33.33, 2);
    expect(evaluateProgressBar(9500, 2, pbConfig).progressPercent).toBeLessThan(50);
    expect(evaluateProgressBar(10000, 2, pbConfig).progressPercent).toBeCloseTo(50, 2);
    expect(evaluateProgressBar(12500, 2, pbConfig).progressPercent).toBeCloseTo(66.67, 2);
    expect(evaluateProgressBar(14500, 2, pbConfig).progressPercent).toBeLessThan(83.33);
    expect(evaluateProgressBar(15000, 3, pbConfig).progressPercent).toBe(100);

    // Uneven thresholds ($50, $400, $500) must also never overshoot tier 3 (83.33%) at $450
    const unevenCfg: ProgressBarWidgetConfig = {
      ...pbConfig,
      tiers: [
        { ...pbConfig.tiers[0], thresholdValue: 5000 },
        { ...pbConfig.tiers[1], thresholdValue: 40000 },
        { ...pbConfig.tiers[2], thresholdValue: 50000 },
      ],
    };
    const at450 = evaluateProgressBar(45000, 3, unevenCfg);
    expect(at450.unlockedTiers).toHaveLength(2);
    expect(at450.progressPercent).toBeCloseTo(66.67, 2);
    expect(at450.progressPercent).toBeLessThan(83.33);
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
    expect(inr4000.progressPercent).toBeCloseTo(23.53, 2);
    expect(inr4000.statusMessage).toContain("4,500.00");

    // 9,000 INR = 900,000 paise >= 850,000 paise -> unlocked!
    const inr9000 = evaluateProgressBar(900000, 1, shippingOnly, 85, "INR");
    expect(inr9000.unlockedTiers).toHaveLength(1);
    expect(inr9000.progressPercent).toBe(100);
  });

  it("formats active store currencies natively without converting thresholds when shop and cart currency match", () => {
    const freeShipConfig: ProgressBarWidgetConfig = {
      barColor: "#008060",
      trackColor: "#e5e7eb",
      autoAddFreeGift: false,
      completionText: "You unlocked Free Shipping!",
      tiers: [
        {
          id: "t-ship",
          title: "Free Shipping",
          rewardType: "FREE_SHIPPING",
          thresholdType: "SUBTOTAL",
          thresholdValue: 10000,
          discountValue: 0,
          titleBeforeAchieving: "Add {AMOUNT} more to unlock Free Shipping",
        },
      ],
    };

    const gbpBelow = evaluateProgressBar(6000, 1, freeShipConfig, 1, "GBP");
    expect(gbpBelow.unlockedTiers).toHaveLength(0);
    expect(gbpBelow.progressPercent).toBe(30);
    expect(gbpBelow.statusMessage).toContain("£40.00");
    expect(gbpBelow.statusMessage).not.toContain("$");
    expect(gbpBelow.statusMessage).not.toContain("more more");

    const eurReached = evaluateProgressBar(10000, 1, freeShipConfig, 1, "EUR");
    expect(eurReached.unlockedTiers).toHaveLength(1);
    expect(eurReached.progressPercent).toBe(100);
    expect(eurReached.statusMessage).toBe("You unlocked Free Shipping!");

    const inrBelow = evaluateProgressBar(2500, 1, freeShipConfig, 1, "INR");
    expect(inrBelow.statusMessage).toContain("₹75.00");
  });

  it("evaluates storefront progress, EU probe decimals, and market currencies via storefront-shared.js", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");
    const code = fs.readFileSync(
      path.resolve(process.cwd(), "app/modules/icart/storefront-shared.js"),
      "utf8",
    );
    const sandbox: Record<string, unknown> = {
      window: {},
      document: { documentElement: { lang: "en-IN" } },
      navigator: { language: "en-IN" },
      Intl,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(code, sandbox);
    const H = (sandbox.window as Record<string, unknown>).__icartH as {
      fxRate: (b: unknown, c: unknown) => number;
      moneyFmt: (b: unknown, cents: number, c?: unknown) => string;
      evalProgress: (b: unknown, c: unknown, pb: unknown) => {
        pct: number;
        msg: string;
        fx: number;
        unlocked: Array<{ id: string }>;
        addG: string[];
      };
    };

    const pb = {
      completionText: "Free Shipping unlocked!",
      tiers: [
        {
          id: "fs",
          title: "Free Shipping",
          rewardType: "FREE_SHIPPING",
          thresholdType: "SUBTOTAL",
          thresholdValue: 50000,
          discountValue: 0,
          titleBeforeAchieving: "Add {AMOUNT} more to unlock Free Shipping",
        },
      ],
    };

    // Single-currency INR store (no USD fallback, no conversion)
    const inrBoot = { shopCurrency: "INR", cartCurrency: "INR", moneyFormat: "₹{{amount}}", locale: "en-IN" };
    const inrCart = { currency: "INR", total_price: 30000, items: [{ variant_id: 1, final_line_price: 30000, quantity: 1 }] };
    const inrEv = H.evalProgress(inrBoot, inrCart, pb);
    expect(inrEv.fx).toBe(1);
    expect(inrEv.pct).toBe(30);
    expect(inrEv.msg).toBe("Add ₹200.00 more to unlock Free Shipping");

    // Multi-currency EUR store with EU comma-decimal probeConverted ("920,00" for 1000.00 base)
    const eurBoot = { shopCurrency: "USD", cartCurrency: "EUR", probeConverted: "1.000,00", locale: "de-DE" };
    expect(H.fxRate(eurBoot, { currency: "EUR" })).toBe(1);

    const eurConvertedBoot = { shopCurrency: "USD", cartCurrency: "EUR", probeConverted: "920,00", locale: "de-DE" };
    expect(H.fxRate(eurConvertedBoot, { currency: "EUR" })).toBeCloseTo(0.92, 4);

    // Zero-price discounted item does not fall back to original unit price
    const zeroCart = {
      currency: "GBP",
      total_price: 0,
      items: [{ variant_id: 2, price: 60000, final_line_price: 0, quantity: 1 }],
    };
    const gbpBoot = { shopCurrency: "GBP", cartCurrency: "GBP", moneyFormat: "£{{amount}}", locale: "en-GB" };
    const zeroEv = H.evalProgress(gbpBoot, zeroCart, pb);
    expect(zeroEv.pct).toBe(0);
    expect(zeroEv.msg).toBe("Add £500.00 more to unlock Free Shipping");

    // Reaching threshold shows completionText
    const fullEv = H.evalProgress(gbpBoot, { currency: "GBP", total_price: 55000, items: [{ variant_id: 2, final_line_price: 55000, quantity: 1 }] }, pb);
    expect(fullEv.pct).toBe(100);
    expect(fullEv.unlocked).toHaveLength(1);
    expect(fullEv.msg).toBe("Free Shipping unlocked!");

    // Buying the gift variant itself as a paid item still counts toward the threshold and triggers free gift addG
    const giftPb = {
      completionText: "All rewards unlocked!",
      tiers: [
        {
          id: "fs",
          title: "Free Shipping",
          rewardType: "FREE_SHIPPING",
          thresholdType: "SUBTOTAL",
          thresholdValue: 10000,
          discountValue: 0,
        },
        {
          id: "fg",
          title: "Free Gift",
          rewardType: "FREE_GIFT",
          thresholdType: "SUBTOTAL",
          thresholdValue: 20000,
          discountValue: 0,
          giftProductId: "gid://shopify/Product/777",
          giftVariantId: "gid://shopify/ProductVariant/888",
        },
      ],
    };
    const usdBoot = { shopCurrency: "USD", cartCurrency: "USD", moneyFormat: "${{amount}}", locale: "en-US" };
    const paidGiftVariantCart = {
      currency: "USD",
      total_price: 30000,
      items: [{ variant_id: 888, final_line_price: 30000, quantity: 6 }],
    };
    const sameVarEv = H.evalProgress(usdBoot, paidGiftVariantCart, giftPb);
    expect(sameVarEv.pct).toBe(100);
    expect(sameVarEv.unlocked).toHaveLength(2);
    expect(sameVarEv.addG).toEqual(["888"]);
  });

  it("excludes free gifts from 10% discount and totals in storefront-widgets.js", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");
    const sharedCode = fs.readFileSync(
      path.resolve(process.cwd(), "app/modules/icart/storefront-shared.js"),
      "utf8",
    );
    const widgetsCode = fs.readFileSync(
      path.resolve(process.cwd(), "app/modules/icart/storefront-widgets.js"),
      "utf8",
    );
    const sandbox: Record<string, unknown> = {
      window: {},
      document: { documentElement: { lang: "en-IN" } },
      navigator: { language: "en-IN" },
      Intl,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(sharedCode, sandbox);
    vm.runInNewContext(widgetsCode, sandbox);

    const H = (sandbox.window as Record<string, unknown>).__icartH as {
      moneyFmt: (b: unknown, cents: number, c?: unknown) => string;
      evalProgress: (b: unknown, c: unknown, pb: unknown) => unknown;
    };
    const renderHtml = (sandbox.window as Record<string, unknown>).__icartRenderHtml as (
      tmpl: unknown,
      isFull: boolean,
      state: unknown,
    ) => string;

    const boot = { shopCurrency: "INR", cartCurrency: "INR", moneyFormat: "₹{{amount}}", locale: "en-IN" };
    const tmpl = {
      design: { enableSubtotalLine: true },
      widgets: [
        { id: "w-items", widgetType: "CART_ITEMS", enabled: true, position: 1, config: {} },
        { id: "w-checkout", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 2, config: {} },
      ],
    };
    const pb = {
      tiers: [
        { id: "t-10", title: "10% Off Paid Items", rewardType: "PERCENTAGE", thresholdType: "SUBTOTAL", thresholdValue: 100000, discountValue: 10 },
        { id: "t-gift", title: "Free Gift", rewardType: "FREE_GIFT", thresholdType: "SUBTOTAL", thresholdValue: 100000, discountValue: 0, giftVariantId: "gid://shopify/ProductVariant/999" },
      ],
    };

    // Scenario: Product A (₹1,000) + Product B (₹500) + Free Gift (₹300 discounted to ₹0) + 10% Off Paid Items (-₹150)
    const cart = {
      currency: "INR",
      original_total_price: 180000,
      total_price: 135000,
      total_discount: 45000,
      cart_level_discount_applications: [{ title: "Cartzen Rewards & Free Gift" }],
      items: [
        { key: "k1", variant_id: 101, product_title: "Product A", price: 100000, original_line_price: 100000, final_line_price: 100000, quantity: 1 },
        { key: "k2", variant_id: 102, product_title: "Product B", price: 50000, original_line_price: 50000, final_line_price: 50000, quantity: 1 },
        {
          key: "k3",
          variant_id: 999,
          product_title: "Free Gift Product",
          price: 30000,
          original_line_price: 30000,
          final_line_price: 0,
          quantity: 1,
          properties: { _icart_gift: "true" },
          line_level_discount_allocations: [{ discount_application: { title: "Cartzen Rewards & Free Gift" } }],
        },
      ],
    };

    const html = renderHtml(tmpl, false, {
      cart,
      cartLoading: false,
      pbEv: H.evalProgress(boot, cart, pb),
      code: "",
      terms: false,
      sel: {},
      cmp: {},
      money: (cents: number) => H.moneyFmt(boot, cents, cart),
      timerStr: () => "10:00",
      fx: 1,
      trig: [],
      upIdx: 0,
      upOpen: false,
    });

    expect(html).toContain("-₹150.00");
    expect(html).not.toContain("-₹450.00");
    expect(html).toContain("₹1,500.00");
    expect(html).toContain("₹1,350.00");
    expect(html).not.toContain("₹1,800.00");
    expect(html).toContain("Free");

    // Scenario with only FREE_GIFT (no order discount): no Discount row should be shown in footer
    const giftOnlyCart = {
      currency: "INR",
      original_total_price: 180000,
      total_price: 150000,
      total_discount: 30000,
      cart_level_discount_applications: [],
      items: cart.items,
    };
    const giftOnlyHtml = renderHtml(tmpl, false, {
      cart: giftOnlyCart,
      cartLoading: false,
      pbEv: H.evalProgress(boot, giftOnlyCart, { tiers: [pb.tiers[1]] }),
      code: "",
      terms: false,
      sel: {},
      cmp: {},
      money: (cents: number) => H.moneyFmt(boot, cents, giftOnlyCart),
      timerStr: () => "10:00",
      fx: 1,
      trig: [],
      upIdx: 0,
      upOpen: false,
    });
    expect(giftOnlyHtml).not.toContain("ic-savtxt");
    expect(giftOnlyHtml).toContain("₹1,500.00");
  });

  it("builds Cartzen unified function config and discount classes from tiers", () => {
    const built = buildFunctionConfigFromTiers(pbConfig.tiers);
    expect(built.discountClasses).toEqual(["PRODUCT", "ORDER", "SHIPPING"]);
    expect(built.config.gifts).toHaveLength(1);
    expect(built.config.gifts[0]?.giftVariantId).toBe("gid://shopify/ProductVariant/888");
    expect(built.config.orderDiscounts).toHaveLength(1);
    expect(built.config.orderDiscounts[0]?.value).toBe(15);
    expect(built.config.freeShippings).toHaveLength(1);
  });

  it("persists cart drawer across reloads, navigation, early guard, and enable/disable toggles", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");
    const guardCode = fs.readFileSync(
      path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-guard.js"),
      "utf8",
    );
    expect(Buffer.byteLength(guardCode, "utf8")).toBeLessThan(10000);
    const sharedCode = fs.readFileSync(
      path.resolve(process.cwd(), "app/modules/icart/storefront-shared.js"),
      "utf8",
    );
    const widgetsCode = fs.readFileSync(
      path.resolve(process.cwd(), "app/modules/icart/storefront-widgets.js"),
      "utf8",
    );
    const coreCode = fs.readFileSync(
      path.resolve(process.cwd(), "app/modules/icart/storefront-core.js"),
      "utf8",
    );

    const makeClassList = () => {
      const set = new Set<string>();
      return {
        add: (c: string) => set.add(c),
        remove: (...cs: string[]) => cs.forEach((c) => set.delete(c)),
        toggle: (c: string, force?: boolean) => {
          if (force === undefined) {
            if (set.has(c)) { set.delete(c); return false; }
            set.add(c); return true;
          }
          if (force) set.add(c); else set.delete(c);
          return force;
        },
        contains: (c: string) => set.has(c),
      };
    };

    let themeDrawerOpenCount = 0;
    let bootJson = JSON.stringify({
      shopCurrency: "USD",
      cartCurrency: "USD",
      interceptCartIcon: true,
      config: { slideDrawer: { id: "s1", cartMode: "SLIDE_DRAWER", design: {}, widgets: [] } },
    });

    const elements = new Map<string, Record<string, unknown>>();
    const makeEl = (tag: string) => ({
      tagName: tag.toUpperCase(),
      id: "",
      className: "",
      classList: makeClassList(),
      style: {} as Record<string, string>,
      attributes: new Map<string, string>(),
      children: [] as unknown[],
      textContent: "",
      innerHTML: "",
      hidden: false,
      setAttribute(k: string, v: string) { this.attributes.set(k, v); if (k === "id") { this.id = v; elements.set(v, this); } },
      getAttribute(k: string) { return this.attributes.get(k) ?? null; },
      hasAttribute(k: string) { return this.attributes.has(k); },
      removeAttribute(k: string) { this.attributes.delete(k); },
      appendChild(child: Record<string, unknown>) { this.children.push(child); if (child.id) elements.set(String(child.id), child); return child; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      closest() { return null; },
      matches() { return false; },
    });

    const dataEl = {
      ...makeEl("script"),
      id: "icart-storefront-data",
      get textContent() { return bootJson; },
    };
    elements.set("icart-storefront-data", dataEl);

    const docListeners = new Map<string, Array<(ev?: unknown) => void>>();
    const winListeners = new Map<string, Array<(ev?: unknown) => void>>();
    const docEl = makeEl("html");
    const bodyEl = makeEl("body");

    const customDefs = new Map<string, { prototype: Record<string, unknown> }>();
    const sandbox: Record<string, unknown> = {
      window: {},
      document: {
        readyState: "complete",
        documentElement: docEl,
        body: bodyEl,
        head: makeEl("head"),
        visibilityState: "visible",
        getElementById: (id: string) => elements.get(id) ?? null,
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: (tag: string) => makeEl(tag),
        addEventListener: (ev: string, fn: (e?: unknown) => void) => {
          docListeners.set(ev, [...(docListeners.get(ev) || []), fn]);
        },
        dispatchEvent: () => true,
      },
      navigator: { language: "en-US" },
      Intl,
      Element: class {},
      HTMLFormElement: class {},
      customElements: {
        define(name: string, ctor: { prototype: Record<string, unknown> }) { customDefs.set(name, ctor); },
        get(name: string) { return customDefs.get(name); },
        whenDefined: () => Promise.resolve(),
      },
      fetch: async () => ({ ok: true, json: async () => ({ items: [], item_count: 0, total_price: 0 }) }),
      addEventListener: (ev: string, fn: (e?: unknown) => void) => {
        winListeners.set(ev, [...(winListeners.get(ev) || []), fn]);
      },
      requestAnimationFrame: (fn: () => void) => fn(),
      setTimeout,
      clearTimeout,
      setInterval: () => 1,
      clearInterval,
      CustomEvent: class { constructor(public type: string, public detail?: unknown) {} },
      DOMParser: class {},
    };
    sandbox.window = sandbox;

    // 1. Load guard in <head> BEFORE theme defines custom elements & BEFORE core loads
    vm.runInNewContext(guardCode, sandbox);
    class ThemeCartDrawer {
      tagName = "CART-DRAWER-COMPONENT";
      open() { themeDrawerOpenCount += 1; }
    }
    (sandbox.customElements as { define: (n: string, c: unknown) => void }).define("cart-drawer-component", ThemeCartDrawer);
    const themeDrawerInstance = new ThemeCartDrawer();

    // Theme drawer should be blocked when Cartzen embed config is active in DOM
    themeDrawerInstance.open();
    expect(themeDrawerOpenCount).toBe(0);

    // Non-cart menu-drawer must NEVER be blocked or trigger Cartzen
    let menuDrawerOpenCount = 0;
    class ThemeMenuDrawer {
      tagName = "MENU-DRAWER";
      open() { menuDrawerOpenCount += 1; }
    }
    (sandbox.customElements as { define: (n: string, c: unknown) => void }).define("menu-drawer", ThemeMenuDrawer);
    new ThemeMenuDrawer().open();
    expect(menuDrawerOpenCount).toBe(1);

    // 2. Load shared, widgets, and core — recreates #icart-root & #icart-sticky-bubble even if absent
    vm.runInNewContext(sharedCode, sandbox);
    vm.runInNewContext(widgetsCode, sandbox);
    vm.runInNewContext(coreCode, sandbox);

    expect(docEl.classList.contains("icart-active")).toBe(true);
    const rootEl = elements.get("icart-root") as { hidden?: boolean; style?: Record<string, string>; classList?: { contains: (c: string) => boolean } } | undefined;
    expect(rootEl).toBeDefined();
    expect(rootEl?.hidden).toBe(true);
    expect(rootEl?.style?.display).toBe("none");
    expect(rootEl?.classList?.contains("is-open")).toBe(false);
    expect(elements.get("icart-sticky-bubble")).toBeDefined();

    // 3. Simulate disabling app cart (or removing overlay template) & pageshow/section reload
    bootJson = JSON.stringify({
      shopCurrency: "USD",
      cartCurrency: "USD",
      interceptCartIcon: false,
      config: { slideDrawer: null, popupCart: null },
    });
    for (const fn of winListeners.get("pageshow") || []) fn({ persisted: true });
    expect(docEl.classList.contains("icart-active")).toBe(false);
    themeDrawerInstance.open();
    expect(themeDrawerOpenCount).toBe(1);

    // 4. Re-enable app cart and simulate reload/navigation — works without clearing cookies/storage
    bootJson = JSON.stringify({
      shopCurrency: "USD",
      cartCurrency: "USD",
      interceptCartIcon: true,
      config: { slideDrawer: { id: "s1", cartMode: "SLIDE_DRAWER", design: {}, widgets: [] } },
    });
    for (const fn of docListeners.get("turbo:load") || []) fn({});
    expect(docEl.classList.contains("icart-active")).toBe(true);
    themeDrawerInstance.open();
    expect(themeDrawerOpenCount).toBe(1);

    // 5. Ensure icart-embed.liquid serializes compareAt keys as strings (never bare integer variant_id | json)
    const embedLiquid = fs.readFileSync(
      path.resolve(process.cwd(), "extensions/configurator-theme/blocks/icart-embed.liquid"),
      "utf8",
    );
    expect(embedLiquid).not.toContain("{{ item.variant_id | json }}:");
    expect(embedLiquid).toContain("{{ icart_vid | json }}:");
  });

  it("syncs theme header cart badge when transitioning 0 -> 1, clearing cart -> 0, and re-adding 0 -> 1", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");
    const sharedCode = fs.readFileSync(
      path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-shared.js"),
      "utf8",
    );
    const guardCode = fs.readFileSync(
      path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-guard.js"),
      "utf8",
    );
    expect(Buffer.byteLength(guardCode, "utf8")).toBeLessThan(10000);

    const makeClassList = (initial: string[] = []) => {
      const set = new Set<string>(initial);
      return {
        add: (c: string) => set.add(c),
        remove: (...cs: string[]) => cs.forEach((c) => set.delete(c)),
        toggle: (c: string, force?: boolean) => {
          if (force === undefined) {
            if (set.has(c)) { set.delete(c); return false; }
            set.add(c); return true;
          }
          if (force) set.add(c); else set.delete(c);
          return force;
        },
        contains: (c: string) => set.has(c),
      };
    };

    type MockNode = {
      tagName: string;
      id: string;
      className: string;
      classList: ReturnType<typeof makeClassList>;
      hidden: boolean;
      style: Record<string, string>;
      dataset: Record<string, string>;
      attributes: Map<string, string>;
      children: MockNode[];
      textContent: string;
      setAttribute: (k: string, v: string) => void;
      hasAttribute: (k: string) => boolean;
      removeAttribute: (k: string) => void;
      appendChild: (c: MockNode) => MockNode;
      querySelector: (sel: string) => MockNode | null;
      querySelectorAll: (sel: string) => MockNode[];
      matches: (sel: string) => boolean;
      closest: () => null;
    };

    const makeNode = (tag: string, id = "", cls = ""): MockNode => {
      const node: MockNode = {
        tagName: tag.toUpperCase(),
        id,
        className: cls,
        classList: makeClassList(cls ? cls.split(/\s+/) : []),
        hidden: false,
        style: {},
        dataset: {},
        attributes: new Map<string, string>(),
        children: [],
        textContent: "",
        setAttribute(k, v) { this.attributes.set(k, v); if (k === "id") this.id = v; if (k === "hidden") this.hidden = true; },
        hasAttribute(k) { return k === "hidden" ? this.hidden : this.attributes.has(k); },
        removeAttribute(k) { this.attributes.delete(k); if (k === "hidden") this.hidden = false; },
        appendChild(c) { this.children.push(c); return c; },
        querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; },
        querySelectorAll(sel) {
          const out: MockNode[] = [];
          const walk = (n: MockNode) => {
            for (const ch of n.children) {
              if (ch.matches(sel)) out.push(ch);
              walk(ch);
            }
          };
          walk(this);
          return out;
        },
        matches(sel) {
          const parts = sel.split(",");
          return parts.some((raw) => {
            const s = raw.trim();
            if (s === ".cart-count-bubble") return this.classList.contains("cart-count-bubble") || this.className.includes("cart-count-bubble");
            if (s === 'span[aria-hidden="true"]') return this.tagName === "SPAN" && this.attributes.get("aria-hidden") === "true";
            if (s === ".visually-hidden") return this.classList.contains("visually-hidden") || this.className.includes("visually-hidden");
            return false;
          });
        },
        closest: () => null,
      };
      return node;
    };

    // Dawn theme starts with empty cart: #cart-icon-bubble exists with NO .cart-count-bubble child!
    const rootDoc = makeNode("html");
    const dawnIcon = makeNode("a", "cart-icon-bubble", "header__icon header__icon--cart");
    rootDoc.appendChild(dawnIcon);

    const sandbox: Record<string, unknown> = {
      window: {},
      document: {
        documentElement: rootDoc,
        body: rootDoc,
        head: makeNode("head"),
        getElementById: (id: string) => (id === "cart-icon-bubble" ? dawnIcon : null),
        querySelectorAll: (sel: string) => rootDoc.querySelectorAll(sel),
        createElement: (tag: string) => makeNode(tag),
        dispatchEvent: () => true,
      },
      CustomEvent: class { constructor(public type: string, public detail?: unknown) {} },
      DOMParser: class {},
      Element: class {},
      Intl,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(guardCode, sandbox);
    vm.runInNewContext(sharedCode, sandbox);

    const G = (sandbox.window as Record<string, unknown>).__icartG as {
      syncCount: (cart: { item_count: number }, boot: unknown) => void;
    };

    // 0 -> 1: creates .cart-count-bubble synchronously with "1"
    G.syncCount({ item_count: 1 }, {});
    const bub = dawnIcon.querySelector(".cart-count-bubble");
    expect(bub).not.toBeNull();
    expect(bub?.querySelector('span[aria-hidden="true"]')?.textContent).toBe("1");
    expect(bub?.style.display).toBe("");

    // 1 -> 3: updates badge text to "3"
    G.syncCount({ item_count: 3 }, {});
    expect(bub?.querySelector('span[aria-hidden="true"]')?.textContent).toBe("3");

    // Clear cart -> 0: hides badge cleanly
    G.syncCount({ item_count: 0 }, {});
    expect(bub?.style.display).toBe("none");
    expect(bub?.hidden).toBe(true);

    // Clear ke baad first time add -> 1: shows badge with "1" again!
    G.syncCount({ item_count: 1 }, {});
    expect(bub?.style.display).toBe("");
    expect(bub?.hidden).toBe(false);
    expect(bub?.querySelector('span[aria-hidden="true"]')?.textContent).toBe("1");
  });

  it("syncs header cart counts across SVG-wrapped badges, hidden parents, OS 2.0 header sections, and fallback pills", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");
    const sharedCode = fs.readFileSync(
      path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-shared.js"),
      "utf8",
    );
    const guardCode = fs.readFileSync(
      path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-guard.js"),
      "utf8",
    );

    const makeClassList = (initial: string[] = []) => {
      const set = new Set<string>(initial);
      return {
        add: (...cs: string[]) => cs.forEach((c) => set.add(c)),
        remove: (...cs: string[]) => cs.forEach((c) => set.delete(c)),
        toggle: (c: string, force?: boolean) => {
          if (force === undefined) {
            if (set.has(c)) { set.delete(c); return false; }
            set.add(c); return true;
          }
          if (force) set.add(c); else set.delete(c);
          return force;
        },
        contains: (c: string) => set.has(c),
      };
    };

    type MockEl = {
      tagName: string;
      id: string;
      className: string;
      classList: ReturnType<typeof makeClassList>;
      hidden: boolean;
      style: Record<string, string>;
      attributes: Map<string, string>;
      children: MockEl[];
      parentElement: MockEl | null;
      textContent: string;
      _innerHtml: string;
      innerHTML: string;
      setAttribute: (k: string, v: string) => void;
      getAttribute: (k: string) => string | null;
      hasAttribute: (k: string) => boolean;
      removeAttribute: (k: string) => void;
      appendChild: (c: MockEl) => MockEl;
      remove: () => void;
      querySelector: (sel: string) => MockEl | null;
      querySelectorAll: (sel: string) => MockEl[];
      matches: (sel: string) => boolean;
      closest: (sel: string) => MockEl | null;
      contains: (other: MockEl) => boolean;
    };

    const matchOne = (el: MockEl, raw: string): boolean => {
      const s = raw.trim();
      if (!s) return false;
      if (s === "svg") return el.tagName === "SVG";
      if (s === "header") return el.tagName === "HEADER";
      if (s === "nav") return el.tagName === "NAV";
      if (s === "body") return el.tagName === "BODY";
      if (s === "html") return el.tagName === "HTML";
      if (s === "*") return true;
      if (s.startsWith("#")) return el.id === s.slice(1);
      if (s.startsWith(".")) return el.classList.contains(s.slice(1));
      if (s === "[data-cart-count]") return el.hasAttribute("data-cart-count");
      if (s === "[ref='cartBubble']" || s === '[ref="cartBubble"]') return el.getAttribute("ref") === "cartBubble";
      if (s === "[ref='cartBubbleCount']" || s === '[ref="cartBubbleCount"]') return el.getAttribute("ref") === "cartBubbleCount";
      if (s === '[id^="shopify-section-"]') return el.id.startsWith("shopify-section-");
      if (s === '[class*="site-header" i]') return el.className.toLowerCase().includes("site-header");
      if (s === '[class*="header-actions" i]') return el.className.toLowerCase().includes("header-actions");
      if (s === 'a[href*="/cart"]' || s === 'a[href$="/cart"]') return el.tagName === "A" && (el.getAttribute("href") || "").includes("/cart");
      if (s === 'header a[href*="/cart"]') return matchOne(el, 'a[href*="/cart"]') && Boolean(el.closest("header"));
      if (s === "span,b,strong,em,i,small") return el.tagName === "SPAN";
      return el.tagName.toLowerCase() === s.toLowerCase();
    };

    const makeEl = (tag: string, attrs: Record<string, string> = {}, text = ""): MockEl => {
      const cls = attrs.class || "";
      let clsStr = cls;
      const el: MockEl = {
        tagName: tag.toUpperCase(),
        id: attrs.id || "",
        get className() { return clsStr; },
        set className(v: string) { clsStr = v; this.classList = makeClassList(v ? v.split(/\s+/) : []); },
        classList: makeClassList(cls ? cls.split(/\s+/) : []),
        hidden: "hidden" in attrs,
        style: {},
        attributes: new Map(Object.entries(attrs)),
        children: [],
        parentElement: null,
        textContent: text,
        _innerHtml: "",
        get innerHTML() { return this._innerHtml; },
        set innerHTML(v: string) { this._innerHtml = v; },
        setAttribute(k, v) {
          this.attributes.set(k, v);
          if (k === "id") this.id = v;
          if (k === "class") { this.className = v; this.classList = makeClassList(v ? v.split(/\s+/) : []); }
          if (k === "hidden") this.hidden = true;
        },
        getAttribute(k) { return this.attributes.get(k) ?? null; },
        hasAttribute(k) { return k === "hidden" ? this.hidden : this.attributes.has(k); },
        removeAttribute(k) { this.attributes.delete(k); if (k === "hidden") this.hidden = false; },
        appendChild(c) { c.parentElement = this; this.children.push(c); return c; },
        remove() {
          if (this.parentElement) {
            this.parentElement.children = this.parentElement.children.filter((x) => x !== this);
            this.parentElement = null;
          }
        },
        querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; },
        querySelectorAll(sel) {
          const parts = sel.split(",");
          const out: MockEl[] = [];
          const walk = (n: MockEl) => {
            for (const ch of n.children) {
              if (parts.some((p) => matchOne(ch, p))) out.push(ch);
              walk(ch);
            }
          };
          walk(this);
          return out;
        },
        matches(sel) { return sel.split(",").some((p) => matchOne(this, p)); },
        closest(sel) {
          let cur: MockEl | null = el;
          while (cur) {
            if (cur.matches(sel)) return cur;
            cur = cur.parentElement;
          }
          return null;
        },
        contains(other) {
          let cur: MockEl | null = other;
          while (cur) { if (cur === this) return true; cur = cur.parentElement; }
          return false;
        },
      };
      return el;
    };

    // Case 1: Theme with <svg> + hidden wrapper span + .cart-count inside <header><a href="/cart">
    const docRoot = makeEl("html");
    const hdr = makeEl("header");
    const link = makeEl("a", { href: "/cart", "data-cart-count": "0" });
    link.appendChild(makeEl("svg"));
    const wrap = makeEl("span", { class: "badge-wrap hide" });
    const cnt = makeEl("span", { class: "cart-count" }, "0");
    wrap.appendChild(cnt);
    link.appendChild(wrap);
    hdr.appendChild(link);
    docRoot.appendChild(hdr);

    // Case 2: OS 2.0/3.0 theme section missing count badge at 0 items until ?sections= returns it
    const secWrap = makeEl("div", { id: "shopify-section-sections--999__header" });
    const secHdr = makeEl("header");
    const secLink = makeEl("a", { href: "/cart", class: "site-header__cart" });
    secLink.appendChild(makeEl("svg"));
    secHdr.appendChild(secLink);
    secWrap.appendChild(secHdr);
    docRoot.appendChild(secWrap);

    const fetchedUrls: string[] = [];
    const mockFetch = async (url: string) => {
      fetchedUrls.push(url);
      return {
        ok: true,
        json: async () => ({
          "sections--999__header": '<a href="/cart" class="site-header__cart has-items"><svg></svg><span class="custom-badge">1</span></a>',
        }),
      };
    };

    class MockDOMParser {
      parseFromString(html: string) {
        const body = makeEl("body");
        const a = makeEl("a", { href: "/cart", class: "site-header__cart has-items" });
        a.appendChild(makeEl("svg"));
        a.appendChild(makeEl("span", { class: "custom-badge" }, "1"));
        a._innerHtml = '<svg></svg><span class="custom-badge">1</span>';
        if (html.includes("custom-badge")) body.appendChild(a);
        return { body, getElementById: () => null };
      }
    }

    const sandbox: Record<string, unknown> = {
      window: {},
      document: {
        documentElement: docRoot,
        body: docRoot,
        head: makeEl("head"),
        getElementById: (id: string) => docRoot.querySelector(`#${id}`),
        querySelectorAll: (sel: string) => docRoot.querySelectorAll(sel),
        createElement: (tag: string) => makeEl(tag),
        dispatchEvent: () => true,
      },
      CustomEvent: class { constructor(public type: string, public detail?: unknown) {} },
      DOMParser: MockDOMParser,
      Element: class {},
      Intl,
      getComputedStyle: () => ({ position: "static" }),
    };
    sandbox.window = sandbox;
    vm.runInNewContext(guardCode, sandbox);
    vm.runInNewContext(sharedCode, sandbox);

    const G = (sandbox.window as Record<string, unknown>).__icartG as {
      syncCount: (cart: { item_count: number }, boot: unknown, doFetch?: typeof mockFetch) => void;
    };

    // Initial load at 0
    G.syncCount({ item_count: 0 }, { cartUrl: "/cart" }, mockFetch);
    expect(cnt.textContent).toBe("0");

    // 0 -> 1: SVG-wrapped .cart-count updates AND hidden .badge-wrap unhides AND ?sections= syncs section header
    G.syncCount({ item_count: 1 }, { cartUrl: "/cart" }, mockFetch);
    await new Promise((r) => setTimeout(r, 10));
    expect(cnt.textContent).toBe("1");
    expect(link.getAttribute("data-cart-count")).toBe("1");
    expect(wrap.classList.contains("hide")).toBe(false);
    expect(fetchedUrls.some((u) => u.includes("sections=sections--999__header"))).toBe(true);
    expect(secLink.innerHTML).toContain("custom-badge");
    expect(secLink.classList.contains("has-items")).toBe(true);

    // Clear cart -> 0 restores .hide on .badge-wrap
    G.syncCount({ item_count: 0 }, { cartUrl: "/cart" }, mockFetch);
    expect(wrap.classList.contains("hide")).toBe(true);

    // Case 3: Site-header div (no <header> tag), button[data-action="open-cart"], and parenthesized count "(0)"
    const siteHdr = makeEl("div", { class: "site-header" });
    const openBtn = makeEl("button", { "data-action": "open-cart", "data-cart-count": "0" });
    const parenCount = makeEl("span", { class: "cart-badge" }, "(0)");
    openBtn.appendChild(parenCount);
    siteHdr.appendChild(openBtn);
    docRoot.appendChild(siteHdr);

    G.syncCount({ item_count: 3 }, { cartUrl: "/cart" }, mockFetch);
    await new Promise((r) => setTimeout(r, 10));
    expect(openBtn.getAttribute("data-cart-count")).toBe("3");
    expect(parenCount.textContent).toBe("(3)");

    // Case 4: Horizon theme where <cart-drawer-component class="cart-drawer"> wraps BOTH header <cart-icon> AND <dialog>
    const hHdr = makeEl("header");
    const cdComp = makeEl("cart-drawer-component", { class: "cart-drawer" });
    const cdBtn = makeEl("button", { class: "header-actions__cart-icon" });
    const cIcon = makeEl("cart-icon", { class: "header-actions__cart-icon" });
    const hBub = makeEl("div", { ref: "cartBubble", class: "cart-bubble visually-hidden" });
    const hCnt = makeEl("span", { ref: "cartBubbleCount", class: "cart-bubble__text-count" }, "");
    hBub.appendChild(hCnt);
    cIcon.appendChild(hBub);
    cdBtn.appendChild(cIcon);
    cdComp.appendChild(cdBtn);
    const cdDialog = makeEl("dialog", { class: "cart-drawer__dialog" });
    const drawerInnerCount = makeEl("span", { class: "cart-count" }, "99");
    cdDialog.appendChild(drawerInnerCount);
    cdComp.appendChild(cdDialog);
    hHdr.appendChild(cdComp);
    docRoot.appendChild(hHdr);

    // Case 5: Prestige/Impact theme where <cart-count class="header__cart-count count-bubble opacity-0">0</cart-count>
    const pCount = makeEl("cart-count", { class: "header__cart-count count-bubble opacity-0" }, "0");
    hHdr.appendChild(pCount);

    G.syncCount({ item_count: 2 }, { cartUrl: "/cart" }, mockFetch);
    await new Promise((r) => setTimeout(r, 10));
    expect(hCnt.textContent).toBe("2");
    expect(hBub.classList.contains("visually-hidden")).toBe(false);
    expect(cIcon.classList.contains("header-actions__cart-icon--has-cart")).toBe(true);
    // Element inside <dialog> must NOT be overwritten
    expect(drawerInnerCount.textContent).toBe("99");
    // Prestige/Impact opacity-0 removed on 0 -> 2
    expect(pCount.textContent).toBe("2");
    expect(pCount.classList.contains("opacity-0")).toBe(false);

    // Clearing back to 0 restores opacity-0 and hides Horizon bubble
    G.syncCount({ item_count: 0 }, { cartUrl: "/cart" }, mockFetch);
    expect(pCount.classList.contains("opacity-0")).toBe(true);
    expect(hBub.classList.contains("visually-hidden")).toBe(true);

    // Case 6: Impact-style nested <div class="header__cart-count"><cart-count class="count-bubble"><span>20</span></cart-count></div> updating 20 -> 16 on minus
    const impLink = makeEl("a", { href: "/cart", "aria-controls": "cart-drawer" });
    const impWrap = makeEl("div", { class: "header__cart-count" });
    const impCc = makeEl("cart-count", { class: "count-bubble" });
    const impSpan = makeEl("span", { "aria-hidden": "true" }, "20");
    impCc.appendChild(impSpan);
    impWrap.appendChild(impCc);
    impLink.appendChild(impWrap);
    hHdr.appendChild(impLink);

    G.syncCount({ item_count: 20 }, { cartUrl: "/cart" }, mockFetch);
    expect(impSpan.textContent).toBe("20");
    G.syncCount({ item_count: 16 }, { cartUrl: "/cart" }, mockFetch);
    await new Promise((r) => setTimeout(r, 10));
    expect(impSpan.textContent).toBe("16");

    // Case 7: Turbo/Flex <a href="#cart" class="mini_cart"><span class="cart_count">20</span></a> + Warehouse .site-header-cart--count + Archetype empty dot .cart-link__bubble
    const turboLink = makeEl("a", { href: "#cart", class: "mini_cart" });
    const turboCnt = makeEl("span", { class: "cart_count" }, "20");
    turboLink.appendChild(turboCnt);
    const whCnt = makeEl("span", { class: "site-header-cart--count" }, "20");
    const archDot = makeEl("span", { class: "cart-link__bubble" }, "");
    hHdr.appendChild(turboLink);
    hHdr.appendChild(whCnt);
    hHdr.appendChild(archDot);

    G.syncCount({ item_count: 5 }, { cartUrl: "/cart" }, mockFetch);
    await new Promise((r) => setTimeout(r, 10));
    expect(turboCnt.textContent).toBe("5");
    expect(whCnt.textContent).toBe("5");
    expect(archDot.classList.contains("cart-link__bubble--visible")).toBe(true);
    expect(archDot.textContent).toBe("");

    // Case 8: Removing items 5 -> 1 updates Horizon cart-icon/cart-bubble, custom cart-drawer-component trigger, and sibling badges
    const hz2Wrap = makeEl("cart-drawer-component");
    const hz2Btn = makeEl("button", { class: "header-actions__cart-icon" });
    const hz2Icon = makeEl("cart-icon");
    const hz2Bub = makeEl("span", { class: "cart-bubble", ref: "cartBubble" });
    const hz2Cnt = makeEl("span", { class: "cart-bubble__text-count", ref: "cartBubbleCount" }, "5");
    hz2Bub.appendChild(hz2Cnt);
    hz2Icon.appendChild(hz2Bub);
    hz2Btn.appendChild(hz2Icon);
    hz2Wrap.appendChild(hz2Btn);
    hHdr.appendChild(hz2Wrap);

    const sibWrap = makeEl("div", { class: "header-cart-wrap" });
    const sibLink = makeEl("a", { href: "/cart" });
    sibLink.appendChild(makeEl("svg"));
    const sibBadge = makeEl("span", { class: "custom-dot" }, "5");
    sibWrap.appendChild(sibLink);
    sibWrap.appendChild(sibBadge);
    hHdr.appendChild(sibWrap);

    G.syncCount({ item_count: 1 }, { cartUrl: "/cart" }, mockFetch);
    await new Promise((r) => setTimeout(r, 10));
    expect(hz2Cnt.textContent).toBe("1");
    expect(turboCnt.textContent).toBe("1");
    expect(whCnt.textContent).toBe("1");
    expect(sibBadge.textContent).toBe("1");
  });

  it("enforces at most one active cart configuration in shopScope across modes", async () => {
    const { shopScope } = await import("../../app/modules/tenancy/shop-scope.server");
    let seq = 0;
    const rows: Array<Record<string, unknown>> = [];
    const tx = {
      cartTemplate: {
        findFirst: async ({ where }: { where: Record<string, unknown> }) =>
          rows.find((r) => r.id === where.id && r.shopId === where.shopId) ?? null,
        updateMany: async ({
          where,
          data,
        }: {
          where: { shopId: string; NOT?: { id?: string } };
          data: Record<string, unknown>;
        }) => {
          let count = 0;
          for (const r of rows) {
            if (r.shopId === where.shopId && (!where.NOT?.id || r.id !== where.NOT.id)) {
              Object.assign(r, data);
              count += 1;
            }
          }
          return { count };
        },
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: `tmpl-${++seq}`, ...data };
          rows.push(row);
          return row;
        },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = rows.find((r) => r.id === where.id)!;
          Object.assign(row, data);
          return row;
        },
      },
      cartWidget: {
        create: async ({ data }: { data: Record<string, unknown> }) => ({ id: `w-${++seq}`, ...data }),
      },
    };
    const fakeDb = {
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
      cartTemplate: {
        ...tx.cartTemplate,
        findMany: async ({ where }: { where: Record<string, unknown> }) =>
          rows.filter((r) => r.shopId === where.shopId && (!where.status || r.status === where.status)),
      },
    };

    const scope = shopScope(fakeDb as unknown as Parameters<typeof shopScope>[0], "shop-1");
    const first = (await scope.cartTemplates.create({
      name: "First Drawer",
      cartMode: "SLIDE_DRAWER",
      status: "ACTIVE",
      isDefault: true,
    })) as { id: string; status: string };
    const second = (await scope.cartTemplates.create({
      name: "Second Popup",
      cartMode: "POPUP_CART",
      status: "ACTIVE",
    })) as { id: string; status: string };

    expect(rows.find((r) => r.id === first.id)?.status).toBe("DRAFT");
    expect(rows.find((r) => r.id === second.id)?.status).toBe("ACTIVE");

    const third = (await scope.cartTemplates.create({
      name: "Third Full Cart",
      cartMode: "FULL_CART",
      status: "DRAFT",
    })) as { id: string; status: string };
    expect(rows.find((r) => r.id === second.id)?.status).toBe("ACTIVE");
    expect(rows.find((r) => r.id === third.id)?.status).toBe("DRAFT");

    await scope.cartTemplates.update(third.id, { status: "ACTIVE" });
    expect(rows.filter((r) => r.status === "ACTIVE").map((r) => r.id)).toEqual([third.id]);
    expect(rows.find((r) => r.id === second.id)?.status).toBe("DRAFT");
  });

  it("storefront evalProgress aligns bar fill pct with multi-milestone positions", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");
    const code = fs.readFileSync(
      path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-shared.js"),
      "utf8",
    );
    const sandbox: Record<string, unknown> = {
      window: {},
      document: { documentElement: { lang: "en-US" }, getElementById: () => null },
      navigator: { language: "en-US" },
      Intl,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(code, sandbox);

    const evalProgress = (
      sandbox.__icartH as {
        evalProgress: (
          b: Record<string, unknown>,
          cart: Record<string, unknown>,
          pb: Record<string, unknown>,
        ) => { pct: number; unlocked: unknown[] };
      }
    ).evalProgress;

    const boot = { shopCurrency: "USD", cartCurrency: "USD" };
    const pb = {
      tiers: [
        { id: "t1", title: "Free Shipping", rewardType: "FREE_SHIPPING", thresholdType: "SUBTOTAL", thresholdValue: 10000 },
        { id: "t2", title: "10% Off", rewardType: "PERCENTAGE", thresholdType: "SUBTOTAL", thresholdValue: 15000, discountValue: 10 },
        { id: "t3", title: "Free Gift", rewardType: "FREE_GIFT", thresholdType: "SUBTOTAL", thresholdValue: 20000 },
      ],
    };
    const cartAt = (totalPrice: number) => ({
      total_price: totalPrice,
      items: [{ quantity: 1, final_line_price: totalPrice, original_line_price: totalPrice, price: totalPrice }],
    });

    // At $90 (tier 1 = $100 not unlocked), must stay before tier 1 node center (16.67%)
    const at90 = evalProgress(boot, cartAt(9000), pb);
    expect(at90.unlocked).toHaveLength(0);
    expect(at90.pct).toBe(15);
    expect(at90.pct).toBeLessThan(16.67);

    // At $100 (tier 1 unlocked), lands on tier 1 node center (16.67%)
    const at100 = evalProgress(boot, cartAt(10000), pb);
    expect(at100.unlocked).toHaveLength(1);
    expect(at100.pct).toBeCloseTo(16.67, 2);

    // At $175 (halfway between tier 2 $150 and tier 3 $200), lands halfway between 50% and 83.33% = 66.67%
    const at175 = evalProgress(boot, cartAt(17500), pb);
    expect(at175.unlocked).toHaveLength(2);
    expect(at175.pct).toBeCloseTo(66.67, 2);
    expect(at175.pct).toBeLessThan(83.33);

    // At $200 (all 3 unlocked), fills to 100%
    const at200 = evalProgress(boot, cartAt(20000), pb);
    expect(at200.unlocked).toHaveLength(3);
    expect(at200.pct).toBe(100);
  });

  it("stacks multiple unlocked discount milestones (percentage + fixed) in engine, drawer, and storefront renderer", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");
    const pbCfg: ProgressBarWidgetConfig = {
      barColor: "#008060",
      trackColor: "#e5e7eb",
      autoAddFreeGift: false,
      tiers: [
        { id: "t-pct", title: "10% Off", rewardType: "PERCENTAGE", thresholdType: "SUBTOTAL", thresholdValue: 10000, discountValue: 10 },
        { id: "t-fix", title: "$15 Off", rewardType: "FIXED_AMOUNT", thresholdType: "SUBTOTAL", thresholdValue: 15000, discountValue: 1500 },
      ],
    };

    // At $120: only tier 1 (10% = $12) applies
    const tier1Only = evaluateProgressBar(12000, 1, pbCfg, 1, "USD");
    expect(tier1Only.discountCents).toBe(1200);
    expect(tier1Only.discountBreakdown).toEqual([{ id: "t-pct", title: "10% Off", amountCents: 1200 }]);

    // At $200: BOTH 10% ($20) AND $15 fixed ($15) apply -> $35 total
    const both = evaluateProgressBar(20000, 2, pbCfg, 1, "USD");
    expect(both.discountCents).toBe(3500);
    expect(both.discountBreakdown).toEqual([
      { id: "t-pct", title: "10% Off", amountCents: 2000 },
      { id: "t-fix", title: "$15 Off", amountCents: 1500 },
    ]);

    // Storefront runtime (icart-shared.js + icart-widgets.js) also stacks and renders both discounts
    const sharedCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-shared.js"), "utf8");
    const widgetsCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-widgets.js"), "utf8");
    const sandbox: Record<string, unknown> = {
      window: {},
      document: { documentElement: { lang: "en-US" } },
      navigator: { language: "en-US" },
      Intl,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(sharedCode, sandbox);
    vm.runInNewContext(widgetsCode, sandbox);

    const H = (sandbox.window as Record<string, unknown>).__icartH as {
      moneyFmt: (b: unknown, c: number, cart?: unknown) => string;
      evalProgress: (b: unknown, cart: unknown, pb: unknown) => { disc: number; discItems: Array<{ id: string; title: string; amount: number }> };
    };
    const renderHtml = (sandbox.window as Record<string, unknown>).__icartRenderHtml as (t: unknown, f: boolean, s: unknown) => string;
    const boot = { shopCurrency: "USD", cartCurrency: "USD", moneyFormat: "${{amount}}", locale: "en-US" };
    const cart = {
      currency: "USD",
      original_total_price: 20000,
      total_price: 20000,
      total_discount: 0,
      items: [{ key: "k1", variant_id: 1, product_title: "Jacket", price: 10000, original_line_price: 20000, final_line_price: 20000, quantity: 2 }],
    };
    const pbEv = H.evalProgress(boot, cart, pbCfg);
    expect(pbEv.disc).toBe(3500);
    expect(pbEv.discItems).toHaveLength(2);

    const html = renderHtml(
      {
        design: { enableSubtotalLine: true },
        widgets: [
          { id: "w-items", widgetType: "CART_ITEMS", enabled: true, position: 1, config: {} },
          { id: "w-co", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 2, config: {} },
        ],
      },
      false,
      { cart, cartLoading: false, pbEv, code: "", terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, cart), timerStr: () => "10:00", fx: 1, trig: [], upIdx: 0, upOpen: false },
    );
    expect(html).toContain("10% Off");
    expect(html).toContain("-$20.00");
    expect(html).toContain("$15 Off");
    expect(html).toContain("-$15.00");
    expect(html).toContain("$165.00");
  });

  it("renders the Figma empty cart design with pill count, illustration, Shop Now CTA, and CART PERKS footer", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");
    const sharedCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-shared.js"), "utf8");
    const widgetsCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-widgets.js"), "utf8");
    const sandbox: Record<string, unknown> = {
      window: {},
      document: { documentElement: { lang: "en-IN" } },
      navigator: { language: "en-IN" },
      Intl,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(sharedCode, sandbox);
    vm.runInNewContext(widgetsCode, sandbox);

    const H = (sandbox.window as Record<string, unknown>).__icartH as {
      moneyFmt: (b: unknown, c: number, cart?: unknown) => string;
      evalProgress: (b: unknown, cart: unknown, pb: unknown) => unknown;
    };
    const renderHtml = (sandbox.window as Record<string, unknown>).__icartRenderHtml as (t: unknown, f: boolean, s: unknown) => string;
    const boot = { shopCurrency: "INR", cartCurrency: "INR", moneyFormat: "₹{{amount}}", locale: "en-IN" };
    const cart = { currency: "INR", items: [], item_count: 0, total_price: 0 };
    const pbCfg = {
      tiers: [
        { id: "t-ship", title: "Free shipping", rewardType: "FREE_SHIPPING", thresholdType: "SUBTOTAL", thresholdValue: 939787, discountValue: 0 },
        { id: "t-gift", title: "Free product", rewardType: "FREE_GIFT", thresholdType: "SUBTOTAL", thresholdValue: 1879575, discountValue: 0 },
      ],
    };
    const pbEv = H.evalProgress(boot, cart, pbCfg);
    const html = renderHtml(
      {
        design: { enableSubtotalLine: true },
        widgets: [
          { id: "w-hd", widgetType: "HEADER", enabled: true, position: 0, config: { heading: "Your Cart", showItemCount: true } },
          { id: "w-pb", widgetType: "PROGRESS_BAR", enabled: true, position: 1, config: pbCfg },
          { id: "w-items", widgetType: "CART_ITEMS", enabled: true, position: 2, config: { emptyCartText: "Your cart is currently empty.", emptyCartCta: "Continue shopping" } },
          { id: "w-up", widgetType: "PRODUCT_UPSELL", enabled: false, position: 3, config: { emptyHeaderText: "Add your favourite items to your cart.", shopNowText: "Shop Now" } },
        ],
      },
      false,
      { cart, cartLoading: false, pbEv, code: "", terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, cart), timerStr: () => "10:00", fx: 1, trig: [], upIdx: 0, upOpen: false },
    );

    expect(html).toContain('class="ic-hd-cnt is-pill">0</span>');
    expect(html).toContain('class="ic-ann">FREE SHIPPING &amp; GIFTS UNLOCK AS YOU SHOP!</div>');
    expect(html).toContain('class="ic-emp-art"');
    expect(html).toContain('class="ic-emp-badge"');
    expect(html).toContain(">Your cart is empty</h4>");
    expect(html).toContain(">Add your favourite items to your cart.</p>");
    expect(html).toContain(">Shop Now</span>");
    expect(html).toContain('class="ic-emp-arr"');
    expect(html).toContain("CART PERKS</div>");
    expect(html).toContain('class="ic-perk"');
    expect(html).toContain("Free shipping");
    expect(html).toContain("Free product");
    expect(html).toContain("₹9,397.87+");
    expect(html).toContain("₹18,795.75+");
  });

  it("renders populated Figma drawer design (cards, discount accordion, You May Also Like, subtotal footer) while preserving progress bar", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");
    const sharedCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-shared.js"), "utf8");
    const widgetsCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-widgets.js"), "utf8");
    const sandbox: Record<string, unknown> = {
      window: {},
      document: { documentElement: { lang: "en-US" } },
      navigator: { language: "en-US" },
      Intl,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(sharedCode, sandbox);
    vm.runInNewContext(widgetsCode, sandbox);

    const H = (sandbox.window as Record<string, unknown>).__icartH as {
      moneyFmt: (b: unknown, c: number, cart?: unknown) => string;
      evalProgress: (b: unknown, cart: unknown, pb: unknown) => unknown;
    };
    const renderHtml = (sandbox.window as Record<string, unknown>).__icartRenderHtml as (t: unknown, f: boolean, s: unknown) => string;
    const boot = { shopCurrency: "USD", cartCurrency: "USD", moneyFormat: "${{amount}}", locale: "en-US" };
    const cart = {
      currency: "USD",
      item_count: 2,
      total_price: 9574,
      original_total_price: 9574,
      items: [
        { key: "k1", product_id: 1, variant_id: 11, product_title: "Everyday Sneakers", variant_title: "Cloud White / UK 8", price: 6915, original_line_price: 6915, final_line_price: 6915, quantity: 1 },
        { key: "k2", product_id: 2, variant_id: 22, product_title: "Transit Crossbody", variant_title: "Slate Blue / One Size", price: 2659, original_line_price: 2659, final_line_price: 2659, quantity: 1 },
      ],
    };
    const pbCfg = {
      tiers: [
        { id: "t1", title: "Free Shipping", rewardType: "FREE_SHIPPING", thresholdType: "SUBTOTAL", thresholdValue: 10000, discountValue: 0 },
        { id: "t2", title: "Free Gift", rewardType: "FREE_GIFT", thresholdType: "SUBTOTAL", thresholdValue: 20000, discountValue: 0 },
      ],
    };
    const pbEv = H.evalProgress(boot, cart, pbCfg);
    const html = renderHtml(
      {
        design: { enableSubtotalLine: true },
        widgets: [
          { id: "w-hd", widgetType: "HEADER", enabled: true, position: 0, config: { heading: "Your Cart", showItemCount: true } },
          { id: "w-pb", widgetType: "PROGRESS_BAR", enabled: true, position: 1, config: pbCfg },
          { id: "w-items", widgetType: "CART_ITEMS", enabled: true, position: 2, config: {} },
          {
            id: "w-up",
            widgetType: "PRODUCT_UPSELL",
            enabled: true,
            position: 3,
            config: {
              heading: "",
              layout: "carousel",
              products: [
                { shopifyProductId: "gid://shopify/Product/10", title: "Ribbed Crew Socks", priceCents: 637, variants: [{ id: "gid://shopify/ProductVariant/101", title: "Default Title", priceCents: 637, availableForSale: true }] },
                { shopifyProductId: "gid://shopify/Product/11", title: "Everyday Cap", priceCents: 957, variants: [{ id: "gid://shopify/ProductVariant/102", title: "Default Title", priceCents: 957, availableForSale: true }] },
              ],
            },
          },
          { id: "w-disc", widgetType: "DISCOUNT_BOX", enabled: true, position: 4, config: { applyButtonText: "Apply" } },
          { id: "w-co", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 5, config: {} },
        ],
      },
      false,
      { cart, cartLoading: false, pbEv, code: "", discOpen: false, terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, cart), timerStr: () => "10:00", fx: 1, trig: [], upIdx: 0, upOpen: true },
    );

    expect(html).toContain('class="ic-hd-cnt is-pill">2</span>');
    expect(html).toContain('class="ic-pb"');
    expect(html).toContain('class="ic-pb-ic"');
    expect(html).not.toContain('class="ic-pb-cnt"');
    expect(html).toContain("<span>IN YOUR CART</span>");
    expect(html).toContain(">2 items</span>");
    expect(html).toContain('class="ic-lv">Cloud White / UK 8</span>');
    expect(html).toContain('class="ic-up is-open"');
    expect(html).toContain('class="ic-up-nav"');
    expect(html).toContain('data-icart-slide-dir="-1"');
    expect(html).toContain('data-icart-slide-dir="1"');
    expect(html).not.toContain('class="ic-up-dot');
    expect(html).toContain(">You May Also Like</h4>");
    expect(html).toContain("Ribbed Crew Socks");
    expect(html).toContain("Everyday Cap");
    expect(html).toContain("<span>Add a discount code</span>");
    expect(html).toContain('class="ic-st-lbl">Subtotal</span>');
    expect(html).toContain("Shipping and taxes calculated at checkout.");
    expect(html).toContain(">$95.74</span>");
    expect(html).toContain('class="ic-co-btns"');
    expect(html).toContain(">Checkout</span>");
    expect(html).toContain(">Continue Shopping</span>");
  });

  it("supports Google Font selection and uses the same font for title and body", async () => {
    expect(GOOGLE_FONT_OPTIONS).toContain("Poppins");
    expect(GOOGLE_FONT_OPTIONS).toContain("Inter");
    expect(parseCartDesign({}).fontFamily).toBe(DEFAULT_CART_FONT_FAMILY);
    expect(parseCartDesign({ fontFamily: "DM Sans" }).fontFamily).toBe("DM Sans");
    expect(parseCartDesign({ fontFamily: "Unknown Font" }).fontFamily).toBe(DEFAULT_CART_FONT_FAMILY);

    const fd = new FormData();
    fd.set("fontFamily", "Montserrat");
    const parsed = parseCartDesignInput(fd);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.fontFamily).toBe("Montserrat");
    }

    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");
    const sharedCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-shared.js"), "utf8");
    const sandbox: Record<string, unknown> = {
      window: {},
      document: { documentElement: { lang: "en-US" } },
      navigator: { language: "en-US" },
      Intl,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(sharedCode, sandbox);
    const H = (sandbox.window as Record<string, unknown>).__icartH as {
      designOf: (t: unknown) => { fontFam: string };
      vars: (d: unknown) => string;
    };
    const cssVars = H.vars(H.designOf({ design: { fontFamily: "Inter", inheritThemeFonts: false } }));
    expect(cssVars).toContain("--icart-font:'Inter'");
    expect(cssVars).toContain("--icart-heading-font:'Inter'");
  });

  it("fetches related products from Shopify recommendations API for cart items and respects hide/show toggles", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");

    const sharedCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-shared.js"), "utf8");
    const widgetsCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-widgets.js"), "utf8");
    const coreCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-core.js"), "utf8");

    const makeClassList = () => {
      const set = new Set<string>();
      return {
        add: (c: string) => set.add(c),
        remove: (...cs: string[]) => cs.forEach((c) => set.delete(c)),
        toggle: (c: string, force?: boolean) => {
          if (force === undefined) {
            if (set.has(c)) { set.delete(c); return false; }
            set.add(c); return true;
          }
          if (force) set.add(c); else set.delete(c);
          return force;
        },
        contains: (c: string) => set.has(c),
      };
    };

    type MockEl = {
      tagName: string;
      id: string;
      className: string;
      classList: ReturnType<typeof makeClassList>;
      style: Record<string, string>;
      attributes: Map<string, string>;
      children: MockEl[];
      textContent: string;
      innerHTML: string;
      hidden: boolean;
      setAttribute: (k: string, v: string) => void;
      getAttribute: (k: string) => string | null;
      hasAttribute: (k: string) => boolean;
      removeAttribute: (k: string) => void;
      appendChild: (child: MockEl) => MockEl;
      querySelector: (sel: string) => MockEl | null;
      querySelectorAll: () => MockEl[];
      closest: () => null;
      matches: () => boolean;
    };
    const elements = new Map<string, MockEl>();
    const makeEl = (tag: string): MockEl => {
      const el: MockEl = {
        tagName: tag.toUpperCase(),
        id: "",
        className: "",
        classList: makeClassList(),
        style: {},
        attributes: new Map<string, string>(),
        children: [],
        textContent: "",
        innerHTML: "",
        hidden: false,
        setAttribute(k: string, v: string) {
          this.attributes.set(k, v);
          if (k === "id") { this.id = v; elements.set(v, this); }
        },
        getAttribute(k: string) { return this.attributes.get(k) ?? null; },
        hasAttribute(k: string) { return this.attributes.has(k); },
        removeAttribute(k: string) { this.attributes.delete(k); },
        appendChild(child: MockEl) {
          this.children.push(child);
          if (child.id) elements.set(String(child.id), child);
          return child;
        },
        querySelector(sel: string) {
          if (sel === ".icart-drawer") {
            let drw = this.children.find((c) => c.className === "icart-drawer");
            if (!drw && this.innerHTML.includes('class="icart-drawer"')) {
              drw = makeEl("div");
              drw.className = "icart-drawer";
              this.children.push(drw);
            }
            return drw ?? null;
          }
          return null;
        },
        querySelectorAll() { return []; },
        closest() { return null; },
        matches() { return false; },
      };
      return el;
    };

    let showUpsells = true;
    const makeBoot = () =>
      JSON.stringify({
        shopCurrency: "USD",
        cartCurrency: "INR",
        probeConverted: "8,000.00",
        moneyFormat: "₹{{amount}}",
        locale: "en-IN",
        interceptCartIcon: true,
        showUpsells,
        config: {
          slideDrawer: {
            id: "s1",
            cartMode: "SLIDE_DRAWER",
            design: {},
            widgets: [
              { id: "w-hd", widgetType: "HEADER", enabled: true, position: 0, config: { heading: "Your Shopping Cart", showItemCount: true } },
              { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 1, config: {} },
              { id: "w-up", widgetType: "PRODUCT_UPSELL", enabled: true, position: 2, config: { heading: "You May Also Like", layout: "carousel", hideIfInCart: true, maxItemsToShow: 4, products: [] } },
            ],
          },
        },
      });

    elements.set("icart-storefront-data", {
      ...makeEl("script"),
      id: "icart-storefront-data",
      get textContent() { return makeBoot(); },
    });

    const fetchedUrls: string[] = [];
    const fetchMock = async (url: string) => {
      fetchedUrls.push(url);
      if (url.includes("/cart.js")) {
        return {
          ok: true,
          json: async () => ({
            currency: "INR",
            item_count: 1,
            total_price: 500000,
            original_total_price: 500000,
            items: [{ key: "k1", product_id: 101, variant_id: 1001, product_title: "Black Leather Bag", variant_title: "XS / Black", price: 500000, original_line_price: 500000, final_line_price: 500000, quantity: 1 }],
          }),
        };
      }
      if (url.includes("/recommendations/products.json")) {
        return {
          ok: true,
          json: async () => ({
            products: [
              { id: 101, title: "Black Leather Bag", handle: "black-leather-bag", price: 500000, available: true, featured_image: "https://cdn.example/bag.jpg", variants: [{ id: 1001, title: "XS / Black", price: 500000, available: true }] },
              { id: 202, title: "Matching Belt", handle: "matching-belt", price: 249900, available: true, featured_image: "https://cdn.example/belt.jpg", variants: [{ id: 2002, title: "M / Black", price: 249900, available: true }] },
              { id: 303, title: "Silk Scarf", handle: "silk-scarf", price: 199900, available: true, featured_image: "https://cdn.example/scarf.jpg", variants: [{ id: 3003, title: "Default Title", price: 199900, available: true }] },
            ],
          }),
        };
      }
      return { ok: false, json: async () => null };
    };

    const docEl = makeEl("html");
    const bodyEl = makeEl("body");
    const headEl = makeEl("head");
    const sandbox: Record<string, unknown> = {
      window: {},
      document: {
        readyState: "complete",
        documentElement: docEl,
        body: bodyEl,
        head: headEl,
        visibilityState: "visible",
        getElementById: (id: string) => elements.get(id) ?? null,
        querySelector: (sel: string) => (sel === '[data-icart-section-data="true"]' ? elements.get("icart-storefront-data") ?? null : null),
        querySelectorAll: (sel: string) => {
          if (sel === "#icart-root .icart-drawer, .icart-full-surface") {
            const drw = elements.get("icart-root")?.querySelector(".icart-drawer");
            return drw ? [drw] : [];
          }
          return [];
        },
        createElement: (tag: string) => makeEl(tag),
        addEventListener: () => {},
        dispatchEvent: () => true,
      },
      navigator: { language: "en-IN" },
      fetch: fetchMock,
      Intl,
      URL,
      Shopify: { routes: { root: "/" } },
      Element: class {},
      HTMLFormElement: class {},
      addEventListener: () => {},
      setTimeout,
      clearTimeout,
      setInterval: () => 1,
      clearInterval: () => {},
      requestAnimationFrame: (fn: () => void) => { fn(); return 1; },
    };
    sandbox.window = sandbox;
    vm.runInNewContext(sharedCode, sandbox);
    vm.runInNewContext(widgetsCode, sandbox);
    vm.runInNewContext(coreCode, sandbox);

    // Wait for async /cart.js and /recommendations/products.json fetches to settle
    await new Promise((r) => setTimeout(r, 40));

    expect(fetchedUrls.some((u) => u.includes("/recommendations/products.json?product_id=101&limit=5&intent=related"))).toBe(true);
    const drwHtml = String(elements.get("icart-root")?.querySelector(".icart-drawer")?.innerHTML ?? "");
    expect(drwHtml).toContain("You May Also Like");
    expect(drwHtml).toContain("Matching Belt");
    expect(drwHtml).toContain("Silk Scarf");
    // Should exclude item already in cart (id 101)
    expect(drwHtml).not.toContain('data-icart-upsell-prod="gid://shopify/Product/101"');
    // Should NOT double-convert native currency price (249900 -> 2,499.00)
    expect(drwHtml).toContain("2,499.00");

    // Hiding You May Also Like via theme block setting hides the section
    showUpsells = false;
    (sandbox.window as { __icartReinit: () => boolean }).__icartReinit();
    await new Promise((r) => setTimeout(r, 40));
    const hiddenDrwHtml = String(elements.get("icart-root")?.querySelector(".icart-drawer")?.innerHTML ?? "");
    expect(hiddenDrwHtml).not.toContain("You May Also Like");
  });

  it("supports full admin Empty Cart management (custom icon, colors, copy, perks) and fixed style/toggle validations", async () => {
    const ciFd = new FormData();
    ciFd.set("title", "Cart Items");
    ciFd.set("enabled", "on");
    ciFd.set("hasEmptyCartFields", "1");
    ciFd.set("emptyCartIcon", "gift");
    ciFd.set("emptyCartIconColor", "#AA1122");
    ciFd.set("emptyCartIconBgColor", "#FDEEEF");
    ciFd.set("emptyCartBadgeBgColor", "#FFF8F8");
    ciFd.set("emptyCartText", "Bag is waiting");
    ciFd.set("emptyCartSubtext", "Pick a gift to get started.");
    ciFd.set("showEmptyCta", "on");
    ciFd.set("emptyCartCta", "Explore Gifts");
    ciFd.set("emptyCartCtaAction", "link");
    ciFd.set("emptyCartCtaUrl", "/collections/gifts");
    ciFd.set("emptyCartCtaBgColor", "#AA1122");
    ciFd.set("emptyCartCtaTextColor", "#FFFFFF");
    ciFd.set("emptyCartCtaBorderColor", "#112233");
    ciFd.set("emptyCartCtaRadiusPx", "14");
    ciFd.set("showEmptyOrbitalDecor", "on");
    ciFd.set("showEmptyCartBanner", "on");
    ciFd.set("emptyCartBannerText", "CUSTOM EMPTY BANNER");
    ciFd.set("showEmptyPerks", "on");
    ciFd.set("emptyPerksHeading", "VIP PERKS");

    const parsedCi = parseWidgetUpdateInput("CART_ITEMS", ciFd);
    expect(parsedCi.ok).toBe(true);
    if (!parsedCi.ok) return;
    expect(parsedCi.data.configJson.emptyCartIcon).toBe("gift");
    expect(parsedCi.data.configJson.emptyCartBannerText).toBe("CUSTOM EMPTY BANNER");
    expect(parsedCi.data.configJson.emptyPerksHeading).toBe("VIP PERKS");

    const tbFd = new FormData();
    tbFd.set("title", "Trust Badges");
    tbFd.set("enabled", "on");
    tbFd.set("hasTrustBarField", "1");
    tbFd.set("hasPaymentGatewaysField", "1");
    const parsedTb = parseWidgetUpdateInput("TRUST_BADGES", tbFd);
    expect(parsedTb.ok).toBe(true);
    if (parsedTb.ok) {
      expect(parsedTb.data.configJson.paymentGateways).toEqual([]);
    }

    const cbFd = new FormData();
    cbFd.set("title", "Checkout");
    cbFd.set("enabled", "on");
    cbFd.set("hasShowContinueShoppingField", "1");
    cbFd.set("checkoutText", "Pay Now");
    const parsedCb = parseWidgetUpdateInput("CHECKOUT_BUTTON", cbFd);
    expect(parsedCb.ok).toBe(true);
    if (parsedCb.ok) {
      expect(parsedCb.data.configJson.showContinueShopping).toBe(false);
    }

    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");
    const sharedCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-shared.js"), "utf8");
    const widgetsCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-widgets.js"), "utf8");
    const sandbox: Record<string, unknown> = {
      window: {},
      document: { documentElement: { lang: "en-US" } },
      navigator: { language: "en-US" },
      Intl,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(sharedCode, sandbox);
    vm.runInNewContext(widgetsCode, sandbox);

    const H = (sandbox.window as Record<string, unknown>).__icartH as {
      moneyFmt: (b: unknown, c: number, cart?: unknown) => string;
      evalProgress: (b: unknown, cart: unknown, pb: unknown) => unknown;
    };
    const renderHtml = (sandbox.window as Record<string, unknown>).__icartRenderHtml as (t: unknown, f: boolean, s: unknown) => string;
    const boot = { shopCurrency: "USD", cartCurrency: "USD", moneyFormat: "${{amount}}", locale: "en-US" };
    const cart = { currency: "USD", item_count: 0, total_price: 0, original_total_price: 0, items: [] };
    const pbEv = H.evalProgress(boot, cart, { tiers: [{ id: "t1", title: "Free Shipping", rewardType: "FREE_SHIPPING", thresholdType: "SUBTOTAL", thresholdValue: 5000, discountValue: 0 }] });

    const html = renderHtml(
      {
        design: {},
        widgets: [
          { id: "w-hd", widgetType: "HEADER", enabled: true, position: 0, config: { heading: "Your Shopping Cart", showItemCount: true } },
          { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 1, config: parsedCi.data.configJson },
        ],
      },
      false,
      { cart, cartLoading: false, pbEv, code: "", discOpen: false, terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, cart), timerStr: () => "10:00", fx: 1, trig: [], upIdx: 0, upOpen: true },
    );

    expect(html).toContain("CUSTOM EMPTY BANNER");
    expect(html).toContain("Bag is waiting");
    expect(html).toContain("Pick a gift to get started.");
    expect(html).toContain("Explore Gifts");
    expect(html).toContain('href="/collections/gifts"');
    expect(html).toContain("VIP PERKS");
    expect(html).toContain("background:#AA1122");
    expect(html).toContain("border:1.5px solid #112233");
    expect(html).toContain("border-radius:14px");

    // Mobile drawer position: defaults to "drawer", supports "bottom" sheet
    expect(parseCartDesign({}).mobileDrawerPosition).toBe("drawer");
    const dFd = new FormData();
    dFd.set("mobileDrawerPosition", "bottom");
    const parsedDesign = parseCartDesignInput(dFd);
    expect(parsedDesign.ok).toBe(true);
    if (parsedDesign.ok) {
      expect(parsedDesign.data.mobileDrawerPosition).toBe("bottom");
    }
    const minCss = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-storefront.css"), "utf8");
    expect(minCss).toContain(".icart-drawer.is-mbottom:not(.is-popup)");
  });

  it("renders redesigned timer, priority handling switch, 3-column trust card, and EXPRESS CHECKOUT real payment cards", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const vm = await import("node:vm");
    const sharedCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-shared.js"), "utf8");
    const widgetsCode = fs.readFileSync(path.resolve(process.cwd(), "extensions/configurator-theme/assets/icart-widgets.js"), "utf8");
    const sandbox: Record<string, unknown> = {
      window: {},
      document: { documentElement: { lang: "en-US" } },
      navigator: { language: "en-US" },
      sessionStorage: { getItem: () => null, setItem: () => {} },
      Intl,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(sharedCode, sandbox);
    vm.runInNewContext(widgetsCode, sandbox);

    const H = (sandbox.window as Record<string, unknown>).__icartH as {
      moneyFmt: (b: unknown, c: number, cart?: unknown) => string;
      evalProgress: (b: unknown, cart: unknown, pb: unknown) => unknown;
    };
    const renderHtml = (sandbox.window as Record<string, unknown>).__icartRenderHtml as (t: unknown, f: boolean, s: unknown) => string;
    const boot = { shopCurrency: "USD", cartCurrency: "USD", moneyFormat: "${{amount}}", locale: "en-US" };
    const cart = {
      currency: "USD",
      item_count: 1,
      total_price: 3000,
      original_total_price: 3000,
      items: [{ id: 1, quantity: 1, price: 3000, original_line_price: 3000, final_line_price: 3000, title: "Black Leather Bag" }],
    };
    const pbEv = H.evalProgress(boot, cart, { tiers: [{ id: "t1", title: "Free Shipping", rewardType: "FREE_SHIPPING", thresholdType: "SUBTOTAL", thresholdValue: 5000, discountValue: 0 }] });

    const html = renderHtml(
      {
        design: {},
        widgets: [
          { id: "w-hd", widgetType: "HEADER", enabled: true, position: 0, config: { heading: "Your Shopping Cart", showItemCount: true } },
          { id: "w-tm", widgetType: "COUNTDOWN_TIMER", enabled: true, position: 1, config: { minutes: 9, messageTemplate: "Your cart is reserved for {{time}}" } },
          { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 2, config: {} },
          { id: "w-ad", widgetType: "CHECKOUT_ADDONS", enabled: true, position: 3, config: { enableProductAddon: true, productAddonTitle: "Priority Handling", productAddonPriceCents: 499 } },
          { id: "w-tb", widgetType: "TRUST_BADGES", enabled: true, position: 4, config: { showTrustBar: true, showPaymentIcons: true, paymentGateways: ["Apple Pay", "Google Pay", "Shop Pay", "Visa"] } },
          { id: "w-co", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 5, config: { checkoutText: "Checkout" } },
        ],
      },
      false,
      { cart, cartLoading: false, pbEv, code: "", discOpen: false, terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, cart), timerStr: () => "08:59", fx: 1, trig: [], upIdx: 0, upOpen: true },
    );

    expect(html).toContain("Your cart is reserved for");
    expect(html).toContain('class="ic-tm-pill"');
    expect(html).toContain("08:59");
    expect(html).toContain('class="ic-tm-bar"');
    expect(html).toContain("Priority Handling");
    expect(html).toContain("+$4.99");
    expect(html).toContain("Expedited dispatch &amp; insured care");
    expect(html).toContain('class="ic-sw-inp" data-icart-addon="1"');
    expect(html).toContain('class="ic-tb-card"');
    expect(html).toContain("Free Shipping");
    expect(html).toContain("Orders $50+");
    expect(html).toContain("Easy Returns");
    expect(html).toContain("Hassle-free support");
    expect(html).toContain("Secure Checkout");
    expect(html).toContain("Protected checkout");
    expect(html).toContain("EXPRESS CHECKOUT");
    expect(html).toContain('aria-label="Apple Pay"');
    expect(html).toContain('aria-label="Google Pay"');
    expect(html).toContain('aria-label="Shop Pay"');
    expect(html).toContain('aria-label="Visa"');
    expect(html).toContain("VISA");

    const reordered = renderHtml({
      design: { drawerWidgetOrder: ["TRUST_BADGES", "COUNTDOWN_TIMER", "CART_ITEMS"] },
      widgets: [
        { id: "items", widgetType: "CART_ITEMS", enabled: true, position: 2, config: {} },
        { id: "timer", widgetType: "COUNTDOWN_TIMER", enabled: true, position: 1, config: { position: "after_products", messageTemplate: "Reordered timer {{time}}" } },
        { id: "trust", widgetType: "TRUST_BADGES", enabled: true, position: 0, config: { showTrustBar: true, showPaymentIcons: true } },
        { id: "checkout", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 5, config: {} },
      ],
    }, false, {
      cart, cartLoading: false, pbEv, code: "", terms: false, sel: {}, cmp: {},
      acceptedPayments: ["shopify_pay", "visa"],
      money: (c: number) => H.moneyFmt(boot, c, cart), timerStr: () => "08:59", fx: 1, trig: [],
    });
    const blocks = ["ic-tb-card", "Reordered timer", "Black Leather Bag", "EXPRESS CHECKOUT"];
    const offsets = blocks.map((part) => reordered.indexOf(part));
    expect(offsets.every((offset) => offset >= 0)).toBe(true);
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
    expect(reordered.match(/Reordered timer/g)).toHaveLength(1);

    // Priority Handling toggled ON without real variant yet (optimistic/fallback): updates Subtotal to $34.99 and excludes from items list
    const addonCart = {
      ...cart,
      attributes: { _icart_addon: "yes" },
    };
    const addonHtml = renderHtml(
      {
        design: {},
        widgets: [
          { id: "w-hd", widgetType: "HEADER", enabled: true, position: 0, config: { heading: "Your Shopping Cart", showItemCount: true } },
          { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 1, config: {} },
          { id: "w-ad", widgetType: "CHECKOUT_ADDONS", enabled: true, position: 2, config: { enableProductAddon: true, productAddonTitle: "Priority Handling", productAddonPriceCents: 499 } },
          { id: "w-co", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 3, config: { checkoutText: "Checkout" } },
        ],
      },
      false,
      { cart: addonCart, cartLoading: false, pbEv, code: "", discOpen: false, terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, addonCart), timerStr: () => "08:59", fx: 1, trig: [], upIdx: 0, upOpen: true },
    );
    expect(addonHtml).toContain("+$4.99");
    expect(addonHtml).toContain("$34.99");
    expect(addonHtml).toContain("1 item");

    // Priority Handling as real synced Shopify line item: no double-counting ($34.99), hidden from .ic-items cards, keeps header count at 1
    const realAddonCart = {
      currency: "USD",
      item_count: 2,
      total_price: 3499,
      original_total_price: 3499,
      attributes: { _icart_addon: "yes" },
      items: [
        { id: 1, key: "k1", variant_id: 1, quantity: 1, price: 3000, original_line_price: 3000, final_line_price: 3000, product_title: "Black Leather Bag", title: "Black Leather Bag" },
        { id: 99, key: "k99", variant_id: 99901, quantity: 1, price: 499, original_line_price: 499, final_line_price: 499, product_title: "Priority Handling", title: "Priority Handling", properties: { _icart_addon: "true" } },
      ],
    };
    const realAddonHtml = renderHtml(
      {
        design: {},
        widgets: [
          { id: "w-hd", widgetType: "HEADER", enabled: true, position: 0, config: { heading: "Your Shopping Cart", showItemCount: true } },
          { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 1, config: {} },
          { id: "w-ad", widgetType: "CHECKOUT_ADDONS", enabled: true, position: 2, config: { enableProductAddon: true, productAddonTitle: "Priority Handling", productAddonPriceCents: 499, productAddonVariantId: "gid://shopify/ProductVariant/99901" } },
          { id: "w-co", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 3, config: { checkoutText: "Checkout" } },
        ],
      },
      false,
      { cart: realAddonCart, cartLoading: false, pbEv, code: "", discOpen: false, terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, realAddonCart), timerStr: () => "08:59", fx: 1, trig: [], upIdx: 0, upOpen: true },
    );
    expect(realAddonHtml).toContain('<span class="ic-hd-cnt is-pill">1</span>');
    expect(realAddonHtml).toContain('<span class="ic-items-cnt">1 item</span>');
    expect(realAddonHtml).toContain("$34.99");
    expect(realAddonHtml).not.toContain('data-icart-key="k99"');

    // Upsell accordion CSS & nav arrow classes for collapsed down-arrow behavior
    expect(html).not.toContain("ic-up-arr is-prev");
    const upHtml = renderHtml(
      {
        design: {},
        widgets: [
          {
            id: "w-up",
            widgetType: "PRODUCT_UPSELL",
            enabled: true,
            position: 1,
            config: {
              heading: "You May Also Like",
              layout: "carousel",
              products: [
                { shopifyProductId: "gid://shopify/Product/201", title: "Item A", priceCents: 1000, variants: [{ id: "gid://shopify/ProductVariant/301", title: "Default Title", priceCents: 1000, availableForSale: true }] },
                { shopifyProductId: "gid://shopify/Product/202", title: "Item B", priceCents: 2000, variants: [{ id: "gid://shopify/ProductVariant/302", title: "Default Title", priceCents: 2000, availableForSale: true }] },
              ],
            },
          },
        ],
      },
      false,
      { cart, cartLoading: false, pbEv, code: "", discOpen: false, terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, cart), timerStr: () => "08:59", fx: 1, trig: [], upIdx: 0, upOpen: false },
    );
    expect(upHtml).toContain("ic-up-arr is-prev");
    expect(upHtml).toContain("ic-up-arr is-next");
    expect(upHtml).toContain('<div class="ic-up">');

    // Admin validation and storefront defaultOpen for PRODUCT_UPSELL & DISCOUNT_BOX accordions
    const upDefFd = new FormData();
    upDefFd.set("title", "You May Also Like");
    upDefFd.set("enabled", "on");
    upDefFd.set("defaultOpen", "false");
    const parsedUp = parseWidgetUpdateInput("PRODUCT_UPSELL", upDefFd);
    expect(parsedUp.ok).toBe(true);
    if (parsedUp.ok) expect(parsedUp.data.configJson.defaultOpen).toBe(false);

    const dbDefFd = new FormData();
    dbDefFd.set("title", "Discount Codes");
    dbDefFd.set("enabled", "on");
    dbDefFd.set("defaultOpen", "true");
    const parsedDb = parseWidgetUpdateInput("DISCOUNT_BOX", dbDefFd);
    expect(parsedDb.ok).toBe(true);
    if (parsedDb.ok) expect(parsedDb.data.configJson.defaultOpen).toBe(true);

    const defAccordionHtml = renderHtml(
      {
        design: {},
        widgets: [
          {
            id: "w-up",
            widgetType: "PRODUCT_UPSELL",
            enabled: true,
            position: 1,
            config: {
              ...(parsedUp.ok ? parsedUp.data.configJson : {}),
              products: [
                { shopifyProductId: "gid://shopify/Product/201", title: "Item A", priceCents: 1000, variants: [{ id: "gid://shopify/ProductVariant/301", title: "Default Title", priceCents: 1000, availableForSale: true }] },
              ],
            },
          },
          {
            id: "w-db",
            widgetType: "DISCOUNT_BOX",
            enabled: true,
            position: 2,
            config: parsedDb.ok ? parsedDb.data.configJson : {},
          },
        ],
      },
      false,
      { cart, cartLoading: false, pbEv, code: "", discOpen: null, terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, cart), timerStr: () => "08:59", fx: 1, trig: [], upIdx: 0, upOpen: null },
    );
    expect(defAccordionHtml).toContain('<div class="ic-up">');
    expect(defAccordionHtml).not.toContain('<div class="ic-up is-open">');
    expect(defAccordionHtml).toContain('<div class="icart-w-discount is-open">');

    // Celebration __icartParty mounts stars & hearts on parent overlay (survives drw.innerHTML resets)
    const partyStore: Record<string, string> = {};
    const partySandbox: Record<string, unknown> = {
      window: {},
      document: {
        documentElement: { lang: "en-US" },
        createElement: () => {
          const el: Record<string, unknown> = {
            children: [] as unknown[],
            className: "",
            style: { cssText: "" },
            innerHTML: "",
            setAttribute: () => {},
            appendChild(c: unknown) { (this.children as unknown[]).push(c); },
            animate: () => {},
            remove: () => {},
            querySelector: () => null,
          };
          return el;
        },
      },
      navigator: { language: "en-US" },
      getComputedStyle: () => ({ position: "static" }),
      sessionStorage: {
        getItem: (k: string) => partyStore[k] ?? null,
        setItem: (k: string, v: string) => { partyStore[k] = v; },
      },
      setTimeout,
      Intl,
    };
    partySandbox.window = partySandbox;
    vm.runInNewContext(sharedCode, partySandbox);
    const parentEl: Record<string, unknown> = {
      children: [] as unknown[],
      style: {},
      appendChild(c: unknown) { (this.children as unknown[]).push(c); },
      querySelector: () => null,
    };
    const drwEl = {
      parentElement: parentEl,
      animate: () => {},
      querySelector: () => null,
    };
    const partyFn = (partySandbox.window as { __icartParty: (ev: unknown, host: unknown) => void }).__icartParty;
    partyFn({ unlocked: [{ id: "tier-shipping" }] }, drwEl);
    expect((parentEl.children as unknown[]).length).toBe(1);
    const layer = (parentEl.children as Array<{ children: Array<{ innerHTML: string }> }>)[0];
    expect(layer.children.length).toBe(48);
    expect(layer.children.some((c) => c.innerHTML.includes("M12 2l2.9 6.26"))).toBe(true); // star
    expect(layer.children.some((c) => c.innerHTML.includes("M12 21.35"))).toBe(true); // heart

    // EXPRESS CHECKOUT payment marquee when > 4 icons + admin autoplay settings
    const mqFd = new FormData();
    mqFd.set("title", "Trust Badges");
    mqFd.set("enabled", "on");
    mqFd.set("hasTrustBarField", "1");
    mqFd.set("hasPaymentGatewaysField", "1");
    mqFd.set("showPaymentIcons", "on");
    for (const gw of ["Meta Pay", "Amazon Pay", "Apple Pay", "PayPal", "Shop Pay", "Google Pay"]) {
      mqFd.append("paymentGateways", gw);
    }
    mqFd.set("hasPaymentMarqueeField", "1");
    mqFd.set("autoplayPaymentSlider", "on");
    mqFd.set("paymentMarqueeMode", "auto");
    mqFd.set("paymentMarqueeSpeedSec", "12");
    const parsedMq = parseWidgetUpdateInput("TRUST_BADGES", mqFd);
    expect(parsedMq.ok).toBe(true);
    if (!parsedMq.ok) return;
    expect(parsedMq.data.configJson.autoplayPaymentSlider).toBe(true);
    expect(parsedMq.data.configJson.paymentMarqueeMode).toBe("auto");
    expect(parsedMq.data.configJson.paymentMarqueeSpeedSec).toBe(12);

    const mqHtml = renderHtml(
      {
        design: {},
        widgets: [
          { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 1, config: {} },
          { id: "w-tb", widgetType: "TRUST_BADGES", enabled: true, position: 2, config: parsedMq.data.configJson },
        ],
      },
      false,
      { cart, cartLoading: false, pbEv, code: "", discOpen: null, terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, cart), timerStr: () => "08:59", fx: 1, trig: [], upIdx: 0, upOpen: null },
    );
    expect(mqHtml).toContain('class="ic-pp-mq" style="--ic-mq-dur:12s"');
    expect(mqHtml).toContain('class="ic-pp-track"');
    expect(mqHtml).toContain('class="ic-pp-grp" aria-hidden="true"');

    // Disabling autoplay falls back to static grid even with 6 icons
    const noMqHtml = renderHtml(
      {
        design: {},
        widgets: [
          { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 1, config: {} },
          { id: "w-tb", widgetType: "TRUST_BADGES", enabled: true, position: 2, config: { ...parsedMq.data.configJson, autoplayPaymentSlider: false } },
        ],
      },
      false,
      { cart, cartLoading: false, pbEv, code: "", discOpen: null, terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, cart), timerStr: () => "08:59", fx: 1, trig: [], upIdx: 0, upOpen: null },
    );
    expect(noMqHtml).not.toContain('class="ic-pp-mq"');
    expect(noMqHtml).toContain('<div class="ic-pp">');

    // Custom PRODUCT_UPSELL heading, sourceMode (related vs manual), and Empty Cart display
    const relFd = new FormData();
    relFd.set("title", "You May Also Like");
    relFd.set("enabled", "on");
    relFd.set("heading", "Frequently Bought Together");
    relFd.set("sourceMode", "related");
    relFd.set("showInEmptyCart", "on"); // must be forced false when sourceMode is related
    const parsedRel = parseWidgetUpdateInput("PRODUCT_UPSELL", relFd);
    expect(parsedRel.ok).toBe(true);
    if (!parsedRel.ok) return;
    expect(parsedRel.data.configJson.heading).toBe("Frequently Bought Together");
    expect(parsedRel.data.configJson.sourceMode).toBe("related");
    expect(parsedRel.data.configJson.showInEmptyCart).toBe(false);

    const manFd = new FormData();
    manFd.set("title", "You May Also Like");
    manFd.set("enabled", "on");
    manFd.set("heading", "Store Favorites");
    manFd.set("sourceMode", "manual");
    manFd.set("showInEmptyCart", "on");
    manFd.set(
      "productsJson",
      JSON.stringify([
        {
          shopifyProductId: "gid://shopify/Product/901",
          title: "Manual Pick One",
          handle: "manual-pick-one",
          priceCents: 1500,
          variants: [{ id: "gid://shopify/ProductVariant/9001", title: "Default Title", priceCents: 1500, availableForSale: true }],
        },
      ]),
    );
    const parsedMan = parseWidgetUpdateInput("PRODUCT_UPSELL", manFd);
    expect(parsedMan.ok).toBe(true);
    if (!parsedMan.ok) return;
    expect(parsedMan.data.configJson.heading).toBe("Store Favorites");
    expect(parsedMan.data.configJson.sourceMode).toBe("manual");
    expect(parsedMan.data.configJson.showInEmptyCart).toBe(true);

    // Populated cart with manual source renders custom heading & selected products (ignoring recs)
    const manPopHtml = renderHtml(
      {
        design: {},
        widgets: [
          { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 1, config: {} },
          { id: "w-up", widgetType: "PRODUCT_UPSELL", enabled: true, position: 2, config: parsedMan.data.configJson },
        ],
      },
      false,
      {
        cart,
        cartLoading: false,
        pbEv: null,
        code: "",
        discOpen: false,
        terms: false,
        sel: {},
        cmp: {},
        money: (c: number) => H.moneyFmt(boot, c, cart),
        timerStr: () => "10:00",
        fx: 1,
        trig: [],
        upIdx: 0,
        upOpen: true,
        recs: [{ shopifyProductId: "gid://shopify/Product/888", title: "Auto Related Should Skip", priceCents: 900, variants: [{ id: "gid://shopify/ProductVariant/8881", title: "Default Title", priceCents: 900, availableForSale: true }] }],
      },
    );
    expect(manPopHtml).toContain(">Store Favorites</h4>");
    expect(manPopHtml).toContain("Manual Pick One");
    expect(manPopHtml).not.toContain("Auto Related Should Skip");

    // Empty cart shows manual products when showInEmptyCart=true, hides when false or when sourceMode=related
    const emptyCartObj = { currency: "USD", item_count: 0, total_price: 0, original_total_price: 0, items: [] };
    const manEmptyOnHtml = renderHtml(
      {
        design: {},
        widgets: [
          { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 1, config: {} },
          { id: "w-up", widgetType: "PRODUCT_UPSELL", enabled: true, position: 2, config: parsedMan.data.configJson },
        ],
      },
      false,
      { cart: emptyCartObj, cartLoading: false, pbEv: null, code: "", discOpen: false, terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, emptyCartObj), timerStr: () => "10:00", fx: 1, trig: [], upIdx: 0, upOpen: true },
    );
    expect(manEmptyOnHtml).toContain(">Store Favorites</h4>");
    expect(manEmptyOnHtml).toContain("Manual Pick One");

    const manEmptyOffHtml = renderHtml(
      {
        design: {},
        widgets: [
          { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 1, config: {} },
          { id: "w-up", widgetType: "PRODUCT_UPSELL", enabled: true, position: 2, config: { ...parsedMan.data.configJson, showInEmptyCart: false } },
        ],
      },
      false,
      { cart: emptyCartObj, cartLoading: false, pbEv: null, code: "", discOpen: false, terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, emptyCartObj), timerStr: () => "10:00", fx: 1, trig: [], upIdx: 0, upOpen: true },
    );
    expect(manEmptyOffHtml).not.toContain("Manual Pick One");

    const relEmptyHtml = renderHtml(
      {
        design: {},
        widgets: [
          { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 1, config: {} },
          { id: "w-up", widgetType: "PRODUCT_UPSELL", enabled: true, position: 2, config: { ...parsedRel.data.configJson, showInEmptyCart: true, products: [{ shopifyProductId: "gid://shopify/Product/901", title: "Should Never Show Related Empty", priceCents: 1500, variants: [] }] } },
        ],
      },
      false,
      { cart: emptyCartObj, cartLoading: false, pbEv: null, code: "", discOpen: false, terms: false, sel: {}, cmp: {}, money: (c: number) => H.moneyFmt(boot, c, emptyCartObj), timerStr: () => "10:00", fx: 1, trig: [], upIdx: 0, upOpen: true, recs: [{ shopifyProductId: "gid://shopify/Product/777", title: "Related Empty Hidden", priceCents: 1200, variants: [] }] },
    );
    expect(relEmptyHtml).not.toContain("Frequently Bought Together");
    expect(relEmptyHtml).not.toContain("Related Empty Hidden");
  });

  it("checks live (MAIN) theme app embed status with comment stripping and builds Customizer deep link", async () => {
    const {
      stripJsonComments,
      parseThemeEmbedFromSettingsJson,
      buildThemeEmbedDeepLink,
      fetchLiveThemeEmbedStatus,
    } = await import("../../app/modules/icart/theme-embed.server");

    // Deep link targets live theme App embeds directly with activateAppId
    const deepUrl = buildThemeEmbedDeepLink("mihir-store.myshopify.com", "6d609a7c1fe948222604f50c01f5a055");
    expect(deepUrl).toBe(
      "https://mihir-store.myshopify.com/admin/themes/current/editor?context=apps&template=index&activateAppId=6d609a7c1fe948222604f50c01f5a055%2Ficart-embed",
    );

    // Strips Shopify header comment cleanly without breaking URLs inside JSON strings
    const rawSettingsOn = `/*
 * ------------------------------------------------------------
 * IMPORTANT: The contents of this file are auto-generated.
 * ------------------------------------------------------------
 */
{
  "current": {
    "blocks": {
      "999999": {
        "type": "shopify://apps/cartzen/blocks/icart-embed/d9708364",
        "disabled": false,
        "settings": { "enable_icart": true }
      }
    }
  }
}`;
    expect(stripJsonComments(rawSettingsOn)).toContain('"shopify://apps/cartzen/blocks/icart-embed/d9708364"');
    expect(parseThemeEmbedFromSettingsJson(rawSettingsOn).enabled).toBe(true);

    // Disabled in live theme -> returns enabled=false
    const rawSettingsOff = JSON.stringify({
      current: {
        blocks: {
          "999999": {
            type: "shopify://apps/cartzen/blocks/icart-embed/d9708364",
            disabled: true,
            settings: { enable_icart: true },
          },
        },
      },
    });
    expect(parseThemeEmbedFromSettingsJson(rawSettingsOff).enabled).toBe(false);

    // Missing block (first install) -> returns enabled=false
    expect(parseThemeEmbedFromSettingsJson(JSON.stringify({ current: { blocks: {} } })).enabled).toBe(false);

    // fetchLiveThemeEmbedStatus queries MAIN theme & detects live on/off and missing_scope
    const makeFakeAdmin = (jsonPayload: unknown) => ({
      graphql: async () => ({
        json: async () => jsonPayload,
      }) as Response,
    });

    const offRes = await fetchLiveThemeEmbedStatus(
      makeFakeAdmin({
        data: {
          themes: {
            nodes: [
              {
                id: "gid://shopify/OnlineStoreTheme/123",
                name: "Dawn",
                role: "MAIN",
                files: { nodes: [{ filename: "config/settings_data.json", body: { content: rawSettingsOff } }] },
              },
            ],
          },
        },
      }),
      "mihir-store.myshopify.com",
      "6d609a7c1fe948222604f50c01f5a055",
    );
    expect(offRes.status).toBe("disabled");
    expect(offRes.enabled).toBe(false);
    expect(offRes.themeName).toBe("Dawn");

    const onRes = await fetchLiveThemeEmbedStatus(
      makeFakeAdmin({
        data: {
          themes: {
            nodes: [
              {
                id: "gid://shopify/OnlineStoreTheme/123",
                name: "Dawn",
                role: "MAIN",
                files: { nodes: [{ filename: "config/settings_data.json", body: { content: rawSettingsOn } }] },
              },
            ],
          },
        },
      }),
      "mihir-store.myshopify.com",
      "6d609a7c1fe948222604f50c01f5a055",
    );
    expect(onRes.status).toBe("enabled");
    expect(onRes.enabled).toBe(true);

    const scopeRes = await fetchLiveThemeEmbedStatus(
      makeFakeAdmin({
        errors: [{ message: "Access denied for themes field. Required access: `read_themes` access scope." }],
      }),
      "mihir-store.myshopify.com",
      "6d609a7c1fe948222604f50c01f5a055",
    );
    expect(scopeRes.status).toBe("missing_scope");
    expect(scopeRes.enabled).toBe(false);
  });

  it("evaluates promo CODE shortfalls, unlocks, AUTOMATIC rules, and avoids double discounting", () => {
    const codeRule: StoreTriggeredDiscount = {
      id: "d-welcome10",
      title: "WELCOME10 · 30$ CART DRAWER",
      code: "WELCOME10",
      status: "ACTIVE",
      applicationMethod: "CODE",
      triggerMinCents: 3000,
      rewardType: "PERCENTAGE",
      rewardValue: 10,
      giftProductId: null,
      giftTitle: null,
      shopifyDiscountId: null,
    };
    const autoRule: StoreTriggeredDiscount = {
      id: "d-auto5",
      title: "AUTO5",
      code: "AUTO5",
      status: "ACTIVE",
      applicationMethod: "AUTOMATIC",
      triggerMinCents: 5000,
      rewardType: "FIXED_AMOUNT",
      rewardValue: 500,
      giftProductId: null,
      giftTitle: null,
      shopifyDiscountId: null,
    };
    const legacyGiftRule: StoreTriggeredDiscount = {
      id: "d-gift",
      title: "FREEGIFT",
      code: "FREEGIFT",
      status: "ACTIVE",
      triggerMinCents: 10000,
      rewardType: "FREE_GIFT",
      rewardValue: 0,
      giftProductId: "gid://shopify/Product/123",
      giftTitle: "Gift",
      shopifyDiscountId: null,
    };

    expect(resolveTriggeredDiscountMethod(codeRule)).toBe("CODE");
    expect(resolveTriggeredDiscountMethod(legacyGiftRule)).toBe("AUTOMATIC");

    // $10 subtotal with WELCOME10 ($30 min) -> locked with $20 shortfall
    const lockedRes = evaluateTriggeredDiscounts({
      discounts: [codeRule, autoRule],
      paidSubtotalCents: 1000,
      enteredCode: "welcome10",
    });
    expect(lockedRes.matchedCodeRule?.id).toBe("d-welcome10");
    expect(lockedRes.matchedCodeUnlocked).toBe(false);
    expect(lockedRes.shortfallCents).toBe(2000);
    expect(lockedRes.totalDiscountCents).toBe(0);

    // $40 subtotal with WELCOME10 ($30 min) -> unlocked ($4 off)
    const unlockedCodeRes = evaluateTriggeredDiscounts({
      discounts: [codeRule, autoRule],
      paidSubtotalCents: 4000,
      enteredCode: "WELCOME10",
    });
    expect(unlockedCodeRes.matchedCodeUnlocked).toBe(true);
    expect(unlockedCodeRes.shortfallCents).toBe(0);
    expect(unlockedCodeRes.matchedCodeAmountCents).toBe(400);
    expect(unlockedCodeRes.totalDiscountCents).toBe(400);

    // $60 subtotal with existing $10 tier discount -> AUTO5 ($5) + WELCOME10 (10% of remaining $45 = $4.50 -> 450c), never negative or double-counted
    const stackedRes = evaluateTriggeredDiscounts({
      discounts: [codeRule, autoRule],
      paidSubtotalCents: 6000,
      enteredCode: "WELCOME10",
      existingDiscountCents: 1000,
    });
    expect(stackedRes.appliedItems.map((i) => i.code)).toEqual(["AUTO5", "WELCOME10"]);
    expect(stackedRes.matchedCodeAmountCents).toBe(450);
    expect(stackedRes.totalDiscountCents).toBe(950);
  });
});

describe("progress bar icon size", () => {
  const parse = (size?: string) => {
    const form = new FormData();
    form.set("title", "Progress");
    form.set("tiersJson", "[]");
    form.set("progressAppearance", "journey");
    if (size !== undefined) form.set("progressIconSizePx", size);
    const parsed = parseWidgetUpdateInput("PROGRESS_BAR", form);
    if (!parsed.ok) throw new Error("invalid");
    return (parsed.data.configJson as { iconSizePx?: number }).iconSizePx;
  };

  it("survives validation and is clamped to the slider range", () => {
    expect(parse("48")).toBe(48);
    expect(parse("5")).toBe(20);
    expect(parse("500")).toBe(56);
    expect(parse()).toBeUndefined();
  });
});
