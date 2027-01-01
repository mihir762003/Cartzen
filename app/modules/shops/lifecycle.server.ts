import { Prisma, type PrismaClient, type Shop } from "@prisma/client";

/** Shopify sends shop/redact this long after an uninstall. */
export const REDACT_DELAY_MS = 48 * 60 * 60 * 1000;

/*
 * Allowances for clock differences and requests still in flight at uninstall.
 * Redaction gets more room, in case Shopify sends it slightly early.
 */
export const UNINSTALL_TOLERANCE_MS = 60 * 1000;
export const REDACT_TOLERANCE_MS = 5 * 60 * 1000;

function parseTime(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? undefined : time;
}

/** Reads a shop inside the current transaction. SQLite serializes writes. */
async function readShop(tx: Prisma.TransactionClient, domain: string) {
  return tx.shop.findUnique({ where: { domain } });
}

/**
 * Returns the Shop row for an authenticated shop, creating or reactivating it
 * when needed, and records that the shop was seen. Only call this after Shopify
 * has authenticated the request.
 */
export async function ensureShop(
  db: PrismaClient,
  domain: string,
  fetchShopGid: () => Promise<string>,
): Promise<Shop> {
  const now = new Date();
  const existing = await db.shop.findUnique({ where: { domain } });
  if (existing && !existing.uninstalledAt) {
    const { count } = await db.shop.updateMany({
      where: { id: existing.id, uninstalledAt: null },
      data: { lastSeenAt: now },
    });
    // No match means a webhook changed the row just now: save it again below.
    if (count === 1) return { ...existing, lastSeenAt: now };
  }

  // Shopify's ID is the stable identifier, so match on it.
  const shopifyGid = await fetchShopGid();
  const save = () => {
    const time = new Date();
    const active = { installedAt: time, lastSeenAt: time };
    return db.shop.upsert({
      where: { shopifyGid },
      create: { domain, shopifyGid, ...active },
      update: {
        domain,
        uninstalledAt: null,
        isDevelopmentStore: null,
        developmentStoreCheckedAt: null,
        ...active,
      },
    });
  };

  try {
    return await save();
  } catch (error) {
    // Parallel requests can both try to create the row. The loser hits a
    // unique constraint; the row now exists, so the second attempt updates it.
    if (!isUniqueViolation(error)) throw error;
    return save();
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

/**
 * Handles app/uninstalled. Safe to run more than once.
 * A delivery older than the shop's last authenticated request is ignored, so a
 * late retry cannot sign out a shop that has reinstalled.
 */
export async function markUninstalled(
  db: PrismaClient,
  domain: string,
  triggeredAt?: string,
): Promise<"uninstalled" | "stale"> {
  const eventTime = parseTime(triggeredAt);

  return db.$transaction(async (tx) => {
    const shop = await readShop(tx, domain);

    if (
      shop &&
      eventTime &&
      shop.lastSeenAt.getTime() > eventTime.getTime() + UNINSTALL_TOLERANCE_MS
    ) {
      return "stale";
    }

    await tx.session.deleteMany({ where: { shop: domain } });
    await tx.shop.updateMany({
      where: { domain, uninstalledAt: null },
      data: { uninstalledAt: eventTime ?? new Date() },
    });
    return "uninstalled";
  });
}

/**
 * Handles shop/redact: deletes everything stored for the shop.
 * Skipped when the shop was active, or uninstalled again, after the uninstall
 * behind this request. A later uninstall brings its own shop/redact.
 */
export async function redactShop(
  db: PrismaClient,
  domain: string,
  triggeredAt?: string,
): Promise<"redacted" | "skipped-reinstalled"> {
  const eventTime = parseTime(triggeredAt) ?? new Date();
  const uninstallTime = eventTime.getTime() - REDACT_DELAY_MS;

  return db.$transaction(async (tx) => {
    const shop = await readShop(tx, domain);

    if (shop) {
      const latest = shop.uninstalledAt ?? shop.lastSeenAt;
      if (latest.getTime() > uninstallTime + REDACT_TOLERANCE_MS) {
        return "skipped-reinstalled";
      }
    }

    // Deleting the Shop row cascades to every table that belongs to it.
    await tx.session.deleteMany({ where: { shop: domain } });
    await tx.shop.deleteMany({ where: { domain } });
    return "redacted";
  });
}
