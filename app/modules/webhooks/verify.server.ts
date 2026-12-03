import "@shopify/shopify-api/adapters/web-api";
import { shopifyApi, WebhookValidationErrorReason } from "@shopify/shopify-api";
import { apiVersion } from "../../shopify.server";

let api: ReturnType<typeof shopifyApi> | undefined;

function getApi() {
  if (!api) {
    const appUrl = new URL(process.env.SHOPIFY_APP_URL || "");
    api = shopifyApi({
      apiKey: process.env.SHOPIFY_API_KEY,
      apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
      apiVersion,
      hostName: appUrl.host,
      isEmbeddedApp: true,
    });
  }
  return api;
}

/**
 * Verifies a webhook's signature without loading or refreshing a session.
 *
 * Use this for webhooks that can arrive after an uninstall. The framework's
 * authenticate.webhook() first refreshes an expiring offline token, which
 * Shopify refuses once the app is removed, so the handler would never run.
 */
export async function verifyWebhook(request: Request) {
  if (request.method !== "POST") {
    throw new Response(null, { status: 405 });
  }
  const rawBody = await request.text();
  const result = await getApi().webhooks.validate({
    rawBody,
    rawRequest: request,
  });
  if (!result.valid) {
    // 401 for a bad signature is required for App Store review.
    const status =
      result.reason === WebhookValidationErrorReason.InvalidHmac ? 401 : 400;
    throw new Response(null, { status });
  }
  return {
    shop: result.domain,
    topic: result.topic,
    triggeredAt: result.triggeredAt,
    payload: JSON.parse(rawBody) as Record<string, unknown>,
  };
}

/**
 * The signature covers the body, not the headers. Before deleting anything,
 * check that a shop domain named in the body matches the one in the header.
 */
export function bodyMatchesShop(
  payload: Record<string, unknown>,
  shop: string,
): boolean {
  const named = payload.shop_domain ?? payload.myshopify_domain;
  return named === undefined || named === shop;
}
