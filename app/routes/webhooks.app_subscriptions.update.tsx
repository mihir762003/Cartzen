import type { ActionFunctionArgs } from "react-router";

import db from "../db.server";
import { applyActiveSubscriptions } from "../modules/billing/billing.server";
import { shopScope } from "../modules/tenancy/shop-scope.server";
import { authenticate } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, shop, topic } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);

  const record = await db.shop.findUnique({ where: { domain: shop }, select: { id: true } });
  if (!admin || !record) return new Response();

  const response = await admin.graphql(
    `#graphql
    query CartzenActiveSubscriptions {
      currentAppInstallation {
        activeSubscriptions { name status }
      }
    }`,
  );
  const body = (await response.json()) as {
    data?: { currentAppInstallation?: { activeSubscriptions?: Array<{ name: string; status: string }> } };
  };
  const subscriptions = body.data?.currentAppInstallation?.activeSubscriptions;
  // A failed query must not downgrade anyone; Shopify retries on a non-2xx reply.
  if (!subscriptions) return new Response(null, { status: 500 });

  await applyActiveSubscriptions(shopScope(db, record.id), subscriptions);
  return new Response();
};
