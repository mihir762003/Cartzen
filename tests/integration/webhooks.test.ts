import { afterAll, beforeEach, describe, expect, it } from "vitest";

import db from "../../app/db.server";
import { action as scopesUpdate } from "../../app/routes/webhooks.app.scopes_update";
import { action as uninstalled } from "../../app/routes/webhooks.app.uninstalled";
import { action as compliance } from "../../app/routes/webhooks.compliance";
import { authenticate } from "../../app/shopify.server";
import {
  createSession,
  createShop,
  resetDatabase,
  webhookRequest,
} from "../helpers/fixtures";
import { calls, fakeShopify, json } from "../helpers/network";

type Action = typeof uninstalled;

/** Runs a route action and returns the response, whether returned or thrown. */
async function send(action: Action, request: Request): Promise<Response> {
  try {
    return await action({ request } as Parameters<Action>[0]);
  } catch (thrown) {
    if (thrown instanceof Response) return thrown;
    throw thrown;
  }
}

const A = "alpha.myshopify.com";
const B = "beta.myshopify.com";
const HOUR = 3_600_000;

const sessions = (shop: string) => db.session.count({ where: { shop } });
const shopRow = (domain: string) => db.shop.findUnique({ where: { domain } });

beforeEach(async () => {
  await resetDatabase();
  const installedAt = new Date(Date.now() - 100 * HOUR);
  for (const name of ["alpha", "beta"]) {
    const shop = await createShop(name, {
      installedAt,
      lastSeenAt: installedAt,
    });
    await db.shopMember.create({
      data: { shopId: shop.id, shopifyUserId: "1", role: "OWNER" },
    });
    await createSession(shop.domain);
  }
});

afterAll(() => db.$disconnect());

const routes: [string, Action, string][] = [
  ["app/uninstalled", uninstalled, "app/uninstalled"],
  ["app/scopes_update", scopesUpdate, "app/scopes_update"],
  ["compliance", compliance, "shop/redact"],
];

describe.each(routes)("%s signature checks", (_name, action, topic) => {
  const unchanged = async () => {
    expect((await shopRow(A))?.uninstalledAt).toBeNull();
    const session = await db.session.findFirst({ where: { shop: A } });
    expect(session?.scope).toBe("write_products");
  };

  it("answers 401 to a bad signature and changes nothing", async () => {
    const request = webhookRequest({
      topic,
      shop: A,
      secret: "wrong",
      payload: { current: ["read_orders"] },
    });
    expect((await send(action, request)).status).toBe(401);
    await unchanged();
  });

  it("answers 400 when headers are missing", async () => {
    // Correctly signed, so only the other headers are at fault.
    const signed = webhookRequest({ topic, shop: A });
    const request = new Request(signed.url, {
      method: "POST",
      body: await signed.text(),
      headers: {
        "x-shopify-hmac-sha256": signed.headers.get("x-shopify-hmac-sha256")!,
      },
    });
    expect((await send(action, request)).status).toBe(400);
    await unchanged();
  });

  it("answers 405 to a method other than POST", async () => {
    const request = new Request("https://app.example.test/webhooks", {
      method: "PUT",
    });
    expect((await send(action, request)).status).toBe(405);
  });
});

describe("app/uninstalled", () => {
  const topic = "app/uninstalled";

  it("marks the shop and removes only its sessions", async () => {
    const request = webhookRequest({ topic, shop: A });
    expect((await send(uninstalled, request)).status).toBe(200);

    expect((await shopRow(A))?.uninstalledAt).toBeInstanceOf(Date);
    expect(await sessions(A)).toBe(0);
    expect((await shopRow(B))?.uninstalledAt).toBeNull();
    expect(await sessions(B)).toBe(1);
  });

  it("is safe to receive twice", async () => {
    await send(uninstalled, webhookRequest({ topic, shop: A }));
    const first = (await shopRow(A))?.uninstalledAt;
    const again = webhookRequest({ topic, shop: A });
    expect((await send(uninstalled, again)).status).toBe(200);
    expect((await shopRow(A))?.uninstalledAt).toEqual(first);
  });

  it("works with an expired token, without calling Shopify", async () => {
    await createSession(A, -HOUR);
    const request = webhookRequest({ topic, shop: A });

    expect((await send(uninstalled, request)).status).toBe(200);
    expect(await sessions(A)).toBe(0);
    expect(calls).toHaveLength(0);
  });

  // Why the route does not use authenticate.webhook(). If this starts failing
  // after a library upgrade, the custom verification can be reconsidered.
  it("documents that authenticate.webhook fails in that case", async () => {
    await createSession(A, -HOUR);
    fakeShopify(() => json({ error: "invalid_request" }, 400));

    await expect(
      authenticate.webhook(webhookRequest({ topic, shop: A })),
    ).rejects.toMatchObject({ status: 500 });
  });

  it("ignores a delivery older than the last visit", async () => {
    const request = webhookRequest({
      topic,
      shop: A,
      triggeredAt: new Date(Date.now() - 200 * HOUR),
    });
    expect((await send(uninstalled, request)).status).toBe(200);
    expect((await shopRow(A))?.uninstalledAt).toBeNull();
    expect(await sessions(A)).toBe(1);
  });

  it("ignores a signed body that names another shop", async () => {
    const request = webhookRequest({
      topic,
      shop: A,
      payload: { myshopify_domain: B },
    });
    expect((await send(uninstalled, request)).status).toBe(200);
    expect(await sessions(A)).toBe(1);
    expect(await sessions(B)).toBe(1);
  });

  it("rejects another topic", async () => {
    const request = webhookRequest({ topic: "shop/redact", shop: A });
    expect((await send(uninstalled, request)).status).toBe(400);
    expect(await sessions(A)).toBe(1);
  });
});

describe("compliance webhooks", () => {
  it.each(["customers/data_request", "customers/redact"])(
    "acknowledges %s",
    async (topic) => {
      const request = webhookRequest({
        topic,
        shop: A,
        payload: { shop_domain: A, customer: { email: "a@example.test" } },
      });
      expect((await send(compliance, request)).status).toBe(200);
      expect(await shopRow(A)).not.toBeNull();
    },
  );

  const redact = (payload: Record<string, unknown> = { shop_domain: A }) =>
    webhookRequest({ topic: "shop/redact", shop: A, payload });

  it("deletes an uninstalled shop's data and nothing else", async () => {
    await db.shop.update({
      where: { domain: A },
      data: { uninstalledAt: new Date(Date.now() - 48 * HOUR) },
    });

    expect((await send(compliance, redact())).status).toBe(200);

    expect(await shopRow(A)).toBeNull();
    expect(await sessions(A)).toBe(0);
    expect(await db.shopMember.count()).toBe(1);
    expect(await shopRow(B)).not.toBeNull();
    expect(await sessions(B)).toBe(1);
  });

  it("still deletes if the uninstall webhook never arrived", async () => {
    expect((await send(compliance, redact())).status).toBe(200);
    expect(await shopRow(A)).toBeNull();
  });

  it("keeps a shop that was used since the uninstall", async () => {
    await db.shop.update({
      where: { domain: A },
      data: { lastSeenAt: new Date(Date.now() - HOUR) },
    });

    expect((await send(compliance, redact())).status).toBe(200);
    expect(await shopRow(A)).not.toBeNull();
    expect(await sessions(A)).toBe(1);
  });

  it("keeps a shop whose uninstall is more recent than the request", async () => {
    // Uninstalled, reinstalled, uninstalled again: this is the older request.
    await db.shop.update({
      where: { domain: A },
      data: { uninstalledAt: new Date(Date.now() - HOUR) },
    });

    expect((await send(compliance, redact())).status).toBe(200);
    expect(await shopRow(A)).not.toBeNull();
  });

  it("is safe for an unknown shop", async () => {
    await send(compliance, redact());
    expect((await send(compliance, redact())).status).toBe(200);
  });

  it("ignores a signed body that names another shop", async () => {
    const request = redact({ shop_domain: B });
    expect((await send(compliance, request)).status).toBe(200);
    expect(await shopRow(A)).not.toBeNull();
    expect(await shopRow(B)).not.toBeNull();
  });
});

describe("app/scopes_update", () => {
  it("stores the new scopes for that shop only", async () => {
    const request = webhookRequest({
      topic: "app/scopes_update",
      shop: A,
      payload: { current: ["write_products", "read_orders"] },
    });
    expect((await send(scopesUpdate, request)).status).toBe(200);

    const scope = async (shop: string) =>
      (await db.session.findFirst({ where: { shop } }))?.scope;
    expect(await scope(A)).toBe("write_products,read_orders");
    expect(await scope(B)).toBe("write_products");
  });
});
