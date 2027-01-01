import type { PrismaClient, Shop } from "@prisma/client";

import type { AdminGraphqlClient } from "../products/shopify-products.server";

const DEVELOPMENT_STORE_CHECK_INTERVAL = 15 * 60_000;

export function needsDevelopmentStoreCheck(shop: Shop) {
  return (
    !shop.developmentStoreCheckedAt ||
    Date.now() - shop.developmentStoreCheckedAt.getTime() >=
      DEVELOPMENT_STORE_CHECK_INTERVAL
  );
}

export async function fetchShopIdentity(admin: AdminGraphqlClient) {
  const response = await admin.graphql(
    `#graphql
    query ConfiguraShopId {
      shop {
        id
        plan { partnerDevelopment }
      }
    }`,
  );
  if (!response.ok) return null;
  const body = (await response.json()) as {
    data?: { shop?: { id?: string; plan?: { partnerDevelopment?: boolean } } };
  };
  return body.data?.shop ?? null;
}

export async function refreshDevelopmentStore(
  db: PrismaClient,
  shop: Shop,
  readIdentity: () => ReturnType<typeof fetchShopIdentity>,
): Promise<Shop | null> {
  const checkedAt = new Date();
  const identity = await readIdentity().catch(() => null);
  const isDevelopmentStore = identity?.plan?.partnerDevelopment;
  if (
    identity?.id !== shop.shopifyGid ||
    typeof isDevelopmentStore !== "boolean"
  ) {
    return null;
  }

  const data = { isDevelopmentStore, developmentStoreCheckedAt: checkedAt };
  const { count } = await db.shop.updateMany({
    where: {
      id: shop.id,
      installedAt: shop.installedAt,
      uninstalledAt: null,
      OR: [
        { developmentStoreCheckedAt: null },
        { developmentStoreCheckedAt: { lte: checkedAt } },
      ],
    },
    data,
  });
  if (count) return { ...shop, ...data };
  return db.shop.findFirst({ where: { id: shop.id, uninstalledAt: null } });
}
