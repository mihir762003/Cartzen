import { hasFeature, type PlanTierValue } from "../entitlements/shared";
import {
  ensureAddonProductVariant,
  syncOwnerJsonMetafields,
  type AdminGraphqlClient,
} from "../products/shopify-products.server";
import type { ShopScope } from "../tenancy/shop-scope.server";
import {
  parseCartDesign,
  type CartDesignConfig,
  type CartModeValue,
  type CheckoutAddonsWidgetConfig,
  type ProgressBarWidgetConfig,
  type ProgressTierSpec,
  type StoreTriggeredDiscount,
} from "./shared";

export const CARTZEN_FUNCTION_HANDLE = "cartzen-discount";
export const CARTZEN_APP_DISCOUNT_TITLE = "Cartzen Rewards & Free Gift";
export const CARTZEN_APP_DISCOUNT_WIDGET_ID = "__cartzen_app_discount__";
export const CARTZEN_APP_DISCOUNT_TIER_ID = "__unified__";
const FUNCTION_CONFIG_NAMESPACE = "$app";
const FUNCTION_CONFIG_KEY = "function-configuration";

export interface StorefrontCartPayload {
  slideDrawer: CompiledCartTemplate | null;
  popupCart: CompiledCartTemplate | null;
  fullCart: CompiledCartTemplate | null;
  customCss: string;
  triggeredDiscounts?: StoreTriggeredDiscount[];
}

export interface CompiledCartTemplate {
  id: string;
  name: string;
  cartMode: CartModeValue;
  design: CartDesignConfig;
  customCss?: string;
  widgets: Array<{
    id: string;
    widgetType: string;
    title: string;
    enabled: boolean;
    position: number;
    config: Record<string, unknown>;
  }>;
}

export interface CartzenFunctionConfig {
  gifts: Array<{
    id: string;
    title: string;
    thresholdType: "SUBTOTAL" | "QUANTITY";
    thresholdCents: number;
    giftVariantId?: string;
    giftProductId?: string;
  }>;
  orderDiscounts: Array<{
    id: string;
    title: string;
    thresholdType: "SUBTOTAL" | "QUANTITY";
    thresholdCents: number;
    valueType: "PERCENTAGE" | "FIXED_AMOUNT";
    value: number;
  }>;
  freeShippings: Array<{
    id: string;
    title: string;
    thresholdType: "SUBTOTAL" | "QUANTITY";
    thresholdCents: number;
  }>;
}

export function buildFunctionConfigFromTiers(tiers: ProgressTierSpec[]): {
  config: CartzenFunctionConfig;
  discountClasses: Array<"PRODUCT" | "ORDER" | "SHIPPING">;
} {
  const config: CartzenFunctionConfig = {
    gifts: [],
    orderDiscounts: [],
    freeShippings: [],
  };
  const seen = new Set<string>();

  for (const tier of tiers) {
    const dedupeKey = [
      tier.rewardType,
      tier.thresholdType,
      tier.thresholdValue,
      tier.discountValue ?? 0,
      tier.giftVariantId ?? "",
      tier.giftProductId ?? "",
    ].join(":");
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const thresholdType = tier.thresholdType === "QUANTITY" ? "QUANTITY" : "SUBTOTAL";
    const thresholdCents = Math.max(0, Math.round(Number(tier.thresholdValue || 0)));

    if (tier.rewardType === "FREE_GIFT" && (tier.giftVariantId || tier.giftProductId)) {
      config.gifts.push({
        id: tier.id,
        title: tier.title || "Free Gift",
        thresholdType,
        thresholdCents,
        ...(tier.giftVariantId ? { giftVariantId: tier.giftVariantId } : {}),
        ...(tier.giftProductId ? { giftProductId: tier.giftProductId } : {}),
      });
    } else if (tier.rewardType === "PERCENTAGE" && Number(tier.discountValue || 0) > 0) {
      config.orderDiscounts.push({
        id: tier.id,
        title: tier.title || `${tier.discountValue}% Off`,
        thresholdType,
        thresholdCents,
        valueType: "PERCENTAGE",
        value: Math.min(95, Math.max(1, Number(tier.discountValue))),
      });
    } else if (tier.rewardType === "FIXED_AMOUNT" && Number(tier.discountValue || 0) > 0) {
      config.orderDiscounts.push({
        id: tier.id,
        title: tier.title || "Order Discount",
        thresholdType,
        thresholdCents,
        valueType: "FIXED_AMOUNT",
        value: Math.max(1, Math.round(Number(tier.discountValue))),
      });
    } else if (tier.rewardType === "FREE_SHIPPING") {
      config.freeShippings.push({
        id: tier.id,
        title: tier.title || "Free Shipping",
        thresholdType,
        thresholdCents,
      });
    }
  }

  const discountClasses: Array<"PRODUCT" | "ORDER" | "SHIPPING"> = [];
  if (config.gifts.length > 0) discountClasses.push("PRODUCT");
  if (config.orderDiscounts.length > 0) discountClasses.push("ORDER");
  if (config.freeShippings.length > 0) discountClasses.push("SHIPPING");

  return { config, discountClasses };
}

export async function deleteICartAutomaticDiscounts(
  admin: AdminGraphqlClient,
  discountIds: string[],
): Promise<void> {
  for (const id of discountIds) {
    if (!id) continue;
    try {
      await admin.graphql(
        `#graphql
        mutation ICartDeleteAutomaticDiscount($id: ID!) {
          discountAutomaticDelete(id: $id) {
            deletedAutomaticDiscountId
          }
        }`,
        { variables: { id } },
      );
    } catch {
      // Ignore already-deleted errors
    }
  }
}

async function listAutomaticDiscountNodes(admin: AdminGraphqlClient): Promise<
  Array<{ id: string; title: string }>
> {
  try {
    const res = await admin.graphql(
      `#graphql
      query ICartListAutomaticDiscountNodes {
        discountNodes(first: 100, query: "method:automatic") {
          nodes {
            id
            discount {
              ... on DiscountAutomaticBasic { title }
              ... on DiscountAutomaticBxgy { title }
              ... on DiscountAutomaticFreeShipping { title }
              ... on DiscountAutomaticApp { title }
            }
          }
        }
      }`,
    );
    const body = (await res.json()) as {
      data?: {
        discountNodes?: {
          nodes?: Array<{
            id?: string;
            discount?: { title?: string } | null;
          }>;
        };
      };
    };
    return (body.data?.discountNodes?.nodes ?? [])
      .filter((n): n is { id: string; discount?: { title?: string } | null } => Boolean(n?.id))
      .map((n) => ({ id: n.id, title: n.discount?.title ?? "" }));
  } catch {
    return [];
  }
}

async function setFunctionConfigMetafield(
  admin: AdminGraphqlClient,
  discountId: string,
  config: CartzenFunctionConfig,
): Promise<string | null> {
  const res = await admin.graphql(
    `#graphql
    mutation ICartSetFunctionConfig($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields {
          id
          namespace
          key
        }
        userErrors {
          field
          message
        }
      }
    }`,
    {
      variables: {
        metafields: [
          {
            ownerId: discountId,
            namespace: FUNCTION_CONFIG_NAMESPACE,
            key: FUNCTION_CONFIG_KEY,
            type: "json",
            value: JSON.stringify(config),
          },
        ],
      },
    },
  );
  const body = (await res.json()) as {
    data?: {
      metafieldsSet?: {
        userErrors?: Array<{ message: string }>;
      };
    };
  };
  return body.data?.metafieldsSet?.userErrors?.[0]?.message ?? null;
}

export async function syncICartToStorefront(
  admin: AdminGraphqlClient,
  scope: ShopScope,
  shopShopifyGid?: string,
): Promise<{ ok: boolean; warning?: string; syncedDiscounts: number }> {
  const [activeTemplates, globalCssState, sub, shopMeta] = await Promise.all([
    scope.cartTemplates.listActive(),
    scope.customCss.get(),
    scope.subscription.get(),
    scope.icartMeta.get(),
  ]);

  const allowCustomCss = hasFeature(
    sub.planTier as PlanTierValue,
    "feature.custom_css",
  );

  const warnings: string[] = [];
  let syncedDiscounts = 0;

  // Clean up discount sync records from inactive templates
  const allTemplates = await scope.cartTemplates.list();
  const activeIdSet = new Set(activeTemplates.map((t) => t.id));
  const staleIdsToDelete = new Set<string>();
  const staleSyncRowIdsToRemove: string[] = [];

  for (const tmpl of allTemplates) {
    if (activeIdSet.has(tmpl.id)) continue;
    for (const stale of tmpl.discountSyncs) {
      if (stale.shopifyDiscountId) staleIdsToDelete.add(stale.shopifyDiscountId);
      staleSyncRowIdsToRemove.push(stale.id);
    }
  }

  // Prioritize SLIDE_DRAWER -> POPUP_CART -> FULL_CART when gathering reward tiers
  const modePriority: Record<string, number> = {
    SLIDE_DRAWER: 0,
    POPUP_CART: 1,
    FULL_CART: 2,
  };
  const orderedActive = [...activeTemplates].sort(
    (a, b) => (modePriority[a.cartMode] ?? 9) - (modePriority[b.cartMode] ?? 9),
  );

  const activeTiers: ProgressTierSpec[] = [];
  for (const tmpl of orderedActive) {
    for (const widget of tmpl.widgets) {
      if (!widget.enabled || widget.widgetType !== "PROGRESS_BAR") continue;
      const cfg = (widget.configJson ?? {}) as Partial<ProgressBarWidgetConfig>;
      if (Array.isArray(cfg.tiers)) {
        activeTiers.push(...cfg.tiers);
      }
    }
  }

  for (const td of shopMeta.triggeredDiscounts) {
    if (td.status !== "ACTIVE") continue;
    activeTiers.push({
      id: `triggered-${td.id}`,
      title: td.title || td.code || "Triggered Reward",
      thresholdType: "SUBTOTAL",
      thresholdValue: Math.max(0, Number(td.triggerMinCents || 0)),
      rewardType: td.rewardType,
      discountValue: Number(td.rewardValue || 0),
      ...(td.giftProductId ? { giftProductId: td.giftProductId } : {}),
    });
  }

  const { config: fnConfig, discountClasses } =
    buildFunctionConfigFromTiers(activeTiers);
  const baseCombinesWith = {
    productDiscounts:
      fnConfig.gifts.length > 0 || Boolean(shopMeta.discountCombinations?.productDiscounts),
    orderDiscounts: Boolean(shopMeta.discountCombinations?.orderDiscounts),
    shippingDiscounts:
      discountClasses.length === 1 && discountClasses[0] === "SHIPPING"
        ? false
        : Boolean(shopMeta.discountCombinations?.shippingDiscounts ?? true),
  };
  const combinesCandidates = [
    baseCombinesWith,
    { ...baseCombinesWith, shippingDiscounts: false },
    { productDiscounts: baseCombinesWith.productDiscounts, orderDiscounts: false, shippingDiscounts: false },
    { productDiscounts: false, orderDiscounts: false, shippingDiscounts: false },
  ].filter(
    (c, idx, arr) =>
      arr.findIndex(
        (x) =>
          x.productDiscounts === c.productDiscounts &&
          x.orderDiscounts === c.orderDiscounts &&
          x.shippingDiscounts === c.shippingDiscounts,
      ) === idx,
  );

  // Locate any existing unified app discount ID from DB or Shopify Admin, and sweep legacy "iCart ..." discounts
  let existingAppDiscountId: string | null = null;
  for (const tmpl of orderedActive) {
    const syncs = await scope.cartDiscounts.listForTemplate(tmpl.id);
    for (const s of syncs) {
      if (
        !existingAppDiscountId &&
        s.widgetId === CARTZEN_APP_DISCOUNT_WIDGET_ID &&
        s.tierId === CARTZEN_APP_DISCOUNT_TIER_ID &&
        s.shopifyDiscountId
      ) {
        existingAppDiscountId = s.shopifyDiscountId;
      } else {
        if (s.shopifyDiscountId) staleIdsToDelete.add(s.shopifyDiscountId);
        staleSyncRowIdsToRemove.push(s.id);
      }
    }
  }

  const existingNodes = await listAutomaticDiscountNodes(admin);
  for (const node of existingNodes) {
    if (node.title === CARTZEN_APP_DISCOUNT_TITLE) {
      if (!existingAppDiscountId) {
        existingAppDiscountId = node.id;
      } else if (node.id !== existingAppDiscountId) {
        staleIdsToDelete.add(node.id);
      }
    } else if (node.title.startsWith("iCart ")) {
      staleIdsToDelete.add(node.id);
    }
  }

  if (existingAppDiscountId) {
    staleIdsToDelete.delete(existingAppDiscountId);
  }

  const primaryTemplate = orderedActive[0] ?? null;
  let shouldCleanupStale = discountClasses.length === 0 || !primaryTemplate;

  if (primaryTemplate && discountClasses.length > 0) {
    try {
      let activeDiscountId: string | null = null;
      let lastSyncErr: string | null = null;

      if (existingAppDiscountId) {
        let missingExistingNode = false;
        for (const candidateCombines of combinesCandidates) {
          const updateRes = await admin.graphql(
            `#graphql
            mutation ICartUpdateAppDiscount(
              $id: ID!
              $automaticAppDiscount: DiscountAutomaticAppInput!
            ) {
              discountAutomaticAppUpdate(
                id: $id
                automaticAppDiscount: $automaticAppDiscount
              ) {
                automaticAppDiscount {
                  discountId
                }
                userErrors {
                  code
                  field
                  message
                }
              }
            }`,
            {
              variables: {
                id: existingAppDiscountId,
                automaticAppDiscount: {
                  title: CARTZEN_APP_DISCOUNT_TITLE,
                  discountClasses,
                  combinesWith: candidateCombines,
                },
              },
            },
          );
          const updateBody = (await updateRes.json()) as {
            data?: {
              discountAutomaticAppUpdate?: {
                automaticAppDiscount?: { discountId: string } | null;
                userErrors?: Array<{ code?: string; message: string }>;
              };
            };
          };
          activeDiscountId =
            updateBody.data?.discountAutomaticAppUpdate?.automaticAppDiscount
              ?.discountId ?? null;
          if (activeDiscountId) break;

          const errObj = updateBody.data?.discountAutomaticAppUpdate?.userErrors?.[0];
          lastSyncErr = errObj?.message ?? null;
          const isCombinesErr =
            errObj?.code === "INVALID_COMBINES_WITH_FOR_DISCOUNT_CLASS" ||
            Boolean(errObj?.message?.includes("combines_with"));
          if (isCombinesErr) continue;

          if (!errObj || /not found|does not exist/i.test(errObj.message)) {
            missingExistingNode = true;
          }
          break;
        }
        if (!activeDiscountId && !missingExistingNode && lastSyncErr) {
          warnings.push(lastSyncErr);
        }
      }

      if (!activeDiscountId && (!existingAppDiscountId || !lastSyncErr || /not found|does not exist/i.test(lastSyncErr))) {
        for (const candidateCombines of combinesCandidates) {
          const createRes = await admin.graphql(
            `#graphql
            mutation ICartCreateAppDiscount(
              $automaticAppDiscount: DiscountAutomaticAppInput!
            ) {
              discountAutomaticAppCreate(
                automaticAppDiscount: $automaticAppDiscount
              ) {
                automaticAppDiscount {
                  discountId
                }
                userErrors {
                  code
                  field
                  message
                }
              }
            }`,
            {
              variables: {
                automaticAppDiscount: {
                  title: CARTZEN_APP_DISCOUNT_TITLE,
                  functionHandle: CARTZEN_FUNCTION_HANDLE,
                  startsAt: new Date(Date.now() - 60_000).toISOString(),
                  discountClasses,
                  combinesWith: candidateCombines,
                },
              },
            },
          );
          const createBody = (await createRes.json()) as {
            data?: {
              discountAutomaticAppCreate?: {
                automaticAppDiscount?: { discountId: string } | null;
                userErrors?: Array<{ code?: string; message: string }>;
              };
            };
          };
          activeDiscountId =
            createBody.data?.discountAutomaticAppCreate?.automaticAppDiscount
              ?.discountId ?? null;
          if (activeDiscountId) break;

          const errObj = createBody.data?.discountAutomaticAppCreate?.userErrors?.[0];
          const err = errObj?.message ?? null;
          const isCombinesErr =
            errObj?.code === "INVALID_COMBINES_WITH_FOR_DISCOUNT_CLASS" ||
            Boolean(err?.includes("combines_with"));
          if (isCombinesErr) continue;

          if (err) {
            warnings.push(
              err.includes("not found")
                ? `${err} Restart 'npm run dev' (or run 'npm run deploy') so Shopify registers the cartzen-discount function extension, then refresh.`
                : err,
            );
          }
          break;
        }
      }

      if (activeDiscountId) {
        shouldCleanupStale = true;
        const metaErr = await setFunctionConfigMetafield(
          admin,
          activeDiscountId,
          fnConfig,
        );
        if (metaErr) warnings.push(metaErr);

        await scope.cartDiscounts.upsert({
          templateId: primaryTemplate.id,
          widgetId: CARTZEN_APP_DISCOUNT_WIDGET_ID,
          tierId: CARTZEN_APP_DISCOUNT_TIER_ID,
          title: CARTZEN_APP_DISCOUNT_TITLE,
          rewardType:
            fnConfig.gifts.length > 0
              ? "FREE_GIFT"
              : fnConfig.orderDiscounts.length > 0
                ? "PERCENTAGE"
                : "FREE_SHIPPING",
          thresholdCents: 0,
          giftProductId: fnConfig.gifts[0]?.giftProductId ?? null,
          giftVariantId: fnConfig.gifts[0]?.giftVariantId ?? null,
          shopifyDiscountId: activeDiscountId,
        });
        syncedDiscounts = 1;
      }
    } catch (err) {
      warnings.push(
        err instanceof Error ? err.message : "Discount sync warning",
      );
    }
  } else if (existingAppDiscountId) {
    await deleteICartAutomaticDiscounts(admin, [existingAppDiscountId]);
    for (const tmpl of orderedActive) {
      const syncs = await scope.cartDiscounts.listForTemplate(tmpl.id);
      for (const s of syncs) {
        await scope.cartDiscounts.removeById(s.id);
      }
    }
  }

  if (shouldCleanupStale) {
    for (const rowId of staleSyncRowIdsToRemove) {
      await scope.cartDiscounts.removeById(rowId);
    }
    if (staleIdsToDelete.size > 0) {
      await deleteICartAutomaticDiscounts(admin, Array.from(staleIdsToDelete));
    }
  }

  for (const tmpl of activeTemplates) {
    for (const w of tmpl.widgets) {
      if (!w.enabled || w.widgetType !== "CHECKOUT_ADDONS") continue;
      const cfg = (w.configJson ?? {}) as Partial<CheckoutAddonsWidgetConfig>;
      if (!cfg.enableProductAddon) continue;
      const addonSync = await ensureAddonProductVariant(admin, {
        title: cfg.productAddonTitle || "Priority Handling",
        priceCents: Number(cfg.productAddonPriceCents ?? 499),
        existingVariantId: cfg.productAddonVariantId ?? null,
      });
      if (
        addonSync.variantId &&
        (addonSync.variantId !== cfg.productAddonVariantId ||
          addonSync.published !== Boolean((cfg as Record<string, unknown>).productAddonPublished))
      ) {
        const nextCfg = {
          ...cfg,
          productAddonVariantId: addonSync.variantId,
          productAddonPublished: addonSync.published,
        };
        w.configJson = nextCfg as typeof w.configJson;
        await scope.cartWidgets.update(w.id, { configJson: nextCfg });
      }
      if (addonSync.warning) warnings.push(addonSync.warning);
    }
    await scope.cartTemplates.update(tmpl.id, { lastSyncedAt: new Date() });
  }

  const compileTemplate = (
    tmpl: (typeof activeTemplates)[number] | undefined,
  ): CompiledCartTemplate | null => {
    if (!tmpl) return null;
    return {
      id: tmpl.id,
      name: tmpl.name,
      cartMode: "SLIDE_DRAWER",
      design: parseCartDesign(tmpl.designJson),
      ...(allowCustomCss && tmpl.customCss ? { customCss: tmpl.customCss } : {}),
      widgets: tmpl.widgets
        .filter((w) => w.enabled)
        .map((w) => ({
          id: w.id,
          widgetType: w.widgetType,
          title: w.title,
          enabled: w.enabled,
          position: w.position,
          config: (w.configJson ?? {}) as Record<string, unknown>,
        })),
    };
  };

  const primaryDrawerTemplate =
    activeTemplates.find((t) => t.cartMode === "SLIDE_DRAWER") ??
    activeTemplates[0];

  const payload: StorefrontCartPayload = {
    slideDrawer: compileTemplate(primaryDrawerTemplate),
    popupCart: null,
    fullCart: null,
    customCss: [
      globalCssState.effectiveCss,
      allowCustomCss ? shopMeta.stickyCustomCss : "",
    ]
      .filter(Boolean)
      .join("\n"),
    triggeredDiscounts: shopMeta.triggeredDiscounts.filter(
      (d) => d.status === "ACTIVE",
    ),
  };

  if (shopShopifyGid) {
    const syncMeta = await syncOwnerJsonMetafields(
      admin,
      [shopShopifyGid],
      payload,
      "icart_config",
    );
    if (!syncMeta.ok && syncMeta.warning) warnings.push(syncMeta.warning);
  }

  return {
    ok: warnings.length === 0,
    ...(warnings.length > 0 ? { warning: warnings[0] } : {}),
    syncedDiscounts,
  };
}

export async function ensureUnifiedDiscountSynced(
  admin: AdminGraphqlClient,
  scope: ShopScope,
  shopShopifyGid?: string | null,
): Promise<{ migrated: boolean; warning?: string }> {
  const activeTemplates = await scope.cartTemplates.listActive();
  if (!activeTemplates.length) return { migrated: false };

  let needsSync = false;
  let hasUnifiedRow = false;
  const activeTiers: ProgressTierSpec[] = [];

  for (const tmpl of activeTemplates) {
    for (const s of tmpl.discountSyncs) {
      if (
        s.widgetId === CARTZEN_APP_DISCOUNT_WIDGET_ID &&
        s.tierId === CARTZEN_APP_DISCOUNT_TIER_ID &&
        s.shopifyDiscountId
      ) {
        hasUnifiedRow = true;
      } else {
        needsSync = true;
      }
    }
    for (const w of tmpl.widgets) {
      if (!w.enabled) continue;
      if (w.widgetType === "PROGRESS_BAR") {
        const cfg = (w.configJson ?? {}) as Partial<ProgressBarWidgetConfig>;
        if (Array.isArray(cfg.tiers)) activeTiers.push(...cfg.tiers);
      } else if (w.widgetType === "CHECKOUT_ADDONS") {
        const cfg = (w.configJson ?? {}) as Partial<CheckoutAddonsWidgetConfig> & { productAddonPublished?: boolean };
        if (cfg.enableProductAddon && (!cfg.productAddonVariantId || !cfg.productAddonPublished)) {
          needsSync = true;
        }
      }
    }
  }

  const { discountClasses } = buildFunctionConfigFromTiers(activeTiers);
  if (discountClasses.length > 0 && !hasUnifiedRow) {
    needsSync = true;
  }

  if (!needsSync) return { migrated: false };

  const res = await syncICartToStorefront(admin, scope, shopShopifyGid ?? undefined);
  return { migrated: true, ...(res.warning ? { warning: res.warning } : {}) };
}

export async function setTemplatesStickyEnabled(
  admin: AdminGraphqlClient,
  scope: ShopScope,
  shopShopifyGid: string | null | undefined,
  templateIds: string[],
  enabled: boolean,
) {
  for (const id of templateIds) {
    const tmpl = await scope.cartTemplates.find(id);
    if (!tmpl) continue;
    const design = parseCartDesign(tmpl.designJson);
    await scope.cartTemplates.update(id, {
      designJson: { ...design, stickyCartEnabled: enabled } as unknown as Record<string, unknown>,
    });
  }
  return syncICartToStorefront(admin, scope, shopShopifyGid ?? undefined);
}
