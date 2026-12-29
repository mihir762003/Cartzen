import type { ActionFunctionArgs } from "react-router";

import db from "../db.server";
import { extractWebhookOrderAttribution } from "../modules/analytics/orders.server";
import { shopScope } from "../modules/tenancy/shop-scope.server";
import {
  bodyMatchesShop,
  verifyWebhook,
} from "../modules/webhooks/verify.server";

/** Shopify keeps an abandoned cart for two weeks. */
const ADD_TO_ORDER_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await verifyWebhook(request);

  if (!bodyMatchesShop(payload, shop)) {
    console.warn(`Ignored ${topic} for ${shop}: body names another shop`);
    return new Response();
  }

  if (topic !== "ORDERS_CREATE") {
    return new Response(null, { status: 400 });
  }

  const shopRow = await db.shop.findUnique({
    where: { domain: shop },
    select: { id: true },
  });
  if (!shopRow) {
    return new Response();
  }

  const scope = shopScope(db, shopRow.id);
  const icartMeta = await scope.icartMeta.get();
  const knownCodes = icartMeta.triggeredDiscounts.map((d) => d.code);
  const attribution = extractWebhookOrderAttribution(payload, knownCodes);

  if (!attribution.attributedToCartzen || !attribution.orderId) {
    return new Response();
  }

  let resolvedTemplateId: string | null = null;
  if (attribution.templateId) {
    const found = await scope.cartTemplates.find(attribution.templateId);
    if (found) resolvedTemplateId = found.id;
  }
  if (!resolvedTemplateId) {
    const active = await scope.cartTemplates.listActive();
    resolvedTemplateId = active[0]?.id ?? null;
  }

  // Deduplicate webhook retries per order using upsellProductId marker
  const orderMarker = `order:${attribution.orderId}`;
  const existingForOrder = await db.cartAnalyticsEvent.findFirst({
    where: {
      shopId: shopRow.id,
      upsellProductId: { endsWith: orderMarker },
    },
    select: { id: true },
  });
  if (existingForOrder) {
    return new Response();
  }

  // The storefront already logged most of these when they were added to the cart.
  // Claim those events and give them the ordered revenue, so nothing counts twice.
  const addedSince = new Date(Date.now() - ADD_TO_ORDER_WINDOW_MS);
  const items = [
    ...attribution.addonItems.map((item) => ({ ...item, prefix: "addon:" })),
    ...attribution.upsellItems.map((item) => ({ ...item, prefix: "" })),
  ];
  for (const item of items) {
    const added = await db.cartAnalyticsEvent.findMany({
      where: {
        shopId: shopRow.id,
        eventType: "UPSELL_ADD",
        upsellProductId: {
          in: [
            `${item.prefix}${item.variantId}`,
            `${item.prefix}gid://shopify/ProductVariant/${item.variantId}`,
          ],
        },
        createdAt: { gte: addedSince },
      },
      orderBy: { createdAt: "desc" },
      take: item.quantity,
      select: { id: true },
    });
    for (const [index, event] of added.entries()) {
      await db.cartAnalyticsEvent.update({
        where: { id: event.id },
        data: {
          upsellProductId: item.upsellProductId,
          revenueCents: index === 0 ? item.revenueCents : 0,
        },
      });
    }
    if (added.length === 0) {
      await scope.cartAnalytics.recordEvent({
        templateId: resolvedTemplateId,
        eventType: "UPSELL_ADD",
        upsellProductId: item.upsellProductId,
        revenueCents: item.revenueCents,
      });
    }
  }

  const tenMinsAgo = new Date(Date.now() - 10 * 60 * 1000);
  const recentCheckoutClick = await db.cartAnalyticsEvent.findFirst({
    where: {
      shopId: shopRow.id,
      eventType: "CHECKOUT_CLICK",
      createdAt: { gte: tenMinsAgo },
    },
    select: { id: true },
  });
  if (!recentCheckoutClick) {
    await scope.cartAnalytics.recordEvent({
      templateId: resolvedTemplateId,
      eventType: "CHECKOUT_CLICK",
      upsellProductId: orderMarker,
    });
  }

  return new Response();
};
