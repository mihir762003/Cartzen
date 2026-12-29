import { afterAll, beforeEach, describe, expect, it } from "vitest";

import db from "../../app/db.server";
import { action as dashboardAction, loader } from "../../app/routes/app._index";
import { action as uninstalled } from "../../app/routes/webhooks.app.uninstalled";
import { action as compliance } from "../../app/routes/webhooks.compliance";
import {
  createShop,
  createSession,
  resetDatabase,
  sessionToken,
  webhookRequest,
} from "../helpers/fixtures";
import { calls, fakeShopify, json } from "../helpers/network";

const SHOP = "alpha.myshopify.com";
const GID = "gid://shopify/Shop/1";

function fakeInstallResponses() {
  fakeShopify((url) => {
    if (url === `https://${SHOP}/admin/oauth/access_token`) {
      return json({
        access_token: "new-access-token",
        scope: "write_products",
        expires_in: 3600,
        refresh_token: "new-refresh-token",
        refresh_token_expires_in: 7_776_000,
      });
    }
    if (url.startsWith(`https://${SHOP}/admin/api/`)) {
      return json({ data: { shop: { id: GID } } });
    }
    return json({}, 404);
  });
}

function openApp(token = sessionToken(SHOP), query = "") {
  const request = new Request(`https://app.example.test/app${query}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  return loader({ request } as Parameters<typeof loader>[0]);
}

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

describe("opening the app", () => {
  it("exchanges for an expiring token and creates the Shop row", async () => {
    fakeInstallResponses();

    await expect(openApp()).resolves.toMatchObject({
      domain: SHOP,
      summary: {
        totalTemplates: 0,
        activeTemplates: 0,
        cartOpens: 0,
      },
    });

    const exchange = calls.find((c) => c.url.endsWith("/oauth/access_token"));
    expect(JSON.parse(exchange!.body)).toMatchObject({ expiring: "1" });

    const session = await db.session.findUnique({
      where: { id: `offline_${SHOP}` },
    });
    expect(session?.refreshToken).toBe("new-refresh-token");
    expect(session?.expires).toBeInstanceOf(Date);

    await expect(
      db.shop.findUnique({ where: { domain: SHOP } }),
    ).resolves.toMatchObject({ shopifyGid: GID, uninstalledAt: null });
  });

  it("reuses the saved session and only fetches shop currency once installed", async () => {
    fakeInstallResponses();
    await openApp();
    calls.length = 0;

    await openApp();

    expect(calls.map(({ body }) => JSON.parse(body).query)).toEqual([
      expect.stringContaining("query ICartShopCurrency"),
    ]);
  });

  it("creates a draft from the dashboard without publishing it", async () => {
    fakeInstallResponses();
    await openApp();
    calls.length = 0;

    const request = new Request("https://app.example.test/app", {
      method: "POST",
      headers: { authorization: `Bearer ${sessionToken(SHOP)}` },
      body: new URLSearchParams({ intent: "quick-create" }),
    });
    const result = await dashboardAction({ request } as Parameters<typeof dashboardAction>[0]);
    const cart = await db.cartTemplate.findFirstOrThrow();

    expect(cart.status).toBe("DRAFT");
    expect(cart.isDefault).toBe(false);
    expect(result).toMatchObject({ status: 302 });
    expect((result as Response).headers.get("Location")).toBe(`/app/carts/${cart.id}`);
    expect(calls).toHaveLength(0);
  });

  it("includes older cart views in the 90-day reporting window", async () => {
    fakeInstallResponses();
    await openApp();
    const shop = await db.shop.findUniqueOrThrow({ where: { domain: SHOP } });
    const fortyDaysAgo = new Date();
    fortyDaysAgo.setUTCDate(fortyDaysAgo.getUTCDate() - 40);
    await db.cartAnalyticsEvent.create({
      data: { shopId: shop.id, eventType: "CART_OPEN", createdAt: fortyDaysAgo },
    });

    await expect(openApp(sessionToken(SHOP), "?days=30")).resolves.toMatchObject({
      days: 30,
      summary: { cartOpens: 0 },
    });
    await expect(openApp(sessionToken(SHOP), "?days=90")).resolves.toMatchObject({
      days: 90,
      summary: { cartOpens: 1 },
    });
  });

  it("ignores a shop named in the URL", async () => {
    fakeInstallResponses();

    const result = openApp(sessionToken(SHOP), "?shop=beta.myshopify.com");

    await expect(result).resolves.toMatchObject({ domain: SHOP });
    expect(await db.shop.count()).toBe(1);
  });

  it("rejects a forged session token", async () => {
    await expect(openApp(sessionToken(SHOP, "forged"))).rejects.toMatchObject({
      status: 401,
    });
    expect(calls).toHaveLength(0);
    expect(await db.shop.count()).toBe(0);
  });
});

// The uninstall notice never arrives, the merchant reinstalls, and Shopify's
// messages about the old uninstall show up afterwards.
describe.each([
  ["an unexpired", 3_600_000],
  ["an expired", -3_600_000],
])("late webhooks after a reinstall with %s old session", (_name, expiry) => {
  const HOUR = 3_600_000;
  const ago = (hours: number) => new Date(Date.now() - hours * HOUR);

  beforeEach(async () => {
    await createShop("alpha", {
      installedAt: ago(500),
      lastSeenAt: ago(100),
    });
    await createSession(SHOP, expiry);
    fakeInstallResponses();
    await openApp();
  });

  const stillInstalled = async () => {
    await expect(
      db.shop.findUnique({ where: { domain: SHOP } }),
    ).resolves.toMatchObject({ uninstalledAt: null });
    expect(await db.session.count({ where: { shop: SHOP } })).toBe(1);
  };

  it("ignores the old app/uninstalled", async () => {
    const request = webhookRequest({
      topic: "app/uninstalled",
      shop: SHOP,
      triggeredAt: ago(50),
    });

    await uninstalled({ request } as Parameters<typeof uninstalled>[0]);

    await stillInstalled();
  });

  it("keeps the data on the old shop/redact", async () => {
    // Sent 48 hours after an uninstall that happened 50 hours ago.
    const request = webhookRequest({
      topic: "shop/redact",
      shop: SHOP,
      payload: { shop_domain: SHOP },
      triggeredAt: ago(2),
    });

    await compliance({ request } as Parameters<typeof compliance>[0]);

    await stillInstalled();
  });
});
