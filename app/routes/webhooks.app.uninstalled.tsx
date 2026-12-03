import type { ActionFunctionArgs } from "react-router";

import db from "../db.server";
import { markUninstalled } from "../modules/shops/lifecycle.server";
import {
  bodyMatchesShop,
  verifyWebhook,
} from "../modules/webhooks/verify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, triggeredAt, payload } = await verifyWebhook(request);
  if (topic !== "APP_UNINSTALLED") return new Response(null, { status: 400 });

  if (!bodyMatchesShop(payload, shop)) {
    console.warn(`Ignored ${topic} for ${shop}: body names another shop`);
    return new Response();
  }

  const result = await markUninstalled(db, shop, triggeredAt);
  console.log(`Handled ${topic} for ${shop}: ${result}`);
  return new Response();
};
