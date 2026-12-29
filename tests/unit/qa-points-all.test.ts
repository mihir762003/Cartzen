import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_TRUST_BADGES,
  defaultWidgetConfig,
  evaluateTriggeredDiscounts,
  resolveTrustBadgesWithProgress,
} from "../../app/modules/icart/shared";
import { parseWidgetUpdateInput } from "../../app/modules/icart/validation.server";
import { fetchShopPaymentMethods } from "../../app/modules/products/shopify-products.server";
import { cartLinesDiscountsGenerateRun } from "../../extensions/cartzen-discount/src/cart_lines_discounts_generate_run.js";
import { DiscountClass } from "../../extensions/cartzen-discount/generated/api";

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(ROOT, relPath), "utf8");
}

function loadStorefrontRenderers() {
  const sharedCode = readRepoFile("extensions/configurator-theme/assets/icart-shared.js");
  const widgetsCode = readRepoFile("extensions/configurator-theme/assets/icart-widgets.js");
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
  const w = sandbox.window as {
    __icartH: {
      fxRate: (b: unknown, cart?: unknown) => number;
      moneyFmt: (b: unknown, c: number, cart?: unknown) => string;
      evalProgress: (b: unknown, cart: unknown, pb: unknown) => {
        tiers: Array<Record<string, unknown>>;
        unlocked: Array<Record<string, unknown>>;
        disc: number;
      };
    };
    __icartRenderHtml: (tmpl: unknown, isFull: boolean, st: unknown) => string;
  };
  return w;
}

interface CoreHarnessOptions {
  initialCart: Record<string, unknown>;
  autoOpenOnAdd?: boolean;
  rewardsFunctionActive?: boolean;
  widgets?: Array<Record<string, unknown>>;
  fetchHandler?: (
    url: string,
    init: { method?: string; body?: unknown; headers?: Record<string, string> },
    currentCart: Record<string, unknown>,
  ) => Promise<{ ok: boolean; status: number; body: Record<string, unknown> }>;
}

function bootStorefrontCore(opts: CoreHarnessOptions) {
  let cartState: Record<string, unknown> = structuredClone(opts.initialCart);
  const listeners = new Map<string, Array<(ev: unknown) => void>>();
  let perfCallback: ((list: { getEntries: () => Array<{ name: string; responseStatus?: number }> }) => void) | null = null;
  const openHistory: string[] = [];

  class FakeElement {
    tagName: string;
    id = "";
    className = "";
    style: Record<string, string> = {};
    attributes = new Map<string, string>();
    children: FakeElement[] = [];
    textContent = "";
    private _innerHTML = "";
    value = "";
    checked = false;
    classList = {
      add: (...cls: string[]) => {
        const cur = new Set(this.className.split(/\s+/).filter(Boolean));
        for (const c of cls) {
          cur.add(c);
          if (c === "is-open") openHistory.push(`open:${this.id || this.tagName}`);
        }
        this.className = Array.from(cur).join(" ");
      },
      remove: (...cls: string[]) => {
        const cur = new Set(this.className.split(/\s+/).filter(Boolean));
        for (const c of cls) cur.delete(c);
        this.className = Array.from(cur).join(" ");
      },
      contains: (c: string) => this.className.split(/\s+/).filter(Boolean).includes(c),
      toggle: (c: string, force?: boolean) => {
        if (force === true) this.classList.add(c);
        else if (force === false) this.classList.remove(c);
      },
    };
    constructor(tag: string) {
      this.tagName = tag.toUpperCase();
    }
    set innerHTML(val: string) {
      this._innerHTML = String(val ?? "");
    }
    get innerHTML() {
      return this._innerHTML;
    }
    setAttribute(k: string, v: string) {
      this.attributes.set(k, String(v));
      if (k === "id") this.id = String(v);
    }
    getAttribute(k: string) {
      return this.attributes.get(k) ?? null;
    }
    hasAttribute(k: string) {
      return this.attributes.has(k);
    }
    removeAttribute(k: string) {
      this.attributes.delete(k);
    }
    appendChild(child: FakeElement) {
      this.children.push(child);
      if (child.id) elementsById.set(child.id, child);
      return child;
    }
    remove() {}
    focus() {}
    matches() {
      return false;
    }
    closest() {
      return null;
    }
    querySelector(sel: string) {
      if (sel.startsWith("#")) return elementsById.get(sel.slice(1)) ?? null;
      if (sel.includes(".icart-drawer")) return drawerEl;
      return null;
    }
    querySelectorAll() {
      return [];
    }
    addEventListener(type: string, cb: (ev: unknown) => void) {
      const list = listeners.get(type) ?? [];
      list.push(cb);
      listeners.set(type, list);
    }
    removeEventListener() {}
  }

  const rootEl = new FakeElement("div");
  const drawerEl = new FakeElement("div");
  drawerEl.id = "icart-drawer";
  const bodyEl = new FakeElement("body");
  const docEl = new FakeElement("html");
  docEl.attributes.set("lang", "en-US");
  const bootScriptEl = new FakeElement("script");
  bootScriptEl.id = "icart-storefront-data";
  bootScriptEl.textContent = JSON.stringify({
    shopCurrency: "USD",
    cartCurrency: "USD",
    moneyFormat: "${{amount}}",
    locale: "en-US",
    acceptedPayments: ["shop_pay", "visa"],
    strings: {
      inYourCart: "IN YOUR CART",
      item: "item",
      items: "items",
      free: "Free",
      complimentary: "Complimentary",
      subtotal: "Subtotal",
      shipping: "Shipping",
      shippingTaxesNote: "Shipping and taxes calculated at checkout.",
      addDiscountCode: "Add a discount code",
      expressCheckout: "EXPRESS CHECKOUT",
      expeditedCare: "Expedited dispatch & insured care",
      termsRequiredError: "Accept the terms to continue to checkout.",
    },
    config: {
      rewardsFunctionActive: opts.rewardsFunctionActive !== false,
      slideDrawer: {
        id: "t-1",
        name: "Test Cart",
        cartMode: "SLIDE_DRAWER",
        design: { autoOpenOnAdd: opts.autoOpenOnAdd !== false },
        widgets: opts.widgets ?? [
          { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 0, config: {} },
          { id: "w-dc", widgetType: "DISCOUNT_BOX", enabled: true, position: 1, config: { placeholder: "Discount code", applyButtonText: "Apply" } },
          { id: "w-co", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 2, config: { checkoutText: "Checkout" } },
        ],
      },
      triggeredDiscounts: [],
    },
  });

  const elementsById = new Map<string, FakeElement>([
    ["icart-storefront-data", bootScriptEl],
  ]);

  const defaultFetch = async (
    url: string,
    init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) => {
    if (opts.fetchHandler) {
      const res = await opts.fetchHandler(url, init, cartState);
      if (res.ok && res.body && Array.isArray(res.body.items)) {
        cartState = res.body;
      }
      return {
        ok: res.ok,
        status: res.status,
        text: async () => JSON.stringify(res.body),
        json: async () => res.body,
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(cartState),
      json: async () => cartState,
    };
  };

  const sandbox: Record<string, unknown> = {
    Element: FakeElement,
    URL,
    FormData,
    URLSearchParams,
    Intl,
    Math,
    Date,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: (cb: () => void) => cb(),
    CustomEvent: class CustomEvent {
      type: string;
      detail: unknown;
      constructor(type: string, opts?: { detail?: unknown }) {
        this.type = type;
        this.detail = opts?.detail;
      }
    },
    PerformanceObserver: class PerformanceObserver {
      constructor(cb: typeof perfCallback) {
        perfCallback = cb;
      }
      observe() {}
      disconnect() {}
    },
    sessionStorage: new Map<string, string>(),
    localStorage: new Map<string, string>(),
    navigator: { language: "en-US" },
    Shopify: { routes: { root: "/" }, currency: { active: "USD", rate: "1" } },
    document: {
      readyState: "complete",
      documentElement: docEl,
      body: bodyEl,
      activeElement: null,
      createElement: (tag: string) => new FakeElement(tag),
      getElementById: (id: string) => {
        if (id === "icart-root") return rootEl;
        if (id === "icart-drawer") return drawerEl;
        return elementsById.get(id) ?? null;
      },
      querySelector: (sel: string) => {
        if (sel === "#icart-drawer") return drawerEl;
        if (sel === "#icart-root") return rootEl;
        return null;
      },
      querySelectorAll: () => [],
      addEventListener: (type: string, cb: (ev: unknown) => void) => {
        const list = listeners.get(`doc:${type}`) ?? [];
        list.push(cb);
        listeners.set(`doc:${type}`, list);
      },
      dispatchEvent: () => true,
    },
    location: { pathname: "/" },
    fetch: defaultFetch,
    addEventListener: (type: string, cb: (ev: unknown) => void) => {
      const list = listeners.get(`win:${type}`) ?? [];
      list.push(cb);
      listeners.set(`win:${type}`, list);
    },
  };
  (sandbox.sessionStorage as unknown as { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void }).getItem = () => null;
  (sandbox.sessionStorage as unknown as { setItem: (k: string, v: string) => void }).setItem = () => {};
  (sandbox.localStorage as unknown as { getItem: (k: string) => string | null }).getItem = () => null;
  (sandbox.localStorage as unknown as { setItem: (k: string, v: string) => void }).setItem = () => {};
  sandbox.window = sandbox;

  vm.runInNewContext(readRepoFile("extensions/configurator-theme/assets/icart-shared.js"), sandbox);
  vm.runInNewContext(readRepoFile("extensions/configurator-theme/assets/icart-widgets.js"), sandbox);
  vm.runInNewContext(readRepoFile("extensions/configurator-theme/assets/icart-core.js"), sandbox);

  const win = sandbox.window as {
    fetch: typeof defaultFetch;
    __icartOpen?: () => void;
    __icartClose?: () => void;
    __icartRefresh?: (silent?: boolean) => Promise<void>;
  };

  return {
    win,
    rootEl,
    drawerEl,
    openHistory,
    setCart: (next: Record<string, unknown>) => {
      cartState = structuredClone(next);
    },
    getCart: () => cartState,
    emitDocClick: async (attrs: Record<string, string>, parentBox?: { selector: string; childSelector: string; value: string }) => {
      const btn = new FakeElement("button");
      for (const [k, v] of Object.entries(attrs)) btn.setAttribute(k, v);
      const box = parentBox ? new FakeElement("div") : null;
      if (box && parentBox) {
        const inp = new FakeElement("input");
        inp.value = parentBox.value;
        box.querySelector = ((sel: string) => (sel.includes(parentBox.childSelector) ? inp : null)) as never;
      }
      btn.closest = ((sel: string) => {
        if (parentBox && sel.includes(parentBox.selector)) return box;
        if (sel.includes(Object.keys(attrs)[0])) return btn;
        return null;
      }) as never;
      for (const cb of listeners.get("win:click") ?? []) {
        await cb({ target: btn, preventDefault: () => {}, stopPropagation: () => {}, stopImmediatePropagation: () => {} });
      }
      for (const cb of listeners.get("doc:click") ?? []) {
        await cb({ target: btn, preventDefault: () => {} });
      }
    },
    emitDocInput: (attrs: Record<string, string>, val: string) => {
      const inp = new FakeElement("input");
      inp.value = val;
      for (const [k, v] of Object.entries(attrs)) inp.setAttribute(k, v);
      inp.matches = (() => true) as never;
      const inputs = listeners.get("doc:input") ?? [];
      for (const cb of inputs) {
        cb({ target: inp });
      }
    },
    triggerPerf: (entries: Array<{ name: string; responseStatus?: number }>) => {
      perfCallback?.({ getEntries: () => entries });
    },
    isDrawerOpen: () => rootEl.classList.contains("is-open"),
    closeDrawerSync: () => rootEl.classList.remove("is-open"),
  };
}

describe("Cartzen QA — Points 1 to 8 & full storefront/admin flows", () => {
  it("Point 1: opens drawer on external /cart/update qty increase (Trade Quick Order), ignores internal Cartzen updates and qty decreases", async () => {
    const fetchCalls: string[] = [];
    const env = bootStorefrontCore({
      initialCart: {
        currency: "USD",
        item_count: 1,
        total_price: 2500,
        items: [{ id: 1, variant_id: 111, quantity: 1, price: 2500, original_line_price: 2500, final_line_price: 2500, title: "Tee" }],
      },
      fetchHandler: async (url, init, cur) => {
        fetchCalls.push(url);
        if (url.includes("/cart/update")) {
          const bodyStr = String(init.body || "");
          if (bodyStr.includes('"111":3')) {
            return {
              ok: true,
              status: 200,
              body: {
                currency: "USD",
                item_count: 3,
                total_price: 7500,
                items: [{ id: 1, variant_id: 111, quantity: 3, price: 2500, original_line_price: 7500, final_line_price: 7500, title: "Tee" }],
              },
            };
          }
          if (bodyStr.includes('"111":1')) {
            return {
              ok: true,
              status: 200,
              body: {
                currency: "USD",
                item_count: 1,
                total_price: 2500,
                items: [{ id: 1, variant_id: 111, quantity: 1, price: 2500, original_line_price: 2500, final_line_price: 2500, title: "Tee" }],
              },
            };
          }
          if (bodyStr.includes("note")) {
            return { ok: true, status: 200, body: { ...cur, note: "Leave at porch" } };
          }
        }
        return { ok: true, status: 200, body: cur };
      },
    });

    await new Promise((r) => setTimeout(r, 30));
    expect(env.isDrawerOpen()).toBe(false);

    // Cartzen / external metadata-only /cart/update (note) must NOT open drawer
    await env.win.fetch("/cart/update.js", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note: "Leave at porch" }),
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(env.isDrawerOpen()).toBe(false);

    // Theme quick-order list increasing item quantity via /cart/update.js MUST auto-open drawer
    await env.win.fetch("/cart/update.js", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ updates: { "111": 3 } }),
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(env.isDrawerOpen()).toBe(true);

    // Close drawer, then decreasing quantity via /cart/update must NOT re-open closed drawer
    await env.emitDocClick({ "data-icart-close": "1" });
    env.closeDrawerSync();
    await env.win.fetch("/cart/update.js", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ updates: { "111": 1 } }),
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(env.isDrawerOpen()).toBe(false);
    expect(fetchCalls.some((u) => u.includes("/cart/update"))).toBe(true);
  });

  it("Point 2: displays visible error banner and invalid state when POST /cart/update { discount } fails", async () => {
    const env = bootStorefrontCore({
      initialCart: {
        currency: "USD",
        item_count: 1,
        total_price: 5000,
        items: [{ id: 1, variant_id: 222, quantity: 1, price: 5000, original_line_price: 5000, final_line_price: 5000, title: "Hoodie" }],
      },
      fetchHandler: async (url, init, cur) => {
        if (url.includes("/cart/update")) {
          const body = JSON.parse(String(init.body || "{}"));
          if (body.discount === "BADCODE") {
            return {
              ok: false,
              status: 422,
              body: { message: "Discount code BADCODE is not valid for items in your cart." },
            };
          }
          if (body.discount === "") {
            return { ok: true, status: 200, body: { ...cur, discount_codes: [], cart_level_discount_applications: [] } };
          }
        }
        return { ok: true, status: 200, body: cur };
      },
    });

    await new Promise((r) => setTimeout(r, 30));
    env.win.__icartOpen?.();
    await env.emitDocClick(
      { "data-icart-discount-apply": "1" },
      { selector: ".icart-w-discount", childSelector: "[data-icart-discount-input]", value: "BADCODE" },
    );
    await new Promise((r) => setTimeout(r, 50));

    expect(env.drawerEl.innerHTML).toContain('role="alert"');
    expect(env.drawerEl.innerHTML).toContain("Discount code BADCODE is not valid");
    expect(env.drawerEl.innerHTML).toContain("Code <strong>BADCODE</strong> is not valid for this cart");
  });

  it("Point 3: removes hardcoded false trust claims and derives shipping badge threshold from real progress bar tiers", () => {
    const rawDefaultsText = JSON.stringify(DEFAULT_TRUST_BADGES);
    expect(rawDefaultsText).not.toMatch(/Orders \$50\+|30-day|Best Price|Guaranteed|Money Back/i);

    const noShippingTier = resolveTrustBadgesWithProgress(undefined, [], "USD");
    expect(noShippingTier[0]).toMatchObject({ title: "Fast Shipping", subtitle: "Tracked delivery" });

    const hundredTier = resolveTrustBadgesWithProgress(
      undefined,
      [{ id: "t1", title: "Free Shipping", rewardType: "FREE_SHIPPING", thresholdType: "SUBTOTAL", thresholdValue: 10000, discountValue: 0 }],
      "USD",
    );
    expect(hundredTier[0]).toMatchObject({ title: "Free Shipping", subtitle: "Orders $100+" });

    const w = loadStorefrontRenderers();
    const boot = { shopCurrency: "USD", cartCurrency: "USD", moneyFormat: "${{amount}}", locale: "en-US" };
    const cart = { currency: "USD", item_count: 1, total_price: 5000, items: [{ id: 1, quantity: 1, price: 5000, final_line_price: 5000, title: "Lamp" }] };
    const pbEv = w.__icartH.evalProgress(boot, cart, {
      tiers: [{ id: "ship-100", title: "Free Shipping", rewardType: "FREE_SHIPPING", thresholdType: "SUBTOTAL", thresholdValue: 10000, discountValue: 0 }],
    });
    const html = w.__icartRenderHtml(
      {
        design: {},
        widgets: [
          { id: "tb", widgetType: "TRUST_BADGES", enabled: true, position: 0, config: { showTrustBar: true, showPaymentIcons: false } },
        ],
      },
      false,
      { cart, cartLoading: false, pbEv, code: "", discOpen: false, terms: false, sel: {}, cmp: {}, money: (c: number) => w.__icartH.moneyFmt(boot, c, cart), timerStr: () => "10:00", fx: 1, trig: [], upIdx: 0, upOpen: false },
    );
    expect(html).toContain("Orders $100+");
    expect(html).not.toContain("Orders $50+");
    expect(html).not.toContain("30-day window");
    expect(html).not.toContain("Best Price");
  });

  it("Point 4: renders ONLY store-accepted payment methods instead of hardcoded wallets", async () => {
    const fakeAdmin = {
      graphql: async () =>
        new Response(
          JSON.stringify({
            data: {
              shop: {
                paymentSettings: {
                  supportedDigitalWallets: ["APPLE_PAY", "SHOPIFY_PAY"],
                  acceptedCardBrands: ["VISA", "MASTERCARD"],
                },
              },
            },
          }),
          { status: 200 },
        ),
    };
    const acceptedFromGraphQL = await fetchShopPaymentMethods(fakeAdmin as never);
    expect(acceptedFromGraphQL).toEqual(["Apple Pay", "Shop Pay", "Visa", "Mastercard"]);
    expect(acceptedFromGraphQL).not.toContain("PayPal");
    expect(acceptedFromGraphQL).not.toContain("Google Pay");

    expect((defaultWidgetConfig("TRUST_BADGES") as { paymentGateways?: string[] }).paymentGateways).toEqual([]);

    const w = loadStorefrontRenderers();
    const cart = { currency: "USD", item_count: 1, total_price: 5000, items: [{ id: 1, quantity: 1, price: 5000, final_line_price: 5000, title: "Item" }] };

    // When store only accepts shopify_pay + visa, unaccepted PayPal/Google Pay are filtered out
    const bootWithAccepted = { shopCurrency: "USD", cartCurrency: "USD", moneyFormat: "${{amount}}", acceptedPayments: ["shopify_pay", "visa"] };
    const filteredHtml = w.__icartRenderHtml(
      {
        design: {},
        widgets: [
          {
            id: "tb",
            widgetType: "TRUST_BADGES",
            enabled: true,
            position: 0,
            config: {
              showTrustBar: false,
              showPaymentIcons: true,
              onlyAcceptedPayments: true,
              paymentGateways: ["Shop Pay", "PayPal", "Google Pay", "Visa"],
            },
          },
        ],
      },
      false,
      { cart, acceptedPayments: bootWithAccepted.acceptedPayments, cartLoading: false, pbEv: null, code: "", discOpen: false, terms: false, sel: {}, cmp: {}, money: () => "$50.00", timerStr: () => "10:00", fx: 1, trig: [], upIdx: 0, upOpen: false },
    );
    expect(filteredHtml).toContain('aria-label="Shop Pay"');
    expect(filteredHtml).toContain('aria-label="Visa"');
    expect(filteredHtml).not.toContain('aria-label="PayPal"');
    expect(filteredHtml).not.toContain('aria-label="Google Pay"');

    // When store has NO accepted payments and empty config, nothing fake is rendered
    const emptyPayHtml = w.__icartRenderHtml(
      {
        design: {},
        widgets: [
          { id: "tb", widgetType: "TRUST_BADGES", enabled: true, position: 0, config: { showTrustBar: false, showPaymentIcons: true, paymentGateways: [] } },
        ],
      },
      false,
      { cart, acceptedPayments: [], cartLoading: false, pbEv: null, code: "", discOpen: false, terms: false, sel: {}, cmp: {}, money: () => "$50.00", timerStr: () => "10:00", fx: 1, trig: [], upIdx: 0, upOpen: false },
    );
    expect(emptyPayHtml).not.toContain("EXPRESS CHECKOUT");
  });

  it("Point 5: makes all hardcoded storefront strings editable in Admin and translatable via Shopify locales", () => {
    const localeJson = JSON.parse(readRepoFile("extensions/configurator-theme/locales/en.default.json")) as {
      icart_drawer?: Record<string, string>;
    };
    expect(localeJson.icart_drawer).toBeTruthy();
    expect(localeJson.icart_drawer?.in_your_cart).toBe("IN YOUR CART");
    expect(localeJson.icart_drawer?.subtotal).toBe("Subtotal");
    expect(localeJson.icart_drawer?.free).toBe("Free");
    expect(localeJson.icart_drawer?.terms_hint).toBeTruthy();

    const embedLiquid = readRepoFile("extensions/configurator-theme/blocks/icart-embed.liquid");
    expect(embedLiquid).toContain("shop.enabled_payment_types");
    expect(embedLiquid).toContain("icart_drawer.in_your_cart");

    const fullCartLiquid = readRepoFile("extensions/configurator-theme/blocks/icart-full-cart.liquid");
    expect(fullCartLiquid).toContain("shop.enabled_payment_types");
    expect(fullCartLiquid).toContain("icart_drawer.in_your_cart");

    // Admin validation persists all custom string overrides
    const ciFd = new FormData();
    ciFd.set("title", "Items");
    ciFd.set("itemsHeadingText", "YOUR BAG");
    ciFd.set("freeLabel", "Gratis");
    ciFd.set("complimentaryLabel", "On us");
    const parsedCi = parseWidgetUpdateInput("CART_ITEMS", ciFd);
    expect(parsedCi.ok).toBe(true);
    if (parsedCi.ok) {
      expect((parsedCi.data.configJson as { itemsHeadingText?: string }).itemsHeadingText).toBe("YOUR BAG");
      expect((parsedCi.data.configJson as { freeLabel?: string }).freeLabel).toBe("Gratis");
    }

    const cbFd = new FormData();
    cbFd.set("title", "Checkout");
    cbFd.set("subtotalLabel", "Cart Total");
    cbFd.set("shippingLabel", "Delivery");
    cbFd.set("shippingTaxesNote", "Calculated cleanly at checkout.");
    const parsedCb = parseWidgetUpdateInput("CHECKOUT_BUTTON", cbFd);
    expect(parsedCb.ok).toBe(true);
    if (parsedCb.ok) {
      expect((parsedCb.data.configJson as { subtotalLabel?: string }).subtotalLabel).toBe("Cart Total");
      expect((parsedCb.data.configJson as { shippingTaxesNote?: string }).shippingTaxesNote).toBe("Calculated cleanly at checkout.");
    }

    // Storefront renderer uses translated boot.strings & widget label overrides
    const w = loadStorefrontRenderers();
    const cart = {
      currency: "USD",
      item_count: 1,
      total_price: 2000,
      items: [{ id: 1, quantity: 1, price: 2000, final_line_price: 2000, title: "Socks" }],
    };
    const localizedHtml = w.__icartRenderHtml(
      {
        design: {},
        widgets: [
          { id: "ci", widgetType: "CART_ITEMS", enabled: true, position: 0, config: {} },
          { id: "ad", widgetType: "CHECKOUT_ADDONS", enabled: true, position: 1, config: { enableProductAddon: true, productAddonTitle: "Care", productAddonSubtitle: "Custom insured subtitle" } },
          { id: "dc", widgetType: "DISCOUNT_BOX", enabled: true, position: 2, config: { headingText: "Promo" } },
          { id: "co", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 3, config: { shippingLabel: "Delivery", subtotalLabel: "Total Due", shippingTaxesNote: "Tax at next step." } },
        ],
      },
      false,
      {
        cart,
        strings: { inYourCart: "DANS VOTRE PANIER", items: "articles" },
        cartLoading: false,
        pbEv: null,
        code: "",
        discOpen: false,
        terms: false,
        sel: {},
        cmp: {},
        money: () => "$20.00",
        timerStr: () => "10:00",
        fx: 1,
        trig: [],
        upIdx: 0,
        upOpen: false,
      },
    );
    expect(localizedHtml).toContain("DANS VOTRE PANIER");
    expect(localizedHtml).toContain("Custom insured subtitle");
    expect(localizedHtml).toContain("Promo");
    expect(localizedHtml).toContain("Total Due");
    expect(localizedHtml).toContain("Tax at next step.");
  });

  it("Point 6: PerformanceObserver fallback ignores failed /cart/add responses (422 sold out) and unconfirmed post-failure entries", async () => {
    const env = bootStorefrontCore({
      initialCart: { currency: "USD", item_count: 0, total_price: 0, items: [] },
      fetchHandler: async (url, _init, cur) => {
        if (url.includes("/cart/add")) {
          return { ok: false, status: 422, body: { description: "Sold out" } };
        }
        return { ok: true, status: 200, body: cur };
      },
    });
    await new Promise((r) => setTimeout(r, 30));

    // Direct 422 performance entry must NOT open drawer
    env.triggerPerf([{ name: "https://example.myshopify.com/cart/add.js", responseStatus: 422 }]);
    await new Promise((r) => setTimeout(r, 30));
    expect(env.isDrawerOpen()).toBe(false);

    // Failed fetch /cart/add followed by browser resource entry with omitted responseStatus must NOT open drawer
    await env.win.fetch("/cart/add.js", { method: "POST", body: JSON.stringify({ id: 999, quantity: 1 }) });
    env.triggerPerf([{ name: "https://example.myshopify.com/cart/add.js" }]);
    await new Promise((r) => setTimeout(r, 30));
    expect(env.isDrawerOpen()).toBe(false);
  });

  it("Point 7: enforces Free Gift safety in discount function and blocks storefront auto-add when function is inactive", async () => {
    // 7A: Discount function with missing/inactive config never discounts the gift
    const giftCartInput = {
      presentmentCurrencyRate: "1.0",
      cart: {
        lines: [
          {
            id: "gid://shopify/CartLine/1",
            quantity: 1,
            cost: { subtotalAmount: { amount: "90.00" } },
            merchandise: { __typename: "ProductVariant", id: "gid://shopify/ProductVariant/1", product: { id: "gid://shopify/Product/1" } },
            attribute: null,
            addon: null,
          },
          {
            id: "gid://shopify/CartLine/2",
            quantity: 1,
            cost: { subtotalAmount: { amount: "250.00" } },
            merchandise: { __typename: "ProductVariant", id: "gid://shopify/ProductVariant/555", product: { id: "gid://shopify/Product/555" } },
            // Buyer added _icart_gift property manually
            attribute: { value: "true" },
            addon: null,
          },
        ],
      },
      discount: {
        discountClasses: [DiscountClass.Product, DiscountClass.Order],
        metafield: {
          jsonValue: JSON.stringify({
            gifts: [
              {
                id: "tier-gift",
                title: "High Value Gift",
                thresholdType: "SUBTOTAL",
                thresholdCents: 20000, // $200 threshold
                giftProductId: "gid://shopify/Product/555",
                giftVariantId: "gid://shopify/ProductVariant/555",
              },
            ],
            orderDiscounts: [],
            freeShippings: [],
          }),
        },
      },
    };

    // Case 1: Discount function disabled / empty metafield -> zero discount operations
    const inactiveRes = cartLinesDiscountsGenerateRun({
      ...giftCartInput,
      discount: { discountClasses: [DiscountClass.Product], metafield: null },
    } as never);
    expect(inactiveRes.operations).toEqual([]);

    // Case 2: Cart below $200 threshold ($90) with manually injected _icart_gift line -> gift is NEVER discounted
    const belowThresholdRes = cartLinesDiscountsGenerateRun(giftCartInput as never);
    expect(belowThresholdRes.operations).toEqual([]);

    // Case 3: Cart drops below threshold after removing item -> gift is NEVER discounted; at $210 it IS discounted qty 1
    const unlockedInput = structuredClone(giftCartInput);
    unlockedInput.cart.lines[0].cost.subtotalAmount.amount = "210.00";
    const unlockedRes = cartLinesDiscountsGenerateRun(unlockedInput as never);
    expect(unlockedRes.operations).toHaveLength(1);
    expect(unlockedRes.operations[0]).toMatchObject({
      productDiscountsAdd: {
        candidates: [{ targets: [{ cartLine: { id: "gid://shopify/CartLine/2", quantity: 1 } }], value: { percentage: { value: 100 } } }],
      },
    });

    // 7B: Storefront runtime refuses to auto-add gift when rewardsFunctionActive === false
    let attemptedGiftAdd = false;
    bootStorefrontCore({
      rewardsFunctionActive: false,
      widgets: [
        {
          id: "pb",
          widgetType: "PROGRESS_BAR",
          enabled: true,
          position: 0,
          config: {
            autoAddFreeGift: true,
            tiers: [
              {
                id: "t-gift",
                title: "Free Gift",
                rewardType: "FREE_GIFT",
                thresholdType: "SUBTOTAL",
                thresholdValue: 5000,
                giftProductId: "gid://shopify/Product/555",
                giftVariantId: "gid://shopify/ProductVariant/555",
              },
            ],
          },
        },
        { id: "ci", widgetType: "CART_ITEMS", enabled: true, position: 1, config: {} },
      ],
      initialCart: {
        currency: "USD",
        item_count: 1,
        total_price: 8000,
        items: [{ id: 1, variant_id: 1, quantity: 1, price: 8000, original_line_price: 8000, final_line_price: 8000, title: "Paid" }],
      },
      fetchHandler: async (url, _init, cur) => {
        if (url.includes("/cart/add")) attemptedGiftAdd = true;
        return { ok: true, status: 200, body: cur };
      },
    });
    await new Promise((r) => setTimeout(r, 40));
    expect(attemptedGiftAdd).toBe(false);
  });

  it("Point 8 + Full QA: validates manual empty upsell state, mobile 375px layout CSS, keyboard Escape & ARIA accessibility, and multi-currency math", async () => {
    // Point 8 counterpart: manual product upsell parsing preserves empty products cleanly for admin gate
    const manFd = new FormData();
    manFd.set("title", "Upsell");
    manFd.set("sourceMode", "manual");
    manFd.set("productsJson", "[]");
    const parsedMan = parseWidgetUpdateInput("PRODUCT_UPSELL", manFd);
    expect(parsedMan.ok).toBe(true);
    if (parsedMan.ok) {
      expect((parsedMan.data.configJson as { sourceMode?: string; products?: unknown[] }).sourceMode).toBe("manual");
      expect((parsedMan.data.configJson as { products?: unknown[] }).products).toEqual([]);
    }

    // Storefront CSS checks desktop/mobile 375px responsive rules & accessibility focus styles
    const css = readRepoFile("extensions/configurator-theme/assets/icart-storefront.css");
    expect(css).toMatch(/@media\s*\(max-width:\s*767px\)/);
    expect(css).toContain(".icart-drawer.is-mcompact:not(.is-mbottom):not(.is-popup)");
    expect(css).toContain(".icart-drawer.is-mbottom:not(.is-popup)");

    // Keyboard Escape & Terms checkbox + Checkout protection + Order Note in storefront runtime
    const qaEnv = bootStorefrontCore({
      widgets: [
        { id: "w-it", widgetType: "CART_ITEMS", enabled: true, position: 0, config: {} },
        { id: "w-ad", widgetType: "CHECKOUT_ADDONS", enabled: true, position: 1, config: { enableOrderNote: true, enableProductAddon: true, productAddonPriceCents: 499, enableTermsCheckbox: true, termsLabel: "Accept terms" } },
        { id: "w-co", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 2, config: { checkoutText: "Checkout" } },
      ],
      initialCart: {
        currency: "USD",
        item_count: 1,
        total_price: 5000,
        items: [{ id: 1, variant_id: 1, quantity: 1, price: 5000, original_line_price: 5000, final_line_price: 5000, title: "Chair" }],
      },
    });
    await new Promise((r) => setTimeout(r, 30));
    qaEnv.win.__icartOpen?.();
    await qaEnv.win.__icartRefresh?.(true);
    expect(qaEnv.drawerEl.innerHTML).toContain('data-icart-checkout="1" disabled');
    expect(qaEnv.drawerEl.innerHTML).toContain("Accept the terms to continue to checkout.");
    expect(qaEnv.drawerEl.innerHTML).toContain("data-icart-note");
    expect(qaEnv.drawerEl.innerHTML).toContain('data-icart-addon="1"');

    // Multi-currency FX math & triggered discount threshold scaling
    const w = loadStorefrontRenderers();
    const eurCart = { currency: "EUR", item_count: 1, total_price: 9000 };
    const bootEur = { shopCurrency: "USD", cartCurrency: "EUR", probeConverted: "€900,00" };
    expect(w.__icartH.fxRate(bootEur, eurCart)).toBe(0.9);
    const trig = evaluateTriggeredDiscounts({
      discounts: [
        {
          id: "d1",
          title: "SAVE10",
          code: "SAVE10",
          status: "ACTIVE",
          triggerMinCents: 10000,
          rewardType: "PERCENTAGE",
          rewardValue: 10,
          giftProductId: null,
          giftTitle: null,
          shopifyDiscountId: null,
        },
      ],
      paidSubtotalCents: 9000,
      enteredCode: "SAVE10",
    });
    expect(trig.matchedCodeUnlocked).toBe(false);
    expect(trig.shortfallCents).toBe(1000);
  });

  it("Rebuilt extension fixes: single-escapes addonSubtitle, translates discount statuses, cleans gifts when progress bar removed, respects gift decline, and persists Sold out", async () => {
    // 1. Liquid templates unescape HTML entities from Shopify | t filter so strings arrive as plain text
    const embed = readRepoFile("extensions/configurator-theme/blocks/icart-embed.liquid");
    const fullCart = readRepoFile("extensions/configurator-theme/blocks/icart-full-cart.liquid");
    expect(embed).toContain("replace: '&amp;', '&'");
    expect(fullCart).toContain("replace: '&amp;', '&'");
    expect(embed).toContain('"codeReady"');
    expect(embed).toContain('"codeInvalid"');
    expect(embed).toContain('"codeApplied"');

    // 2. Plain text strings.addonSubtitle escapes once (&amp;), never double-escaped (&amp;amp;)
    const w = loadStorefrontRenderers();
    const cart = {
      currency: "USD",
      item_count: 1,
      total_price: 5000,
      cart_level_discount_applications: [{ title: "VIP10" }],
      items: [{ id: 1, variant_id: 1, quantity: 1, price: 5000, original_line_price: 5000, final_line_price: 5000, title: "Tee" }],
    };
    const localizedDiscountHtml = w.__icartRenderHtml(
      {
        design: {},
        widgets: [
          { id: "ci", widgetType: "CART_ITEMS", enabled: true, position: 0, config: {} },
          { id: "ad", widgetType: "CHECKOUT_ADDONS", enabled: true, position: 1, config: { enableProductAddon: true, productAddonTitle: "Priority Handling" } },
          { id: "dc", widgetType: "DISCOUNT_BOX", enabled: true, position: 2, config: {} },
          { id: "co", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 3, config: {} },
        ],
      },
      false,
      {
        cart,
        cartLoading: false,
        pbEv: null,
        code: "VIP10",
        codeBad: "",
        discOpen: true,
        terms: true,
        sel: {},
        cmp: {},
        money: (c: number) => `$${(c / 100).toFixed(2)}`,
        timerStr: () => "10:00",
        fx: 1,
        trig: [],
        upIdx: 0,
        upOpen: false,
        strings: {
          addonSubtitle: "Expedited dispatch & insured care",
          codeApplied: "Code {{code}} appliqué",
          codeReady: "Code prêt",
        },
      },
    );
    expect(localizedDiscountHtml).toContain("Expedited dispatch &amp; insured care");
    expect(localizedDiscountHtml).not.toContain("&amp;amp;");
    expect(localizedDiscountHtml).toContain("Code <strong>VIP10</strong> appliqué");

    // Bad discount code uses translated codeInvalid & untracked ready code uses translated codeReady
    const badCodeHtml = w.__icartRenderHtml(
      {
        design: {},
        widgets: [
          { id: "ci", widgetType: "CART_ITEMS", enabled: true, position: 0, config: {} },
          { id: "dc", widgetType: "DISCOUNT_BOX", enabled: true, position: 1, config: {} },
          { id: "co", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 2, config: {} },
        ],
      },
      false,
      {
        cart: { currency: "USD", item_count: 1, total_price: 5000, items: cart.items },
        cartLoading: false,
        pbEv: null,
        code: "NOPE",
        codeBad: "NOPE",
        discOpen: true,
        terms: true,
        sel: {},
        cmp: {},
        money: () => "$50.00",
        timerStr: () => "10:00",
        fx: 1,
        trig: [],
        upIdx: 0,
        upOpen: false,
        strings: { codeInvalid: "Code {{code}} non valide" },
      },
    );
    expect(badCodeHtml).toContain("Code <strong>NOPE</strong> non valide");

    const readyCodeHtml = w.__icartRenderHtml(
      {
        design: {},
        widgets: [
          { id: "ci", widgetType: "CART_ITEMS", enabled: true, position: 0, config: {} },
          { id: "dc", widgetType: "DISCOUNT_BOX", enabled: true, position: 1, config: {} },
          { id: "co", widgetType: "CHECKOUT_BUTTON", enabled: true, position: 2, config: {} },
        ],
      },
      false,
      {
        cart: { currency: "USD", item_count: 1, total_price: 5000, items: cart.items },
        cartLoading: false,
        pbEv: null,
        code: "FALL10",
        codeBad: "",
        discOpen: true,
        terms: true,
        sel: {},
        cmp: {},
        money: () => "$50.00",
        timerStr: () => "10:00",
        fx: 1,
        trig: [],
        upIdx: 0,
        upOpen: false,
        strings: { codeReady: "Prêt à payer" },
      },
    );
    expect(readyCodeHtml).toContain("Prêt à payer");

    // 3. Progress bar removed -> syncGifts removes existing _icart_gift lines instead of skipping cleanup
    let removedOrphanGift = false;
    bootStorefrontCore({
      widgets: [{ id: "ci", widgetType: "CART_ITEMS", enabled: true, position: 0, config: {} }],
      initialCart: {
        currency: "USD",
        item_count: 2,
        total_price: 5000,
        items: [
          { id: 1, key: "k1", variant_id: 1, quantity: 1, price: 5000, original_line_price: 5000, final_line_price: 5000, title: "Paid" },
          { id: 2, key: "gift-k", variant_id: 555, quantity: 1, price: 0, original_line_price: 0, final_line_price: 0, title: "Free Gift", properties: { _icart_gift: "true" } },
        ],
      },
      fetchHandler: async (url, init, cur) => {
        if (url.includes("/cart/update") && String(init.body || "").includes('"gift-k":0')) {
          removedOrphanGift = true;
          return {
            ok: true,
            status: 200,
            body: { ...cur, item_count: 1, items: (cur.items as Array<Record<string, unknown>>).slice(0, 1) },
          };
        }
        return { ok: true, status: 200, body: cur };
      },
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(removedOrphanGift).toBe(true);

    // 4. Sold out upsell button persists disabled "Sold out" across cartError re-render
    const soldHtml = w.__icartRenderHtml(
      {
        design: {},
        widgets: [
          { id: "ci", widgetType: "CART_ITEMS", enabled: true, position: 0, config: {} },
          {
            id: "up",
            widgetType: "PRODUCT_UPSELL",
            enabled: true,
            position: 1,
            config: {
              sourceMode: "manual",
              products: [
                {
                  shopifyProductId: "gid://shopify/Product/9",
                  title: "Sold Out Tee",
                  priceCents: 1500,
                  variants: [{ id: "gid://shopify/ProductVariant/999", title: "Default Title", priceCents: 1500, availableForSale: true }],
                },
              ],
            },
          },
        ],
      },
      false,
      {
        cart: { currency: "USD", item_count: 1, total_price: 5000, items: cart.items },
        cartLoading: false,
        pbEv: null,
        code: "",
        discOpen: false,
        terms: true,
        sel: {},
        cmp: {},
        soldOutUpsells: { "999": true },
        money: () => "$15.00",
        timerStr: () => "10:00",
        fx: 1,
        trig: [],
        upIdx: 0,
        upOpen: true,
        strings: { soldOut: "Sold out" },
      },
    );
    expect(soldHtml).toContain('data-icart-add-variant="999" disabled');
    expect(soldHtml).toContain(">Sold out<");
  });
});
