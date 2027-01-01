import type { ActionFunctionArgs } from "react-router";

import db from "../db.server";
import { applyActiveSubscriptions, isBillingTestMode } from "../modules/billing/billing.server";
import { shopScope } from "../modules/tenancy/shop-scope.server";
import { authenticate } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, shop, topic } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);

  const record = await db.shop.findUnique({
    where: { domain: shop },
    select: { id: true, isDevelopmentStore: true },
  });
  if (!admin || !record || record.isDevelopmentStore) return new Response();

  const response = await admin.graphql(
    `#graphql
    query CartzenActiveSubscriptions {
      currentAppInstallation {
        activeSubscriptions { name status test }
      }
    }`,
  );
  const body = (await response.json()) as {
    data?: { currentAppInstallation?: { activeSubscriptions?: Array<{ name: string; status: string; test?: boolean }> } };
  };
  const subscriptions = body.data?.currentAppInstallation?.activeSubscriptions;
  // A failed query must not downgrade anyone; Shopify retries on a non-2xx reply.
  if (!subscriptions) return new Response(null, { status: 500 });

  const eligibleSubscriptions = isBillingTestMode()
    ? subscriptions
    : subscriptions.filter((subscription) => !subscription.test);
  await applyActiveSubscriptions(shopScope(db, record.id), eligibleSubscriptions);
  return new Response();
};
