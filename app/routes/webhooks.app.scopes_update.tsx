import type { ActionFunctionArgs } from "react-router";

import db from "../db.server";
import { updateSessionScope } from "../modules/shops/sessions.server";
import { authenticate } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { payload, session, topic, shop } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);

  const current = payload.current as string[] | undefined;
  if (session && Array.isArray(current)) {
    await updateSessionScope(db, session.id, current);
  }
  return new Response();
};
