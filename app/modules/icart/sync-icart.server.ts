import { drawerWidgetPosition } from "./editor-draft";
import { checkTriggeredDiscountLimit } from "../billing/billing.server";
import { hasFeature, type PlanTierValue } from "../entitlements/shared";
import {
  ensureAddonProductVariant,
  syncOwnerJsonMetafields,
  type AdminGraphqlClient,
} from "../products/shopify-products.server";
import type { ShopScope } from "../tenancy/shop-scope.server";
import {
  parseCartDesign,
  resolveTriggeredDiscountMethod,
  type CartDesignConfig,
  type CartModeValue,
  type CheckoutAddonsWidgetConfig,
  type DiscountCombinations,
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
  rewardsFunctionActive?: boolean;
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
      // The cart shows an automatic offer on top of a matching progress tier.
      tier.id.startsWith("triggered-"),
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

export async function deleteShopifyCodeDiscount(
  admin: AdminGraphqlClient,
  shopifyDiscountId?: string | null,
): Promise<void> {
  if (!shopifyDiscountId) return;
  try {
    await admin.graphql(
      `#graphql
      mutation ICartDeleteCodeDiscount($id: ID!) {
        discountCodeDelete(id: $id) {
          deletedCodeDiscountId
        }
      }`,
      { variables: { id: shopifyDiscountId } },
    );
  } catch {
    // Ignore if already deleted in Shopify Admin
  }
}

async function findCodeDiscountIdByCode(
  admin: AdminGraphqlClient,
  code: string,
): Promise<string | null> {
  if (!code) return null;
  try {
    const res = await admin.graphql(
      `#graphql
      query ICartFindCodeDiscount($code: String!) {
        codeDiscountNodeByCode(code: $code) {
          id
        }
      }`,
      { variables: { code } },
    );
    const body = (await res.json()) as {
      data?: { codeDiscountNodeByCode?: { id?: string } | null };
    };
    return body.data?.codeDiscountNodeByCode?.id ?? null;
  } catch {
    return null;
  }
}

async function setShopifyCodeDiscountActiveState(
  admin: AdminGraphqlClient,
  id: string,
  activate: boolean,
): Promise<void> {
  try {
    if (activate) {
      await admin.graphql(
        `#graphql
        mutation ICartActivateCodeDiscount($id: ID!) {
          discountCodeActivate(id: $id) {
            userErrors { message }
          }
        }`,
        { variables: { id } },
      );
    } else {
      await admin.graphql(
        `#graphql
        mutation ICartDeactivateCodeDiscount($id: ID!) {
          discountCodeDeactivate(id: $id) {
            userErrors { message }
          }
        }`,
        { variables: { id } },
      );
    }
  } catch {
    // Ignore non-fatal status toggle failures
  }
}

const CURRENT_CODE_SYNC_VERSION = 2;

async function upsertSingleCodeDiscount(
  admin: AdminGraphqlClient,
  d: StoreTriggeredDiscount,
  combinations: DiscountCombinations,
  forceProductCombination = false,
): Promise<{ shopifyDiscountId: string | null; warning?: string }> {
  const code = String(d.code || "").trim().toUpperCase();
  if (!code) return { shopifyDiscountId: d.shopifyDiscountId ?? null };
  const title = String(d.title || code).trim() || code;
  const startsAt = new Date(Date.now() - 60_000).toISOString();
  const minSubtotal =
    d.triggerMinCents > 0
      ? { subtotal: { greaterThanOrEqualToSubtotal: (d.triggerMinCents / 100).toFixed(2) } }
      : null;

  const isFreeShipping = d.rewardType === "FREE_SHIPPING";
  const combinesWith = {
    productDiscounts: forceProductCombination || Boolean(combinations.productDiscounts),
    orderDiscounts: Boolean(combinations.orderDiscounts),
    shippingDiscounts: isFreeShipping ? false : Boolean(combinations.shippingDiscounts),
  };

  let existingId = d.shopifyDiscountId ?? null;
  // A rule we never synced owns nothing in Shopify; a matching code is the merchant's.
  if (!existingId && d.status !== "ACTIVE") return { shopifyDiscountId: null };
  if (!existingId) {
    existingId = await findCodeDiscountIdByCode(admin, code);
  }

  if (isFreeShipping) {
    const freeShipInput = {
      title,
      code,
      startsAt,
      context: { all: "ALL" },
      destination: { all: true },
      combinesWith,
      ...(minSubtotal ? { minimumRequirement: minSubtotal } : {}),
    };

    if (existingId) {
      try {
        const res = await admin.graphql(
          `#graphql
          mutation ICartUpdateFreeShippingCode(
            $id: ID!
            $freeShippingCodeDiscount: DiscountCodeFreeShippingInput!
          ) {
            discountCodeFreeShippingUpdate(
              id: $id
              freeShippingCodeDiscount: $freeShippingCodeDiscount
            ) {
              codeDiscountNode { id }
              userErrors { message }
            }
          }`,
          { variables: { id: existingId, freeShippingCodeDiscount: freeShipInput } },
        );
        const body = (await res.json()) as {
          data?: {
            discountCodeFreeShippingUpdate?: {
              codeDiscountNode?: { id?: string } | null;
              userErrors?: Array<{ message: string }>;
            };
          };
        };
        const updatedId = body.data?.discountCodeFreeShippingUpdate?.codeDiscountNode?.id ?? null;
        if (updatedId) {
          await setShopifyCodeDiscountActiveState(admin, updatedId, d.status === "ACTIVE");
          return { shopifyDiscountId: updatedId };
        }
        const err = body.data?.discountCodeFreeShippingUpdate?.userErrors?.[0]?.message;
        if (err && !/not found|does not exist/i.test(err)) {
          return { shopifyDiscountId: existingId, warning: err };
        }
      } catch {
        // Fall through to create
      }
    }

    if (d.status !== "ACTIVE") {
      return { shopifyDiscountId: null };
    }

    try {
      const res = await admin.graphql(
        `#graphql
        mutation ICartCreateFreeShippingCode(
          $freeShippingCodeDiscount: DiscountCodeFreeShippingInput!
        ) {
          discountCodeFreeShippingCreate(freeShippingCodeDiscount: $freeShippingCodeDiscount) {
            codeDiscountNode { id }
            userErrors { message }
          }
        }`,
        { variables: { freeShippingCodeDiscount: freeShipInput } },
      );
      const body = (await res.json()) as {
        data?: {
          discountCodeFreeShippingCreate?: {
            codeDiscountNode?: { id?: string } | null;
            userErrors?: Array<{ message: string }>;
          };
        };
      };
      const createdId = body.data?.discountCodeFreeShippingCreate?.codeDiscountNode?.id ?? null;
      const err = body.data?.discountCodeFreeShippingCreate?.userErrors?.[0]?.message;
      return { shopifyDiscountId: createdId, ...(err ? { warning: err } : {}) };
    } catch (e) {
      return {
        shopifyDiscountId: null,
        warning: e instanceof Error ? e.message : "Failed to create Shopify free shipping code.",
      };
    }
  }

  const customerGetsValue =
    d.rewardType === "FIXED_AMOUNT"
      ? {
          discountAmount: {
            amount: (Math.max(100, Number(d.rewardValue || 100)) / 100).toFixed(2),
            appliesOnEachItem: false,
          },
        }
      : {
          percentage: Math.min(0.95, Math.max(0.01, Number(d.rewardValue || 10) / 100)),
        };

  const basicInput = {
    title,
    code,
    startsAt,
    context: { all: "ALL" },
    customerGets: {
      value: customerGetsValue,
      items: { all: true },
    },
    combinesWith,
    ...(minSubtotal ? { minimumRequirement: minSubtotal } : {}),
  };

  if (existingId) {
    try {
      const res = await admin.graphql(
        `#graphql
        mutation ICartUpdateBasicCodeDiscount(
          $id: ID!
          $basicCodeDiscount: DiscountCodeBasicInput!
        ) {
          discountCodeBasicUpdate(id: $id, basicCodeDiscount: $basicCodeDiscount) {
            codeDiscountNode { id }
            userErrors { message }
          }
        }`,
        { variables: { id: existingId, basicCodeDiscount: basicInput } },
      );
      const body = (await res.json()) as {
        data?: {
          discountCodeBasicUpdate?: {
            codeDiscountNode?: { id?: string } | null;
            userErrors?: Array<{ message: string }>;
          };
        };
      };
      const updatedId = body.data?.discountCodeBasicUpdate?.codeDiscountNode?.id ?? null;
      if (updatedId) {
        await setShopifyCodeDiscountActiveState(admin, updatedId, d.status === "ACTIVE");
        return { shopifyDiscountId: updatedId };
      }
      const err = body.data?.discountCodeBasicUpdate?.userErrors?.[0]?.message;
      if (err && !/not found|does not exist/i.test(err)) {
        return { shopifyDiscountId: existingId, warning: err };
      }
    } catch {
      // Fall through to create
    }
  }

  if (d.status !== "ACTIVE") {
    return { shopifyDiscountId: null };
  }

  try {
    const res = await admin.graphql(
      `#graphql
      mutation ICartCreateBasicCodeDiscount(
        $basicCodeDiscount: DiscountCodeBasicInput!
      ) {
        discountCodeBasicCreate(basicCodeDiscount: $basicCodeDiscount) {
          codeDiscountNode { id }
          userErrors { message }
        }
      }`,
      { variables: { basicCodeDiscount: basicInput } },
    );
    const body = (await res.json()) as {
      data?: {
        discountCodeBasicCreate?: {
          codeDiscountNode?: { id?: string } | null;
          userErrors?: Array<{ message: string }>;
        };
      };
    };
    const createdId = body.data?.discountCodeBasicCreate?.codeDiscountNode?.id ?? null;
    const err = body.data?.discountCodeBasicCreate?.userErrors?.[0]?.message;
    return { shopifyDiscountId: createdId, ...(err ? { warning: err } : {}) };
  } catch (e) {
    return {
      shopifyDiscountId: null,
      warning: e instanceof Error ? e.message : "Failed to create Shopify discount code.",
    };
  }
}

async function syncTriggeredCodeDiscounts(
  admin: AdminGraphqlClient,
  scope: ShopScope,
  discounts: StoreTriggeredDiscount[],
  combinations: DiscountCombinations,
  forceProductCombination = false,
): Promise<{ updatedDiscounts: StoreTriggeredDiscount[]; syncedCount: number; warning?: string }> {
  let changed = false;
  let syncedCount = 0;
  let firstWarning: string | undefined;
  const nextList: StoreTriggeredDiscount[] = [];

  for (const d of discounts) {
    const method = resolveTriggeredDiscountMethod(d);
    if (method !== "CODE") {
      if (d.shopifyDiscountId) {
        await deleteShopifyCodeDiscount(admin, d.shopifyDiscountId);
        changed = true;
        nextList.push({ ...d, shopifyDiscountId: null });
      } else {
        nextList.push(d);
      }
      continue;
    }

    const res = await upsertSingleCodeDiscount(
      admin,
      d,
      combinations,
      forceProductCombination,
    );
    if (res.warning && !firstWarning) firstWarning = res.warning;
    if (res.shopifyDiscountId && d.status === "ACTIVE") syncedCount += 1;
    const nextVersion = res.shopifyDiscountId ? CURRENT_CODE_SYNC_VERSION : d.syncVersion;
    if (
      res.shopifyDiscountId !== (d.shopifyDiscountId ?? null) ||
      nextVersion !== d.syncVersion
    ) {
      changed = true;
      nextList.push({
        ...d,
        shopifyDiscountId: res.shopifyDiscountId,
        ...(nextVersion !== undefined ? { syncVersion: nextVersion } : {}),
      });
    } else {
      nextList.push(d);
    }
  }

  if (changed) {
    await scope.icartMeta.update({ triggeredDiscounts: nextList });
  }

  return {
    updatedDiscounts: nextList,
    syncedCount,
    ...(firstWarning ? { warning: firstWarning } : {}),
  };
}

export const SHOPIFY_MAX_ACTIVE_APP_AUTOMATIC_DISCOUNTS = 5;
export const SHOPIFY_MAX_ACTIVE_AUTOMATIC_DISCOUNTS = 25;

export interface ShopifyAutomaticDiscountCapacity {
  totalActiveAutomatic: number;
  activeAppAutomatic: number;
  hasCartzenRewards: boolean;
  automaticCapacityReached: boolean;
}

export async function inspectShopifyAutomaticCapacity(
  admin: AdminGraphqlClient,
): Promise<ShopifyAutomaticDiscountCapacity> {
  try {
    const res = await admin.graphql(
      `#graphql
      query ICartInspectActiveAutomaticDiscounts {
        discountNodes(first: 50, query: "status:active method:automatic") {
          nodes {
            id
            discount {
              __typename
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
            discount?: { __typename?: string; title?: string } | null;
          }>;
        };
      };
    };
    const nodes = (body.data?.discountNodes?.nodes ?? []).filter((n) => Boolean(n?.id));
    let activeAppAutomatic = 0;
    let hasCartzenRewards = false;
    for (const node of nodes) {
      const title = node.discount?.title ?? "";
      const typeName = node.discount?.__typename ?? "";
      if (title === CARTZEN_APP_DISCOUNT_TITLE) hasCartzenRewards = true;
      if (typeName === "DiscountAutomaticApp") activeAppAutomatic += 1;
    }
    const totalActiveAutomatic = nodes.length;
    const automaticCapacityReached =
      !hasCartzenRewards &&
      (activeAppAutomatic >= SHOPIFY_MAX_ACTIVE_APP_AUTOMATIC_DISCOUNTS ||
        totalActiveAutomatic >= SHOPIFY_MAX_ACTIVE_AUTOMATIC_DISCOUNTS);
    return {
      totalActiveAutomatic,
      activeAppAutomatic,
      hasCartzenRewards,
      automaticCapacityReached,
    };
  } catch {
    return {
      totalActiveAutomatic: 0,
      activeAppAutomatic: 0,
      hasCartzenRewards: false,
      automaticCapacityReached: false,
    };
  }
}

export async function validateDiscountActivationEligibility(
  admin: AdminGraphqlClient,
  scope: ShopScope,
  candidate: {
    id?: string;
    code: string;
    applicationMethod: "CODE" | "AUTOMATIC";
  },
): Promise<{ allowed: true } | { allowed: false; reason: string; status: number }> {
  const quota = await checkTriggeredDiscountLimit(scope);
  if (!quota.allowed) {
    return { allowed: false, reason: quota.reason, status: 403 };
  }

  const meta = await scope.icartMeta.get();
  const normCode = candidate.code.trim().toUpperCase();
  if (candidate.applicationMethod === "CODE" && normCode) {
    const duplicate = meta.triggeredDiscounts.find(
      (d) =>
        d.id !== candidate.id &&
        d.status === "ACTIVE" &&
        resolveTriggeredDiscountMethod(d) === "CODE" &&
        String(d.code || "").trim().toUpperCase() === normCode,
    );
    if (duplicate) {
      return {
        allowed: false,
        status: 409,
        reason: `An active discount code "${normCode}" already exists. Move the existing one to Draft or Delete it before creating/activating another one.`,
      };
    }
  }

  if (candidate.applicationMethod === "AUTOMATIC") {
    const capacity = await inspectShopifyAutomaticCapacity(admin);
    if (capacity.automaticCapacityReached) {
      return {
        allowed: false,
        status: 409,
        reason: `Shopify's active automatic discount limit is reached (${capacity.activeAppAutomatic}/${SHOPIFY_MAX_ACTIVE_APP_AUTOMATIC_DISCOUNTS} app discounts, ${capacity.totalActiveAutomatic}/${SHOPIFY_MAX_ACTIVE_AUTOMATIC_DISCOUNTS} total automatic). Move an active discount to Draft or Delete one in Shopify Admin / Cartzen first so this discount can work at checkout.`,
      };
    }
  }

  return { allowed: true };
}

/** Toggle a triggered discount rule between ACTIVE and DRAFT and sync Shopify Admin + storefront. */
export async function toggleTriggeredDiscountRule(
  admin: AdminGraphqlClient,
  scope: ShopScope,
  shopShopifyGid: string | null | undefined,
  discountId: string,
): Promise<{ ok: boolean; status: "ACTIVE" | "DRAFT"; warning?: string | null }> {
  const meta = await scope.icartMeta.get();
  const target = meta.triggeredDiscounts.find((d) => d.id === discountId);
  if (!target) {
    return { ok: false, status: "DRAFT", warning: "Discount rule not found." };
  }
  const nextStatus: "ACTIVE" | "DRAFT" = target.status === "ACTIVE" ? "DRAFT" : "ACTIVE";
  if (nextStatus === "ACTIVE") {
    const eligibility = await validateDiscountActivationEligibility(admin, scope, {
      id: target.id,
      code: target.code,
      applicationMethod: resolveTriggeredDiscountMethod(target),
    });
    if (!eligibility.allowed) {
      return { ok: false, status: "DRAFT", warning: eligibility.reason };
    }
  }

  const updated = meta.triggeredDiscounts.map((d) =>
    d.id === discountId ? { ...d, status: nextStatus } : d,
  );
  await scope.icartMeta.update({ triggeredDiscounts: updated });
  const sync = await syncICartToStorefront(admin, scope, shopShopifyGid ?? undefined);

  if (nextStatus === "ACTIVE" && sync.discountWarning) {
    await scope.icartMeta.update({ triggeredDiscounts: meta.triggeredDiscounts });
    await syncICartToStorefront(admin, scope, shopShopifyGid ?? undefined);
    return {
      ok: false,
      status: "DRAFT",
      warning: `Could not activate "${target.code}" for checkout: ${sync.discountWarning}. Move an old discount to Draft or Delete it first.`,
    };
  }

  return {
    ok: !sync.discountWarning,
    status: nextStatus,
    warning: sync.warning ?? null,
  };
}

/** Delete a triggered discount rule from Shopify Admin + Cartzen store meta and re-sync storefront. */
export async function deleteTriggeredDiscountRule(
  admin: AdminGraphqlClient,
  scope: ShopScope,
  shopShopifyGid: string | null | undefined,
  discountId: string,
): Promise<{ ok: boolean; warning?: string | null }> {
  const meta = await scope.icartMeta.get();
  const target = meta.triggeredDiscounts.find((d) => d.id === discountId);
  // Only delete by stored ID: looking up by code could hit the merchant's own discount.
  if (target?.shopifyDiscountId) {
    await deleteShopifyCodeDiscount(admin, target.shopifyDiscountId);
  }
  await scope.icartMeta.update({
    triggeredDiscounts: meta.triggeredDiscounts.filter((d) => d.id !== discountId),
  });
  const sync = await syncICartToStorefront(admin, scope, shopShopifyGid ?? undefined);
  return { ok: sync.ok, warning: sync.warning ?? null };
}

export async function syncICartToStorefront(
  admin: AdminGraphqlClient,
  scope: ShopScope,
  shopShopifyGid?: string,
): Promise<{
  ok: boolean;
  warning?: string;
  /** Set only when discounts or the storefront config failed, not for add-on product notes. */
  discountWarning?: string;
  syncedDiscounts: number;
}> {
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
  const addonWarnings: string[] = [];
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

  const hasCartzenProductDiscounts =
    activeTiers.some((t) => t.rewardType === "FREE_GIFT") ||
    shopMeta.triggeredDiscounts.some(
      (td) => td.status === "ACTIVE" && td.rewardType === "FREE_GIFT",
    );

  const codeSync = await syncTriggeredCodeDiscounts(
    admin,
    scope,
    shopMeta.triggeredDiscounts,
    shopMeta.discountCombinations,
    hasCartzenProductDiscounts,
  );
  if (codeSync.warning) warnings.push(codeSync.warning);
  syncedDiscounts += codeSync.syncedCount;

  for (const td of codeSync.updatedDiscounts) {
    if (td.status !== "ACTIVE") continue;
    if (resolveTriggeredDiscountMethod(td) !== "AUTOMATIC") continue;
    activeTiers.push({
      id: `triggered-${td.id}`,
      title: td.title || td.code || "Triggered Reward",
      thresholdType: "SUBTOTAL",
      thresholdValue: Math.max(0, Number(td.triggerMinCents || 0)),
      rewardType: td.rewardType,
      discountValue: Number(td.rewardValue || 0),
      ...(td.giftProductId ? { giftProductId: td.giftProductId } : {}),
      ...(td.giftVariantId ? { giftVariantId: td.giftVariantId } : {}),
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
  let syncedAppDiscountId: string | null = null;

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
        syncedAppDiscountId = activeDiscountId;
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
        syncedDiscounts += 1;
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
      if (addonSync.warning) addonWarnings.push(addonSync.warning);
    }
    await scope.cartTemplates.update(tmpl.id, { lastSyncedAt: new Date() });
  }

  const compileTemplate = (
    tmpl: (typeof activeTemplates)[number] | undefined,
  ): CompiledCartTemplate | null => {
    if (!tmpl) return null;
    const design = parseCartDesign(tmpl.designJson);
    return {
      id: tmpl.id,
      name: tmpl.name,
      cartMode: "SLIDE_DRAWER",
      design,
      ...(allowCustomCss && tmpl.customCss ? { customCss: tmpl.customCss } : {}),
      widgets: tmpl.widgets
        .filter((w) => w.enabled)
        .map((w) => ({
          id: w.id,
          widgetType: w.widgetType,
          title: w.title,
          enabled: w.enabled,
          position: design.drawerWidgetOrder ? drawerWidgetPosition(w.widgetType, design.drawerWidgetOrder, w.position) : w.position,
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
    triggeredDiscounts: codeSync.updatedDiscounts.filter(
      (d) => d.status === "ACTIVE",
    ),
    rewardsFunctionActive:
      fnConfig.gifts.length === 0 || Boolean(syncedAppDiscountId),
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

  const warning = warnings[0] ?? addonWarnings[0];
  return {
    ok: !warning,
    ...(warning ? { warning } : {}),
    ...(warnings.length > 0 ? { discountWarning: warnings[0] } : {}),
    syncedDiscounts,
  };
}

export async function ensureUnifiedDiscountSynced(
  admin: AdminGraphqlClient,
  scope: ShopScope,
  shopShopifyGid?: string | null,
): Promise<{ migrated: boolean; warning?: string }> {
  const [activeTemplates, shopMeta] = await Promise.all([
    scope.cartTemplates.listActive(),
    scope.icartMeta.get(),
  ]);
  const hasUnsyncedCodeOffer = shopMeta.triggeredDiscounts.some(
    (d) =>
      d.status === "ACTIVE" &&
      resolveTriggeredDiscountMethod(d) === "CODE" &&
      (!d.shopifyDiscountId || (d.syncVersion ?? 0) < CURRENT_CODE_SYNC_VERSION),
  );
  if (!activeTemplates.length && !hasUnsyncedCodeOffer) return { migrated: false };

  let needsSync = hasUnsyncedCodeOffer;
  let hasUnifiedRow = false;
  const activeTiers: ProgressTierSpec[] = [];

  for (const td of shopMeta.triggeredDiscounts) {
    if (td.status !== "ACTIVE") continue;
    if (resolveTriggeredDiscountMethod(td) !== "AUTOMATIC") continue;
    activeTiers.push({
      id: `triggered-${td.id}`,
      title: td.title || td.code || "Triggered Reward",
      thresholdType: "SUBTOTAL",
      thresholdValue: Math.max(0, Number(td.triggerMinCents || 0)),
      rewardType: td.rewardType,
      discountValue: Number(td.rewardValue || 0),
      ...(td.giftProductId ? { giftProductId: td.giftProductId } : {}),
      ...(td.giftVariantId ? { giftVariantId: td.giftVariantId } : {}),
    });
  }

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
