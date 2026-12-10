import { describe, expect, it } from "vitest";

import { evaluateProgressBar, filterEligibleUpsells, type SimCartLine } from "../../app/modules/icart/engine";
import type { ProductUpsellWidgetConfig, ProgressBarWidgetConfig } from "../../app/modules/icart/shared";
import { buildFunctionConfigFromTiers } from "../../app/modules/icart/sync-icart.server";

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
    expect(gbpBelow.progressPercent).toBe(60);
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
    expect(inrEv.pct).toBe(60);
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
      path.resolve(process.cwd(), "app/modules/icart/storefront-guard.js"),
      "utf8",
    );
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

    // 2. Load shared, widgets, and core — recreates #icart-root & #icart-sticky-bubble even if absent
    vm.runInNewContext(sharedCode, sandbox);
    vm.runInNewContext(widgetsCode, sandbox);
    vm.runInNewContext(coreCode, sandbox);

    expect(docEl.classList.contains("icart-active")).toBe(true);
    expect(elements.get("icart-root")).toBeDefined();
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
});
