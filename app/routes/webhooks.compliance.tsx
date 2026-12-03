import type { ActionFunctionArgs } from "react-router";

import db from "../db.server";
import { redactShop } from "../modules/shops/lifecycle.server";
import {
  bodyMatchesShop,
  verifyWebhook,
} from "../modules/webhooks/verify.server";

/*
 * Mandatory privacy webhooks. Payloads can contain customer details, so only
 * the topic and shop are logged.
 *
 * The app stores no customer data yet. Whoever adds the Submission table
 * (Milestone 6) must extend both customer cases below in the same change.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, triggeredAt, payload } = await verifyWebhook(request);

  if (!bodyMatchesShop(payload, shop)) {
    console.warn(`Ignored ${topic} for ${shop}: body names another shop`);
    return new Response();
  }

  switch (topic) {
    case "CUSTOMERS_DATA_REQUEST":
    case "CUSTOMERS_REDACT":
      console.log(`Handled ${topic} for ${shop}: no customer data stored`);
      return new Response();
    case "SHOP_REDACT": {
      const result = await redactShop(db, shop, triggeredAt);
      console.log(`Handled ${topic} for ${shop}: ${result}`);
      return new Response();
    }
    default:
      return new Response(null, { status: 400 });
  }
};
