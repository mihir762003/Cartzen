import type { AdminGraphqlClient } from "../products/shopify-products.server";

export type LiveThemeEmbedState = "enabled" | "disabled" | "missing_scope" | "error";

export interface LiveThemeEmbedStatus {
  status: LiveThemeEmbedState;
  enabled: boolean;
  themeId: string | null;
  themeName: string | null;
  deepLinkUrl: string;
  checkedAt: string;
  error: string | null;
}

const EMBED_BLOCK_HANDLE = "icart-embed";

/**
 * Strip JS-style comments (`/* ... *\/` and `// ...`) outside string literals
 * so Shopify `config/settings_data.json` header comments parse cleanly.
 */
export function stripJsonComments(raw: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "/" && next === "*") {
      const end = raw.indexOf("*/", i + 2);
      if (end === -1) break;
      i = end + 2;
      continue;
    }

    if (ch === "/" && next === "/") {
      const end = raw.indexOf("\n", i + 2);
      if (end === -1) break;
      i = end;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out.trim();
}

interface ThemeSettingsBlock {
  type?: unknown;
  disabled?: unknown;
  settings?: { enable_icart?: unknown } | null;
}

interface ThemeSettingsData {
  current?: {
    blocks?: Record<string, ThemeSettingsBlock>;
  };
}

export function parseThemeEmbedFromSettingsJson(rawContent: string | null | undefined): {
  enabled: boolean;
  blockFound: boolean;
  disabledFlag: boolean | null;
} {
  if (!rawContent || !rawContent.trim()) {
    return { enabled: false, blockFound: false, disabledFlag: null };
  }

  let parsed: ThemeSettingsData | null = null;

  try {
    parsed = JSON.parse(stripJsonComments(rawContent)) as ThemeSettingsData;
  } catch {
    return { enabled: false, blockFound: false, disabledFlag: null };
  }

  const blocks = parsed?.current?.blocks;
  if (!blocks || typeof blocks !== "object") {
    return { enabled: false, blockFound: false, disabledFlag: null };
  }

  const embedBlockPattern = /^shopify:\/\/apps\/[^/]+\/blocks\/icart-embed(?:\/|$)/i;
  let blockFound = false;
  let disabledFlag: boolean | null = null;

  for (const block of Object.values(blocks)) {
    if (!block || typeof block.type !== "string" || !embedBlockPattern.test(block.type)) {
      continue;
    }
    blockFound = true;
    const isDisabled = block.disabled === true;
    const isSettingEnabled = block.settings?.enable_icart !== false;
    if (!isDisabled && isSettingEnabled) {
      return { enabled: true, blockFound: true, disabledFlag: false };
    }
    disabledFlag = isDisabled;
  }

  return { enabled: false, blockFound, disabledFlag };
}

export function buildThemeEmbedDeepLink(shopDomain: string, apiKey?: string | null): string {
  const cleanDomain = shopDomain.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  const effectiveKey = apiKey?.trim() || process.env.SHOPIFY_API_KEY?.trim() || "";
  const base = `https://${cleanDomain}/admin/themes/current/editor`;
  const params = new URLSearchParams({
    context: "apps",
    template: "index",
  });
  if (effectiveKey) {
    params.set("activateAppId", `${effectiveKey}/${EMBED_BLOCK_HANDLE}`);
  }
  return `${base}?${params.toString()}`;
}

export async function fetchLiveThemeEmbedStatus(
  admin: AdminGraphqlClient,
  shopDomain: string,
  apiKey?: string | null,
): Promise<LiveThemeEmbedStatus> {
  const deepLinkUrl = buildThemeEmbedDeepLink(shopDomain, apiKey);
  const checkedAt = new Date().toISOString();

  try {
    const response = await admin.graphql(
      `#graphql
      query CartzenLiveThemeEmbedStatus {
        themes(first: 1, roles: [MAIN]) {
          nodes {
            id
            name
            role
            files(filenames: ["config/settings_data.json"]) {
              nodes {
                filename
                body {
                  ... on OnlineStoreThemeFileBodyText {
                    content
                  }
                }
              }
            }
          }
        }
      }`,
    );

    const payload = (await response.json()) as {
      data?: {
        themes?: {
          nodes?: Array<{
            id: string;
            name: string;
            role: string;
            files?: {
              nodes?: Array<{
                filename: string;
                body?: { content?: string | null } | null;
              }>;
            };
          }>;
        };
      };
      errors?: Array<{ message: string; extensions?: { code?: string } }>;
    };

    if (payload.errors?.length) {
      const msg = payload.errors[0].message || "Unable to read live theme settings.";
      const isScopeError =
        /read_themes|access denied/i.test(msg) ||
        payload.errors.some((e) => e.extensions?.code === "ACCESS_DENIED");
      return {
        status: isScopeError ? "missing_scope" : "error",
        enabled: false,
        themeId: null,
        themeName: null,
        deepLinkUrl,
        checkedAt,
        error: msg,
      };
    }

    const mainTheme = payload.data?.themes?.nodes?.[0] ?? null;
    if (!mainTheme) {
      return {
        status: "error",
        enabled: false,
        themeId: null,
        themeName: null,
        deepLinkUrl,
        checkedAt,
        error: "No live (MAIN) theme found on store.",
      };
    }

    const settingsContent = mainTheme.files?.nodes?.[0]?.body?.content ?? null;
    const parsed = parseThemeEmbedFromSettingsJson(settingsContent);

    return {
      status: parsed.enabled ? "enabled" : "disabled",
      enabled: parsed.enabled,
      themeId: mainTheme.id,
      themeName: mainTheme.name,
      deepLinkUrl,
      checkedAt,
      error: parsed.enabled
        ? null
        : `Cartzen Slide Cart app embed is turned off on live theme (${mainTheme.name}).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to inspect live theme settings.";
    const isScopeError = /read_themes|access denied|403/i.test(msg);
    return {
      status: isScopeError ? "missing_scope" : "error",
      enabled: false,
      themeId: null,
      themeName: null,
      deepLinkUrl,
      checkedAt,
      error: msg,
    };
  }
}
