import { afterAll, beforeEach, describe, expect, it } from "vitest";

import db from "../../app/db.server";
import { shopScope } from "../../app/modules/tenancy/shop-scope.server";
import { createShop, resetDatabase } from "../helpers/fixtures";

let a: ReturnType<typeof shopScope>;
let b: ReturnType<typeof shopScope>;

beforeEach(async () => {
  await resetDatabase();
  a = shopScope(db, (await createShop("alpha")).id);
  b = shopScope(db, (await createShop("beta")).id);
  await b.members.save("100", "OWNER");
});

afterAll(() => db.$disconnect());

const bRole = async () => (await b.members.find("100"))?.role;

describe("shop isolation", () => {
  it("lists only the shop's own members", async () => {
    await a.members.save("200", "MERCHANT");

    expect((await a.members.list()).map((m) => m.shopifyUserId)).toEqual([
      "200",
    ]);
  });

  it("cannot read another shop's member", async () => {
    await expect(a.members.find("100")).resolves.toBeNull();
  });

  it("cannot change another shop's member", async () => {
    // The same user ID creates a separate record in shop A.
    await a.members.save("100", "MERCHANT");

    await expect(bRole()).resolves.toBe("OWNER");
    expect(await db.shopMember.count()).toBe(2);
  });

  it("cannot delete another shop's member", async () => {
    await expect(a.members.remove("100")).resolves.toBe(false);
    await expect(bRole()).resolves.toBe("OWNER");
  });

  it("refuses an empty shop ID", () => {
    expect(() => shopScope(db, "")).toThrow();
    expect(() => shopScope(db, undefined as unknown as string)).toThrow();
  });

  it("refuses an empty user ID", async () => {
    const missing = undefined as unknown as string;

    await expect(b.members.find(missing)).rejects.toThrow();
    await expect(b.members.remove(missing)).rejects.toThrow();
    await expect(bRole()).resolves.toBe("OWNER");
  });
});
