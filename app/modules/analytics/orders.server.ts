import type { AdminGraphqlClient } from "../products/shopify-products.server";
import { parseCartReportingDays } from "../icart/shared";

export interface ShopifyOrderAnalyticsRow {
  id: string;
  name: string;
  createdAt: string;
  financialStatus: string;
  isTest: boolean;
  totalCents: number;
  currencyCode: string;
  itemCount: number;
  attributedToCartzen: boolean;
  attributedTemplateId: string | null;
  upsellCents: number;
  addonCents: number;
  giftItemCount: number;
}

export interface ShopifyOrderAnalyticsSummary {
  status: "ok" | "missing_scope" | "error";
  error?: string | null;
  days: number;
  totalOrders: number;
  paidOrders: number;
  testOrders: number;
  storeRevenueCents: number;
  attributedOrders: number;
  attributedRevenueCents: number;
  cartzenUpsellRevenueCents: number;
  cartzenAddonRevenueCents: number;
  currencyCode: string | null;
  orders: ShopifyOrderAnalyticsRow[];
  dailyOrderSeries: Array<{
    date: string;
    orderCount: number;
    storeRevenueCents: number;
    attributedRevenueCents: number;
  }>;
}

function moneyStringToCents(amount: unknown): number {
  const num = Number.parseFloat(String(amount ?? "0"));
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.round(num * 100));
}

function readAttrMap(
  attrs: Array<{ key?: string | null; name?: string | null; value?: string | null }> | null | undefined,
): Record<string, string> {
  const map: Record<string, string> = {};
  if (!Array.isArray(attrs)) return map;
  for (const attr of attrs) {
    const key = String(attr?.key ?? attr?.name ?? "").trim();
    if (!key) continue;
    map[key] = String(attr?.value ?? "").trim();
  }
  return map;
}

export interface WebhookOrderAttribution {
  orderId: string;
  templateId: string | null;
  attributedToCartzen: boolean;
  upsellItems: WebhookOrderItem[];
  addonItems: WebhookOrderItem[];
}

export interface WebhookOrderItem {
  upsellProductId: string;
  variantId: string;
  quantity: number;
  revenueCents: number;
}

/**
 * Extracts Cartzen attribution and upsell/add-on revenue from a Shopify
 * `orders/create` webhook REST payload so live orders sync even if browser App Proxy fails.
 */
export function extractWebhookOrderAttribution(
  payload: Record<string, unknown>,
  knownDiscountCodes: string[] = [],
): WebhookOrderAttribution {
  const orderId = String(payload.admin_graphql_api_id ?? payload.id ?? "").trim();
  const noteAttrs = readAttrMap(
    payload.note_attributes as Array<{ name?: string; value?: string }> | undefined,
  );
  const templateId = noteAttrs._cartzen_template || null;
  let attributed = Boolean(
    noteAttrs._cartzen_attributed === "true" ||
      noteAttrs._icart_addon === "yes" ||
      noteAttrs._icart_subscribe === "yes" ||
      templateId,
  );

  const discountCodes = Array.isArray(payload.discount_codes)
    ? (payload.discount_codes as Array<{ code?: string }>).map((d) =>
        String(d?.code ?? "").trim().toUpperCase(),
      )
    : [];
  const codeSet = new Set(knownDiscountCodes.map((c) => c.trim().toUpperCase()).filter(Boolean));
  if (discountCodes.some((c) => codeSet.has(c))) {
    attributed = true;
  }

  const upsellItems: WebhookOrderItem[] = [];
  const addonItems: WebhookOrderItem[] = [];

  const lineItems = Array.isArray(payload.line_items)
    ? (payload.line_items as Array<Record<string, unknown>>)
    : [];

  for (const item of lineItems) {
    const props = readAttrMap(
      item.properties as Array<{ name?: string; value?: string }> | undefined,
    );
    const qty = Math.max(1, Number(item.quantity ?? 1) || 1);
    const unitCents = moneyStringToCents(item.price);
    // discount_allocations includes code and function discounts; total_discount does not.
    const allocations = Array.isArray(item.discount_allocations)
      ? (item.discount_allocations as Array<{ amount?: string }>)
      : [];
    const totalDiscountCents = allocations.length
      ? allocations.reduce((sum, a) => sum + moneyStringToCents(a.amount), 0)
      : moneyStringToCents(item.total_discount);
    const lineCents = Math.max(0, unitCents * qty - totalDiscountCents);
    const vid = item.variant_id ? String(item.variant_id) : "item";

    if (props._icart_addon === "true") {
      attributed = true;
      addonItems.push({
        upsellProductId: `addon:${vid}:order:${orderId}`,
        variantId: vid,
        quantity: qty,
        revenueCents: lineCents,
      });
    } else if (props._icart_upsell === "true") {
      attributed = true;
      upsellItems.push({
        upsellProductId: `upsell:${vid}:order:${orderId}`,
        variantId: vid,
        quantity: qty,
        revenueCents: lineCents,
      });
    } else if (props._icart_gift === "true") {
      attributed = true;
    }
  }

  return {
    orderId,
    templateId,
    attributedToCartzen: attributed,
    upsellItems,
    addonItems,
  };
}

type OrdersBody = {
  data?: {
    orders?: {
      pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
      nodes?: Array<{
        id: string;
        name: string;
        createdAt: string;
        test?: boolean;
        displayFinancialStatus?: string | null;
        cancelledAt?: string | null;
        discountCodes?: string[];
        totalPriceSet?: { shopMoney?: { amount?: string; currencyCode?: string } };
        customAttributes?: Array<{ key?: string | null; value?: string | null }>;
        lineItems?: {
          nodes?: Array<{
            title?: string;
            quantity?: number;
            discountedTotalSet?: { shopMoney?: { amount?: string; currencyCode?: string } };
            customAttributes?: Array<{ key?: string | null; value?: string | null }>;
          }>;
        };
      }>;
    };
};
errors?: Array<{ message: string; extensions?: { code?: string } }>;
    };

export async function fetchShopifyOrderAnalytics(
  admin: AdminGraphqlClient,
  daysInput?: number,
  options?: { templateId?: string | null; knownDiscountCodes?: string[] },
): Promise<ShopifyOrderAnalyticsSummary> {
  const days = parseCartReportingDays(daysInput);
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));

  const dayMap = new Map<
    string,
    { date: string; orderCount: number; storeRevenueCents: number; attributedRevenueCents: number }
  >();
  for (let i = 0; i < days; i += 1) {
    const d = new Date(since);
    d.setUTCDate(since.getUTCDate() + i);
    const key = d.toISOString().slice(0, 10);
    dayMap.set(key, {
      date: key,
      orderCount: 0,
      storeRevenueCents: 0,
      attributedRevenueCents: 0,
    });
  }

  const emptySummary = (
    status: ShopifyOrderAnalyticsSummary["status"],
    error?: string | null,
  ): ShopifyOrderAnalyticsSummary => ({
    status,
    error: error ?? null,
    days,
    totalOrders: 0,
    paidOrders: 0,
    testOrders: 0,
    storeRevenueCents: 0,
    attributedOrders: 0,
    attributedRevenueCents: 0,
    cartzenUpsellRevenueCents: 0,
    cartzenAddonRevenueCents: 0,
    currencyCode: null,
    orders: [],
    dailyOrderSeries: Array.from(dayMap.values()),
  });

  const sinceIso = since.toISOString();
  const codeSet = new Set(
    (options?.knownDiscountCodes ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean),
  );

  try {
    // Newest first, 100 per page; the page cap keeps the dashboard load bounded.
    const MAX_PAGES = 10;
    type OrderNode = NonNullable<NonNullable<NonNullable<OrdersBody["data"]>["orders"]>["nodes"]>[number];
    const nodes: OrderNode[] = [];
    let after: string | null = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const response: Response = await admin.graphql(
        `#graphql
        query CartzenRecentOrders($query: String!, $after: String) {
          orders(first: 100, after: $after, sortKey: CREATED_AT, reverse: true, query: $query) {
            pageInfo { hasNextPage endCursor }
            nodes {
              id
              name
              createdAt
              test
              displayFinancialStatus
              cancelledAt
              discountCodes
              totalPriceSet {
                shopMoney {
                  amount
                  currencyCode
                }
              }
              customAttributes {
                key
                value
              }
              lineItems(first: 50) {
                nodes {
                  title
                  quantity
                  discountedTotalSet {
                    shopMoney {
                      amount
                      currencyCode
                    }
                  }
                  customAttributes {
                    key
                    value
                  }
                }
              }
            }
          }
        }`,
        { variables: { query: `created_at:>=${sinceIso}`, after } },
      );

      const body = (await response.json()) as OrdersBody;

      if (body.errors?.length) {
        const msg = body.errors[0].message || "Unable to read Shopify orders.";
        const isScope =
          /read_orders|access denied/i.test(msg) ||
          body.errors.some((e) => e.extensions?.code === "ACCESS_DENIED");
        return emptySummary(isScope ? "missing_scope" : "error", msg);
      }

      nodes.push(...(body.data?.orders?.nodes ?? []));
      const info = body.data?.orders?.pageInfo;
      after = info?.hasNextPage ? info.endCursor ?? null : null;
      if (!after) break;
    }

    let totalOrders = 0;
    let paidOrders = 0;
    let testOrders = 0;
    let storeRevenueCents = 0;
    let attributedOrders = 0;
    let attributedRevenueCents = 0;
    let cartzenUpsellRevenueCents = 0;
    let cartzenAddonRevenueCents = 0;
    let currencyCode: string | null = null;
    const rows: ShopifyOrderAnalyticsRow[] = [];

    for (const order of nodes) {
      if (order.cancelledAt) continue;
      const attrs = readAttrMap(order.customAttributes);
      const attributedTemplateId = attrs._cartzen_template || null;
      if (
        options?.templateId &&
        options.templateId !== "all" &&
        attributedTemplateId &&
        attributedTemplateId !== options.templateId
      ) {
        continue;
      }

      const orderCents = moneyStringToCents(order.totalPriceSet?.shopMoney?.amount);
      if (!currencyCode && order.totalPriceSet?.shopMoney?.currencyCode) {
        currencyCode = order.totalPriceSet.shopMoney.currencyCode;
      }

      let attributed = Boolean(
        attrs._cartzen_attributed === "true" ||
          attrs._icart_addon === "yes" ||
          attrs._icart_subscribe === "yes" ||
          attributedTemplateId,
      );
      if (
        Array.isArray(order.discountCodes) &&
        order.discountCodes.some((c) => codeSet.has(String(c).trim().toUpperCase()))
      ) {
        attributed = true;
      }

      let itemCount = 0;
      let upsellCents = 0;
      let addonCents = 0;
      let giftItemCount = 0;

      for (const li of order.lineItems?.nodes ?? []) {
        const qty = Math.max(0, Number(li.quantity ?? 0) || 0);
        itemCount += qty;
        const liAttrs = readAttrMap(li.customAttributes);
        const liCents = moneyStringToCents(li.discountedTotalSet?.shopMoney?.amount);
        if (liAttrs._icart_addon === "true") {
          attributed = true;
          addonCents += liCents;
        } else if (liAttrs._icart_upsell === "true") {
          attributed = true;
          upsellCents += liCents;
        } else if (liAttrs._icart_gift === "true") {
          attributed = true;
          giftItemCount += qty;
        }
      }

      totalOrders += 1;
      const fin = String(order.displayFinancialStatus ?? "").toUpperCase();
      if (fin === "PAID" || fin === "AUTHORIZED" || fin === "PARTIALLY_PAID") {
        paidOrders += 1;
      }
      if (order.test) testOrders += 1;
      storeRevenueCents += orderCents;
      if (attributed) {
        attributedOrders += 1;
        attributedRevenueCents += orderCents;
      }
      cartzenUpsellRevenueCents += upsellCents;
      cartzenAddonRevenueCents += addonCents;

      const dayKey = String(order.createdAt ?? "").slice(0, 10);
      const bucket = dayMap.get(dayKey);
      if (bucket) {
        bucket.orderCount += 1;
        bucket.storeRevenueCents += orderCents;
        if (attributed) bucket.attributedRevenueCents += orderCents;
      }

      if (rows.length < 25) {
        rows.push({
          id: order.id,
          name: order.name,
          createdAt: order.createdAt,
          financialStatus: fin || "PENDING",
          isTest: Boolean(order.test),
          totalCents: orderCents,
          currencyCode: order.totalPriceSet?.shopMoney?.currencyCode || currencyCode || "USD",
          itemCount,
          attributedToCartzen: attributed,
          attributedTemplateId,
          upsellCents,
          addonCents,
          giftItemCount,
        });
      }
    }

    return {
      status: "ok",
      error: null,
      days,
      totalOrders,
      paidOrders,
      testOrders,
      storeRevenueCents,
      attributedOrders,
      attributedRevenueCents,
      cartzenUpsellRevenueCents,
      cartzenAddonRevenueCents,
      currencyCode,
      orders: rows,
      dailyOrderSeries: Array.from(dayMap.values()),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to fetch Shopify orders.";
    const isScope = /read_orders|access denied|403/i.test(msg);
    return emptySummary(isScope ? "missing_scope" : "error", msg);
  }
}
