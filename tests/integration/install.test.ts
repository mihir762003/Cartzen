import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import db from "../../app/db.server";
import { checkTotalCartLimit } from "../../app/modules/billing/billing.server";
import { getShopEntitlements } from "../../app/modules/entitlements/entitlements.server";
import { shopScope } from "../../app/modules/tenancy/shop-scope.server";
import { action as dashboardAction, loader } from "../../app/routes/app._index";
import { action as planAction, loader as planLoader } from "../../app/routes/app.plan";
import { action as uninstalled } from "../../app/routes/webhooks.app.uninstalled";
import { action as subscriptionUpdated } from "../../app/routes/webhooks.app_subscriptions.update";
import { action as compliance } from "../../app/routes/webhooks.compliance";
import { action as shopUpdated } from "../../app/routes/webhooks.shop.update";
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

function fakeInstallResponses(partnerDevelopment = false) {
  fakeShopify((url, body) => {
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
      if (JSON.parse(body).query.includes("query appSubscription(")) return fakeSubscriptions([]);
      return json({
        data: {
          shop: {
            id: GID,
            plan: { partnerDevelopment, publicDisplayName: "Basic" },
          },
        },
      });
    }
    return json({}, 404);
  });
}

function fakeSubscriptions(
  activeSubscriptions: Array<{
    id: string;
    name: string;
    status: string;
    test: boolean;
  }>,
) {
  return json({
    data: {
      currentAppInstallation: {
        activeSubscriptions,
        oneTimePurchases: {
          edges: [],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      },
    },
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

  it("activates free development access and only requests test subscriptions", async () => {
    fakeInstallResponses(true);
    await openApp();
    const shop = await db.shop.findUniqueOrThrow({ where: { domain: SHOP } });
    const scope = shopScope(db, shop.id);
    expect(shop.isDevelopmentStore).toBe(true);
    expect((await getShopEntitlements(scope)).plan.tier).toBe("DEVELOPMENT");
    expect(await scope.customCss.save(".cart { color: red; }")).toMatchObject({
      ok: true,
    });
    for (const name of ["First", "Second"]) {
      await scope.cartTemplates.create({ name, cartMode: "SLIDE_DRAWER" });
    }
    await expect(checkTotalCartLimit(scope)).resolves.toEqual({
      allowed: true,
    });

    calls.length = 0;
    const headers = { authorization: `Bearer ${sessionToken(SHOP)}` };
    await expect(
      planLoader({
        request: new Request("https://app.example.test/app/plan", { headers }),
      } as Parameters<typeof planLoader>[0]),
    ).resolves.toMatchObject({
      isDevelopmentStore: true,
      activeShopifySub: null,
      subscribedTier: null,
      usageSnapshot: { limits: { totalCarts: null } },
    });
    expect(calls).toHaveLength(1);
    calls.length = 0;

    fakeShopify(() => json({
      data: {
        appSubscriptionCreate: {
          confirmationUrl: `https://${SHOP}/admin/charges/test`,
          appSubscription: { id: "gid://shopify/AppSubscription/1", test: true },
          userErrors: [],
        },
      },
    }));
    vi.stubEnv("SHOPIFY_BILLING_TEST", "false");
    try {
      await expect(
        planAction({
          request: new Request("https://app.example.test/app/plan", {
            method: "POST",
            headers,
            body: new URLSearchParams({ intent: "switch-plan", planTier: "PRO" }),
          }),
        } as Parameters<typeof planAction>[0]),
      ).rejects.toBeInstanceOf(Response);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(JSON.parse(calls[0].body).variables).toMatchObject({ name: "Cartzen Pro", test: true });

    calls.length = 0;
    const update = await subscriptionUpdated({
      request: webhookRequest({ topic: "app_subscriptions/update", shop: SHOP }),
    } as Parameters<typeof subscriptionUpdated>[0]);
    expect(update.status).toBe(200);
    expect(calls).toHaveLength(0);
    expect(await db.subscription.count()).toBe(0);
  });

  it.each([true, false])(
    "cancels only the verified Shopify subscription (development store: %s)",
    async (developmentStore) => {
      fakeInstallResponses(developmentStore);
      await openApp();
      const subscription = {
        id: "gid://shopify/AppSubscription/51",
        name: "Cartzen Growth",
        status: "ACTIVE",
        test: developmentStore,
      };
      let active = true;
      fakeShopify((_url, body) => {
        const { query, variables } = JSON.parse(body);
        if (query.includes("mutation appSubscriptionCancel")) {
          expect(variables).toMatchObject({
            id: subscription.id,
            prorate: true,
          });
          active = false;
          return json({
            data: {
              appSubscriptionCancel: {
                appSubscription: { ...subscription, status: "CANCELLED" },
                userErrors: [],
              },
            },
          });
        }
        return fakeSubscriptions(active ? [subscription] : []);
      });

      const url = "https://app.example.test/app/plan";
      const headers = { authorization: `Bearer ${sessionToken(SHOP)}` };
      const loadPlan = () =>
        planLoader({ request: new Request(url, { headers }) } as Parameters<
          typeof planLoader
        >[0]);
      const cancelPlan = (subscriptionId: string) =>
        planAction({
          request: new Request(url, {
            method: "POST",
            headers,
            body: new URLSearchParams({
              intent: "cancel-plan",
              subscriptionId,
            }),
          }),
        } as Parameters<typeof planAction>[0]);

      await expect(loadPlan()).resolves.toMatchObject({
        subscribedTier: "GROWTH",
        activeShopifySub: subscription,
      });
      await expect(
        cancelPlan("gid://shopify/AppSubscription/99"),
      ).resolves.toHaveProperty("error");
      expect(active).toBe(true);
      await expect(cancelPlan(subscription.id)).resolves.toMatchObject({
        ok: true,
      });
      await expect(loadPlan()).resolves.toMatchObject({
        isDevelopmentStore: developmentStore,
        currentTier: "FREE",
        subscribedTier: null,
        activeShopifySub: null,
      });
    },
  );

  it("restores the stored subscription when Shopify reports a store is no longer in development", async () => {
    fakeInstallResponses(true);
    await openApp();
    const shop = await db.shop.findUniqueOrThrow({ where: { domain: SHOP } });
    const scope = shopScope(db, shop.id);
    await scope.subscription.setPlan("STARTER");

    fakeInstallResponses(false);
    const response = await shopUpdated({
      request: webhookRequest({ topic: "shop/update", shop: SHOP }),
    } as Parameters<typeof shopUpdated>[0]);

    expect(response.status).toBe(200);
    expect((await getShopEntitlements(scope)).plan.tier).toBe("STARTER");
    await expect(
      scope.customCss.save(".cart { color: blue; }"),
    ).resolves.toMatchObject({ ok: false });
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
