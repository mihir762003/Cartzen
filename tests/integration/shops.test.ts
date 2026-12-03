import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import db from "../../app/db.server";
import { ensureShop } from "../../app/modules/shops/lifecycle.server";
import { createShop, resetDatabase } from "../helpers/fixtures";

const SHOP = "alpha.myshopify.com";
const GID = "gid://shopify/Shop/alpha";
const gid = () => Promise.resolve(GID);

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

describe("ensureShop", () => {
  it("does not ask Shopify about a known shop", async () => {
    const shop = await createShop("alpha");
    const fetchGid = vi.fn(gid);

    await expect(ensureShop(db, SHOP, fetchGid)).resolves.toMatchObject({
      id: shop.id,
    });
    expect(fetchGid).not.toHaveBeenCalled();
  });

  it("records each visit", async () => {
    await createShop("alpha", { lastSeenAt: new Date(0) });

    await ensureShop(db, SHOP, gid);

    const stored = await db.shop.findUnique({ where: { domain: SHOP } });
    expect(stored!.lastSeenAt.getTime()).toBeGreaterThan(0);
  });

  it("reactivates a reinstalled shop and keeps its record", async () => {
    const before = await createShop("alpha", { installedAt: new Date(0) });
    await db.shop.update({
      where: { id: before.id },
      data: { uninstalledAt: new Date() },
    });

    const after = await ensureShop(db, SHOP, gid);

    expect(after.id).toBe(before.id);
    expect(after.uninstalledAt).toBeNull();
    expect(after.installedAt.getTime()).toBeGreaterThan(0);
  });

  it("follows the Shopify ID if the domain changes", async () => {
    const before = await createShop("alpha");

    const after = await ensureShop(db, "renamed.myshopify.com", gid);

    expect(after.id).toBe(before.id);
    expect(after.domain).toBe("renamed.myshopify.com");
  });

  it("creates one row when many requests arrive together", async () => {
    for (let round = 0; round < 10; round++) {
      await resetDatabase();
      const results = await Promise.all(
        Array.from({ length: 8 }, () => ensureShop(db, SHOP, gid)),
      );
      expect(new Set(results.map((shop) => shop.id)).size).toBe(1);
      expect(await db.shop.count()).toBe(1);
    }
  });

  it("stores nothing if the Shopify ID cannot be read", async () => {
    const failing = () => Promise.reject(new Error("no shop id"));

    await expect(ensureShop(db, SHOP, failing)).rejects.toThrow("no shop id");
    expect(await db.shop.count()).toBe(0);
  });
});
