import { createHmac, randomUUID } from "node:crypto";
import { Session } from "@shopify/shopify-api";

import db from "../../app/db.server";
import { sessionStorage } from "../../app/shopify.server";

export async function resetDatabase() {
  await db.$transaction([
    db.cartAnalyticsEvent.deleteMany(),
    db.cartDiscountSync.deleteMany(),
    db.cartWidget.deleteMany(),
    db.cartTemplate.deleteMany(),
    db.subscription.deleteMany(),
    db.shopMember.deleteMany(),
    db.shop.deleteMany(),
    db.session.deleteMany(),
  ]);
}

export function createShop(
  name: string,
  data: { installedAt?: Date; lastSeenAt?: Date } = {},
) {
  return db.shop.create({
    data: {
      domain: `${name}.myshopify.com`,
      shopifyGid: `gid://shopify/Shop/${name}`,
      ...data,
    },
  });
}

/** Stores an offline session as the app would after a token exchange. */
export async function createSession(shop: string, expiresInMs = 3_600_000) {
  const session = new Session({
    id: `offline_${shop}`,
    shop,
    state: "",
    isOnline: false,
    scope: "write_products",
    accessToken: "test-access-token",
    expires: new Date(Date.now() + expiresInMs),
    refreshToken: "test-refresh-token",
    refreshTokenExpires: new Date(Date.now() + 30 * 24 * 3_600_000),
  });
  await sessionStorage.storeSession(session);
}

export function webhookRequest(options: {
  topic: string;
  shop: string;
  payload?: Record<string, unknown>;
  secret?: string;
  triggeredAt?: Date;
}) {
  const body = JSON.stringify(options.payload ?? {});
  const hmac = createHmac(
    "sha256",
    options.secret ?? process.env.SHOPIFY_API_SECRET!,
  )
    .update(body)
    .digest("base64");

  return new Request("https://app.example.test/webhooks", {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "x-shopify-hmac-sha256": hmac,
      "x-shopify-topic": options.topic,
      "x-shopify-shop-domain": options.shop,
      "x-shopify-api-version": "2026-10",
      "x-shopify-webhook-id": randomUUID(),
      "x-shopify-triggered-at": (
        options.triggeredAt ?? new Date()
      ).toISOString(),
    },
  });
}

const base64url = (value: string | Buffer) =>
  Buffer.from(value).toString("base64url");

/** A session token like the one App Bridge sends with each admin request. */
export function sessionToken(shop: string, secret?: string) {
  const now = Math.floor(Date.now() / 1000);
  const head = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const claims = base64url(
    JSON.stringify({
      iss: `https://${shop}/admin`,
      dest: `https://${shop}`,
      aud: process.env.SHOPIFY_API_KEY,
      sub: "1",
      exp: now + 60,
      nbf: now - 5,
      iat: now - 5,
      jti: randomUUID(),
      sid: "test-sid",
    }),
  );
  const signature = createHmac(
    "sha256",
    secret ?? process.env.SHOPIFY_API_SECRET!,
  )
    .update(`${head}.${claims}`)
    .digest("base64url");
  return `${head}.${claims}.${signature}`;
}
