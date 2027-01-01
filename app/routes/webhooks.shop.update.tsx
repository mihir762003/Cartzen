import type { ActionFunctionArgs } from "react-router";

import db from "../db.server";
import {
  fetchShopIdentity,
  refreshDevelopmentStore,
} from "../modules/shops/development-store.server";
import { authenticate } from "../shopify.server";

export async function action({ request }: ActionFunctionArgs) {
  const { admin, shop } = await authenticate.webhook(request);
  if (!admin) return new Response();

  const record = await db.shop.findUnique({ where: { domain: shop } });
  if (!record || record.uninstalledAt) return new Response();

  const checked = await refreshDevelopmentStore(db, record, () =>
    fetchShopIdentity(admin),
  );
  return new Response(null, { status: checked ? 200 : 503 });
}
