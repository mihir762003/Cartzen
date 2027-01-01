import db from "../../db.server";
import { authenticate } from "../../shopify.server";
import { shopScope } from "../tenancy/shop-scope.server";
import {
  fetchShopIdentity,
  needsDevelopmentStoreCheck,
  refreshDevelopmentStore,
} from "./development-store.server";
import { ensureShop } from "./lifecycle.server";

/**
 * The entry point for every admin route that reads or writes shop data.
 * The shop comes only from the verified Shopify session, never from a URL
 * parameter, form field or header supplied by the browser.
 */
export async function requireShop(request: Request) {
  const { admin, session, billing, scopes } = await authenticate.admin(request);

  let identity: ReturnType<typeof fetchShopIdentity> | undefined;
  const readIdentity = () => (identity ??= fetchShopIdentity(admin));
  let shop = await ensureShop(db, session.shop, async () => {
    const id = (await readIdentity())?.id;
    if (!id) throw new Error(`Could not read the shop ID for ${session.shop}`);
    return id;
  });
  if (needsDevelopmentStoreCheck(shop)) {
    shop = (await refreshDevelopmentStore(db, shop, readIdentity)) ?? shop;
  }

  return {
    admin,
    session,
    billing,
    scopes,
    shop,
    scope: shopScope(db, shop.id),
    clearCachedSessions: () =>
      db.session.deleteMany({ where: { shop: session.shop } }),
  };
}
