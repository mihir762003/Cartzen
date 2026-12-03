import { hasFeature, type PlanTierValue } from "../entitlements/shared";
import {
  syncOwnerJsonMetafields,
  type AdminGraphqlClient,
} from "../products/shopify-products.server";
import type { ShopScope } from "../tenancy/shop-scope.server";
import {
  parseCartDesign,
  type CartDesignConfig,
  type CartModeValue,
  type DiscountCombinations,
  type ProgressBarWidgetConfig,
  type ProgressTierSpec,
  type StoreTriggeredDiscount,
} from "./shared";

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

function buildAutomaticRewardInput(
  templateName: string,
  tier: ProgressTierSpec,
  allProductIds: string[],
  combinesWith?: DiscountCombinations,
) {
  const title = `iCart ${templateName} · ${tier.title}`;
  const isSubtotal = tier.thresholdType !== "QUANTITY";
  const minimumRequirement = isSubtotal
    ? {
        subtotal: {
          greaterThanOrEqualToSubtotal: (tier.thresholdValue / 100).toFixed(2),
        },
      }
    : {
        quantity: {
          greaterThanOrEqualToQuantity: String(Math.max(1, tier.thresholdValue)),
        },
      };

  const value =
    tier.rewardType === "FREE_GIFT"
      ? { percentage: 1.0 }
      : tier.rewardType === "PERCENTAGE"
        ? { percentage: Math.min(0.95, Math.max(0.01, tier.discountValue / 100)) }
        : {
            discountAmount: {
              amount: (Math.max(1, tier.discountValue) / 100).toFixed(2),
              appliesOnEachItem: false,
            },
          };

  const items =
    tier.rewardType === "FREE_GIFT" && tier.giftProductId
      ? { products: { productsToAdd: [tier.giftProductId] } }
      : allProductIds.length > 0
        ? { products: { productsToAdd: allProductIds } }
        : { all: true };

  return {
    title,
    startsAt: new Date().toISOString(),
    combinesWith: {
      orderDiscounts: combinesWith?.orderDiscounts ?? true,
      productDiscounts: combinesWith?.productDiscounts ?? false,
      shippingDiscounts: combinesWith?.shippingDiscounts ?? true,
    },
    minimumRequirement,
    customerGets: {
      value,
      items,
    },
  };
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

  // Sync automatic Shopify discounts for active PROGRESS_BAR FREE_GIFT / % / $ tiers
  for (const tmpl of activeTemplates) {
    const existingSyncs = await scope.cartDiscounts.listForTemplate(tmpl.id);
    const desiredTierKeys = new Set<string>();

    for (const widget of tmpl.widgets) {
      if (!widget.enabled || widget.widgetType !== "PROGRESS_BAR") continue;
      const cfg = (widget.configJson ?? {}) as Partial<ProgressBarWidgetConfig>;
      const tiers = Array.isArray(cfg.tiers) ? cfg.tiers : [];

      for (const tier of tiers) {
        if (
          tier.rewardType === "FREE_SHIPPING" ||
          (tier.rewardType === "FREE_GIFT" && !tier.giftProductId) ||
          ((tier.rewardType === "PERCENTAGE" ||
            tier.rewardType === "FIXED_AMOUNT") &&
            tier.discountValue <= 0)
        ) {
          continue;
        }

        const key = `${widget.id}:${tier.id}`;
        desiredTierKeys.add(key);

        const prev = existingSyncs.find(
          (s) => s.widgetId === widget.id && s.tierId === tier.id,
        );
        const input = buildAutomaticRewardInput(
          tmpl.name,
          tier,
          [],
          shopMeta.discountCombinations,
        );

        try {
          if (prev?.shopifyDiscountId) {
            const res = await admin.graphql(
              `#graphql
              mutation ICartUpdateAutomaticDiscount(
                $id: ID!,
                $automaticBasicDiscount: DiscountAutomaticBasicInput!
              ) {
                discountAutomaticBasicUpdate(
                  id: $id,
                  automaticBasicDiscount: $automaticBasicDiscount
                ) {
                  automaticDiscountNode { id }
                  userErrors { message }
                }
              }`,
              {
                variables: {
                  id: prev.shopifyDiscountId,
                  automaticBasicDiscount: input,
                },
              },
            );
            const body = (await res.json()) as {
              data?: {
                discountAutomaticBasicUpdate?: {
                  automaticDiscountNode?: { id: string } | null;
                  userErrors?: Array<{ message: string }>;
                };
              };
            };
            const updatedId =
              body.data?.discountAutomaticBasicUpdate?.automaticDiscountNode?.id;
            if (updatedId) {
              syncedDiscounts += 1;
              continue;
            }
          }

          const res = await admin.graphql(
            `#graphql
            mutation ICartCreateAutomaticDiscount(
              $automaticBasicDiscount: DiscountAutomaticBasicInput!
            ) {
              discountAutomaticBasicCreate(
                automaticBasicDiscount: $automaticBasicDiscount
              ) {
                automaticDiscountNode { id }
                userErrors { message }
              }
            }`,
            { variables: { automaticBasicDiscount: input } },
          );
          const body = (await res.json()) as {
            data?: {
              discountAutomaticBasicCreate?: {
                automaticDiscountNode?: { id: string } | null;
                userErrors?: Array<{ message: string }>;
              };
            };
            errors?: Array<{ message: string }>;
          };
          const createdId =
            body.data?.discountAutomaticBasicCreate?.automaticDiscountNode?.id;
          const errMsg =
            body.errors?.[0]?.message ??
            body.data?.discountAutomaticBasicCreate?.userErrors?.[0]?.message;

          if (errMsg) {
            warnings.push(errMsg);
          } else if (createdId) {
            await scope.cartDiscounts.upsert({
              templateId: tmpl.id,
              widgetId: widget.id,
              tierId: tier.id,
              title: tier.title,
              rewardType: tier.rewardType,
              thresholdCents: tier.thresholdValue,
              giftProductId: tier.giftProductId ?? null,
              giftVariantId: tier.giftVariantId ?? null,
              shopifyDiscountId: createdId,
            });
            syncedDiscounts += 1;
          }
        } catch (err) {
          warnings.push(
            err instanceof Error ? err.message : "Discount sync warning",
          );
        }
      }
    }

    // Remove stale discount syncs that were disabled/deleted from tiers
    for (const stale of existingSyncs) {
      if (!desiredTierKeys.has(`${stale.widgetId}:${stale.tierId}`)) {
        if (stale.shopifyDiscountId) {
          await deleteICartAutomaticDiscounts(admin, [stale.shopifyDiscountId]);
        }
        await scope.cartDiscounts.removeById(stale.id);
      }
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
      cartMode: tmpl.cartMode as CartModeValue,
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

  const payload: StorefrontCartPayload = {
    slideDrawer: compileTemplate(
      activeTemplates.find((t) => t.cartMode === "SLIDE_DRAWER"),
    ),
    popupCart: compileTemplate(
      activeTemplates.find((t) => t.cartMode === "POPUP_CART"),
    ),
    fullCart: compileTemplate(
      activeTemplates.find((t) => t.cartMode === "FULL_CART"),
    ),
    customCss: [globalCssState.effectiveCss, shopMeta.stickyCustomCss]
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

export async function setTemplatesStickyEnabled(
  admin: AdminGraphqlClient,
  scope: ShopScope,
  shopShopifyGid: string | null | undefined,
  templateIds: string[],
  enabled: boolean,
) {
  for (const id of templateIds) {
    const tmpl = await scope.cartTemplates.find(id);
    if (!tmpl || tmpl.cartMode === "FULL_CART") continue;
    const design = parseCartDesign(tmpl.designJson);
    await scope.cartTemplates.update(id, {
      designJson: { ...design, stickyCartEnabled: enabled } as unknown as Record<string, unknown>,
    });
  }
  return syncICartToStorefront(admin, scope, shopShopifyGid ?? undefined);
}
