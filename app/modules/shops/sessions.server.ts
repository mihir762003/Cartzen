import type { PrismaClient } from "@prisma/client";

/** Stores the scopes Shopify reports after a merchant changes them. */
export async function updateSessionScope(
  db: PrismaClient,
  sessionId: string,
  scopes: string[],
): Promise<void> {
  // updateMany: the session may already be gone, which is not an error.
  await db.session.updateMany({
    where: { id: sessionId },
    data: { scope: scopes.join(",") },
  });
}
