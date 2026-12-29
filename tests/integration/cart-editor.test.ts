import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import db from "../../app/db.server";
import { requireShop } from "../../app/modules/shops/require-shop.server";
import { shopScope } from "../../app/modules/tenancy/shop-scope.server";
import { action } from "../../app/routes/app.carts.$id";
import { createShop, resetDatabase } from "../helpers/fixtures";

vi.mock("../../app/modules/shops/require-shop.server", () => ({ requireShop: vi.fn() }));

describe("Cart editor draft", () => {
  let scope: ReturnType<typeof shopScope>;
  let templateId: string;

  beforeEach(async () => {
    await resetDatabase();
    const shop = await createShop("editor");
    scope = shopScope(db, shop.id);
    vi.mocked(requireShop).mockResolvedValue({ scope, shop } as Awaited<ReturnType<typeof requireShop>>);
    templateId = (await scope.cartTemplates.create({ name: "Original cart", cartMode: "SLIDE_DRAWER" })).id;
  });

  afterAll(() => db.$disconnect());

  function save(draft: unknown) {
    const url = new URL(`http://localhost/app/carts/${templateId}`);
    return action({
      url,
      pattern: "/app/carts/:id",
      request: new Request(url, {
        method: "POST",
        body: new URLSearchParams({ intent: "save-editor", draft: JSON.stringify(draft) }),
      }),
      params: { id: templateId },
      context: {},
    });
  }

  it("saves edits from several sections, switches and drawer order together", async () => {
    const order = ["PRODUCT_UPSELL", "TRUST_BADGES", "CART_ITEMS", "COUNTDOWN_TIMER", "PROGRESS_BAR"];
    const result = await save({
      forms: [
        { section: "settings", entries: [["name", "Updated cart"], ["cartMode", "SLIDE_DRAWER"], ["status", "DRAFT"]] },
        { section: "announcements", entries: [["minutes", "15"], ["messageTemplate", "Reserved for {TIMER}"]] },
        { section: "trust_badges", entries: [["badgesText", "Shop confidently"]] },
        { section: "express_payments", entries: [["hasPaymentGatewaysField", "1"], ["paymentGateways", "Shop Pay"]] },
      ],
      toggles: [
        { type: "COUNTDOWN_TIMER", enabled: true },
        { type: "TRUST_BADGES", feature: "showTrustBar", enabled: true },
      ],
      added: [],
      resetDesign: false,
      order,
    });

    expect(result).toMatchObject({ ok: true });
    const saved = (await scope.cartTemplates.find(templateId))!;
    expect(saved.name).toBe("Updated cart");
    expect(saved.designJson).toMatchObject({ drawerWidgetOrder: order });
    expect(saved.widgets.find((widget) => widget.widgetType === "COUNTDOWN_TIMER")).toMatchObject({
      enabled: true,
      configJson: { minutes: 15, messageTemplate: "Reserved for {TIMER}" },
    });
    expect(saved.widgets.find((widget) => widget.widgetType === "TRUST_BADGES")).toMatchObject({
      enabled: true,
      configJson: { badgesText: "Shop confidently", paymentGateways: ["Shop Pay"], showTrustBar: true, showPaymentIcons: false },
    });
  });

  it("retains independent footer, badge and timer settings in a single save", async () => {
    const badges = [{ id: "delivery", title: "Tracked shipping", icon: "truck" }];
    const result = await save({
      forms: [
        { section: "footer_style", entries: [["footerBgColor", "#fffafa"], ["footerTextColor", "#123456"], ["footerSpacingPx", "21"]] },
        { section: "discount_rows", entries: [] },
        { section: "checkout", entries: [["checkoutText", "Place order"]] },
        { section: "secondary", entries: [["hasShowContinueShoppingField", "1"], ["showContinueShopping", "on"], ["continueShoppingText", "Keep browsing"]] },
        { section: "notes", entries: [["enableOrderNote", "on"], ["noteTitle", "Delivery instructions"]] },
        { section: "trust_badges", entries: [["badgesJson", JSON.stringify(badges)], ["belowCheckout", "on"]] },
        { section: "announcements", entries: [["timerBehavior", "1"], ["clearCartOnExpiry", "on"], ["minutes", "3"]] },
      ],
      added: [], toggles: [], resetDesign: false,
    });
    expect(result).toMatchObject({ ok: true });
    const saved = (await scope.cartTemplates.find(templateId))!;
    expect(saved.designJson).toMatchObject({ footerBgColor: "#fffafa", footerTextColor: "#123456", footerSpacingPx: 21, showDiscountRows: false });
    const config = (type: string) => saved.widgets.find((widget) => widget.widgetType === type)?.configJson;
    expect(config("CHECKOUT_BUTTON")).toMatchObject({ checkoutText: "Place order", continueShoppingText: "Keep browsing", showContinueShopping: true });
    expect(config("TRUST_BADGES")).toMatchObject({ badges, belowCheckout: true });
    expect(config("COUNTDOWN_TIMER")).toMatchObject({ clearCartOnExpiry: true, resetOnAdd: false, minutes: 3 });
    expect(config("CHECKOUT_ADDONS")).toMatchObject({ enableOrderNote: true, noteTitle: "Delivery instructions" });
  });

  it("rejects an invalid order without writing any part of the draft", async () => {
    const result = await save({
      forms: [{ section: "settings", entries: [["name", "Do not apply"], ["cartMode", "SLIDE_DRAWER"], ["status", "DRAFT"]] }],
      added: [],
      toggles: [{ type: "COUNTDOWN_TIMER", enabled: true }],
      resetDesign: false,
      order: ["CART_ITEMS", "CART_ITEMS"],
    });
    expect(result).toMatchObject({ error: "Invalid drawer module order." });
    const saved = (await scope.cartTemplates.find(templateId))!;
    expect(saved.name).toBe("Original cart");
    expect(saved.widgets.find((widget) => widget.widgetType === "COUNTDOWN_TIMER")?.enabled).toBe(false);
  });
});
