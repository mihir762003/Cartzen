import { afterEach, describe, expect, it, vi } from "vitest";

const { mockRequireShop, mockFetchLiveThemeEmbedStatus } = vi.hoisted(() => ({
  mockRequireShop: vi.fn(),
  mockFetchLiveThemeEmbedStatus: vi.fn(),
}));

vi.mock("../../app/modules/shops/require-shop.server", () => ({
  requireShop: mockRequireShop,
}));

vi.mock("../../app/modules/icart/theme-embed.server", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("../../app/modules/icart/theme-embed.server")
  >();
  return {
    ...actual,
    fetchLiveThemeEmbedStatus: mockFetchLiveThemeEmbedStatus,
  };
});

import { parseThemeEmbedFromSettingsJson } from "../../app/modules/icart/theme-embed.server";
import { action as dashboardAction } from "../../app/routes/app._index";

afterEach(() => {
  vi.clearAllMocks();
});

function makeDashboardActionArgs(intent: string) {
  const formData = new FormData();
  formData.set("intent", intent);
  return {
    request: new Request("http://localhost/app", {
      method: "POST",
      body: formData,
    }),
    params: {},
    context: {},
  } as unknown as Parameters<typeof dashboardAction>[0];
}

describe("Dashboard Check status & theme embed verification", () => {
  it("parses Shopify settings_data.json embed states accurately", () => {
    const enabledRaw = `/* Shopify theme header comment */
    {
      "current": {
        "blocks": {
          "12345": {
            "type": "shopify://apps/cartzen/blocks/icart-embed/019abc",
            "disabled": false,
            "settings": { "enable_icart": true }
          }
        }
      }
    }`;
    expect(parseThemeEmbedFromSettingsJson(enabledRaw)).toEqual({
      enabled: true,
      blockFound: true,
      disabledFlag: false,
    });

    const disabledRaw = JSON.stringify({
      current: {
        blocks: {
          "12345": {
            type: "shopify://apps/cartzen/blocks/icart-embed/019abc",
            disabled: true,
          },
        },
      },
    });
    expect(parseThemeEmbedFromSettingsJson(disabledRaw)).toEqual({
      enabled: false,
      blockFound: true,
      disabledFlag: true,
    });
  });

  it("returns actionable success and warning messages from Check status action", async () => {
    mockRequireShop.mockResolvedValue({
      admin: {},
      shop: { domain: "mihir-store.myshopify.com", shopifyGid: null },
      scope: {},
    });

    mockFetchLiveThemeEmbedStatus.mockResolvedValueOnce({
      status: "disabled",
      enabled: false,
      themeId: "gid://shopify/OnlineStoreTheme/1",
      themeName: "Trade",
      deepLinkUrl: "https://mihir-store.myshopify.com/admin/themes/current/editor",
      checkedAt: "2026-12-29T12:00:00.000Z",
      error: "Cartzen Slide Cart app embed is turned off on live theme (Trade).",
    });

    const offRes = (await dashboardAction(makeDashboardActionArgs("check-embed-status"))) as {
      ok: boolean;
      warning: boolean;
      message: string;
    };
    expect(offRes.ok).toBe(false);
    expect(offRes.warning).toBe(true);
    expect(offRes.message).toContain("Trade");
    expect(offRes.message).toContain("still OFF");

    mockFetchLiveThemeEmbedStatus.mockResolvedValueOnce({
      status: "enabled",
      enabled: true,
      themeId: "gid://shopify/OnlineStoreTheme/1",
      themeName: "Trade",
      deepLinkUrl: "https://mihir-store.myshopify.com/admin/themes/current/editor",
      checkedAt: "2026-12-29T12:01:00.000Z",
      error: null,
    });

    const onRes = (await dashboardAction(makeDashboardActionArgs("check-embed-status"))) as {
      ok: boolean;
      warning: boolean;
      message: string;
    };
    expect(onRes.ok).toBe(true);
    expect(onRes.warning).toBe(false);
    expect(onRes.message).toContain("enabled");
    expect(onRes.message).toContain("Trade");
  });
});
