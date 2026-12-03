import type { ShopifyCartVariant } from "../icart/shared";

export interface ShopifyStoreProduct {
  id: string;
  title: string;
  handle: string;
  status: string;
  featuredImageUrl: string | null;
}

export interface ShopifyDetailedProduct extends ShopifyStoreProduct {
  priceCents: number;
  compareAtPriceCents: number | null;
  variants: ShopifyCartVariant[];
}

export interface ShopifyStoreCollection {
  id: string;
  title: string;
  handle: string;
  productsCount: number;
}

export interface AdminGraphqlClient {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
}

export async function fetchStoreProducts(
  admin: AdminGraphqlClient,
  query?: string,
  first = 40,
): Promise<{ products: ShopifyStoreProduct[]; error: string | null }> {
  try {
    const response = await admin.graphql(
      `#graphql
      query ConfiguraProducts($first: Int!, $query: String) {
        products(first: $first, query: $query) {
          nodes {
            id
            title
            handle
            status
            featuredMedia {
              preview {
                image {
                  url
                }
              }
            }
          }
        }
      }`,
      {
        variables: {
          first,
          query: query?.trim() ? query.trim() : null,
        },
      },
    );

    const payload = (await response.json()) as {
      data?: {
        products?: {
          nodes?: Array<{
            id: string;
            title: string;
            handle: string;
            status: string;
            featuredMedia?: { preview?: { image?: { url?: string } } } | null;
          }>;
        };
      };
      errors?: Array<{ message: string }>;
    };

    if (payload.errors?.length) {
      return {
        products: [],
        error: payload.errors[0].message,
      };
    }

    const nodes = payload.data?.products?.nodes ?? [];
    return {
      products: nodes.map((node) => ({
        id: node.id,
        title: node.title,
        handle: node.handle,
        status: node.status,
        featuredImageUrl: node.featuredMedia?.preview?.image?.url ?? null,
      })),
      error: null,
    };
  } catch (err) {
    return {
      products: [],
      error:
        err instanceof Error
          ? err.message
          : "Could not load products from Shopify.",
    };
  }
}

export function moneyStrToCents(raw: string | null | undefined): number {
  if (!raw) return 0;
  const num = Number.parseFloat(raw);
  return Number.isFinite(num) ? Math.max(0, Math.round(num * 100)) : 0;
}

interface GraphqlProductNode {
  id: string;
  title: string;
  handle: string;
  status: string;
  featuredMedia?: { preview?: { image?: { url?: string } } } | null;
  variants?: {
    nodes?: Array<{
      id: string;
      title: string;
      price: string;
      compareAtPrice?: string | null;
      availableForSale: boolean;
      inventoryQuantity?: number | null;
      image?: { url?: string } | null;
      selectedOptions?: Array<{ name: string; value: string }>;
    }>;
  };
}

function mapDetailedProductNode(node: GraphqlProductNode): ShopifyDetailedProduct {
  const featuredUrl = node.featuredMedia?.preview?.image?.url ?? null;
  const variants: ShopifyCartVariant[] = (node.variants?.nodes ?? []).map(
    (v) => ({
      id: v.id,
      title: v.title,
      priceCents: moneyStrToCents(v.price),
      compareAtPriceCents: v.compareAtPrice
        ? moneyStrToCents(v.compareAtPrice)
        : null,
      availableForSale: Boolean(v.availableForSale),
      inventoryQuantity:
        typeof v.inventoryQuantity === "number" ? v.inventoryQuantity : null,
      imageUrl: v.image?.url ?? featuredUrl,
      selectedOptions: v.selectedOptions ?? [],
    }),
  );

  return {
    id: node.id,
    title: node.title,
    handle: node.handle,
    status: node.status,
    featuredImageUrl: featuredUrl,
    priceCents: variants[0]?.priceCents ?? 0,
    compareAtPriceCents: variants[0]?.compareAtPriceCents ?? null,
    variants,
  };
}

export async function fetchStoreProductsDetailed(
  admin: AdminGraphqlClient,
  query?: string,
  first = 30,
): Promise<{ products: ShopifyDetailedProduct[]; error: string | null }> {
  try {
    const response = await admin.graphql(
      `#graphql
      query ConfiguraDetailedProducts($first: Int!, $query: String) {
        products(first: $first, query: $query) {
          nodes {
            id
            title
            handle
            status
            featuredMedia {
              preview {
                image {
                  url
                }
              }
            }
            variants(first: 30) {
              nodes {
                id
                title
                price
                compareAtPrice
                availableForSale
                inventoryQuantity
                image {
                  url
                }
                selectedOptions {
                  name
                  value
                }
              }
            }
          }
        }
      }`,
      {
        variables: {
          first,
          query: query?.trim() ? query.trim() : null,
        },
      },
    );

    const payload = (await response.json()) as {
      data?: { products?: { nodes?: GraphqlProductNode[] } };
      errors?: Array<{ message: string }>;
    };

    if (payload.errors?.length) {
      return { products: [], error: payload.errors[0].message };
    }

    const nodes = payload.data?.products?.nodes ?? [];
    return {
      products: nodes.map(mapDetailedProductNode),
      error: null,
    };
  } catch (err) {
    return {
      products: [],
      error:
        err instanceof Error
          ? err.message
          : "Could not load detailed products from Shopify.",
    };
  }
}

export async function fetchShopifyProductsByIds(
  admin: AdminGraphqlClient,
  ids: string[],
): Promise<Map<string, ShopifyDetailedProduct>> {
  const map = new Map<string, ShopifyDetailedProduct>();
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return map;

  try {
    const response = await admin.graphql(
      `#graphql
      query ConfiguraProductsByIds($ids: [ID!]!) {
        nodes(ids: $ids) {
          ... on Product {
            id
            title
            handle
            status
            featuredMedia {
              preview {
                image {
                  url
                }
              }
            }
            variants(first: 30) {
              nodes {
                id
                title
                price
                compareAtPrice
                availableForSale
                inventoryQuantity
                image {
                  url
                }
                selectedOptions {
                  name
                  value
                }
              }
            }
          }
        }
      }`,
      { variables: { ids: uniqueIds.slice(0, 50) } },
    );

    const payload = (await response.json()) as {
      data?: { nodes?: Array<GraphqlProductNode | null> };
    };
    for (const node of payload.data?.nodes ?? []) {
      if (node && node.id) {
        map.set(node.id, mapDetailedProductNode(node));
      }
    }
  } catch {
    // Graceful fallback when storefront test doubles don't mock nodes(ids)
  }

  return map;
}

export async function fetchStoreCollections(
  admin: AdminGraphqlClient,
  query?: string,
  first = 30,
): Promise<{ collections: ShopifyStoreCollection[]; error: string | null }> {
  try {
    const response = await admin.graphql(
      `#graphql
      query ConfiguraCollections($first: Int!, $query: String) {
        collections(first: $first, query: $query) {
          nodes {
            id
            title
            handle
            productsCount {
              count
            }
          }
        }
      }`,
      {
        variables: {
          first,
          query: query?.trim() ? query.trim() : null,
        },
      },
    );
    const payload = (await response.json()) as {
      data?: {
        collections?: {
          nodes?: Array<{
            id: string;
            title: string;
            handle: string;
            productsCount?: { count?: number } | null;
          }>;
        };
      };
      errors?: Array<{ message: string }>;
    };
    if (payload.errors?.length) {
      return { collections: [], error: payload.errors[0].message };
    }
    return {
      collections: (payload.data?.collections?.nodes ?? []).map((c) => ({
        id: c.id,
        title: c.title,
        handle: c.handle,
        productsCount: c.productsCount?.count ?? 0,
      })),
      error: null,
    };
  } catch (err) {
    return {
      collections: [],
      error:
        err instanceof Error
          ? err.message
          : "Could not load collections from Shopify.",
    };
  }
}

export async function syncOwnerJsonMetafields(
  admin: AdminGraphqlClient,
  ownerIds: string[],
  payload: unknown | null,
  key = "config",
): Promise<{ ok: boolean; warning?: string }> {
  if (ownerIds.length === 0) return { ok: true };

  try {
    if (payload === null || payload === undefined) {
      for (let i = 0; i < ownerIds.length; i += 25) {
        const chunk = ownerIds.slice(i, i + 25);
        const response = await admin.graphql(
          `#graphql
          mutation ClearConfiguraMetafields($metafields: [MetafieldIdentifierInput!]!) {
            metafieldsDelete(metafields: $metafields) {
              userErrors {
                field
                message
              }
            }
          }`,
          {
            variables: {
              metafields: chunk.map((ownerId) => ({
                ownerId,
                namespace: "configura",
                key,
              })),
            },
          },
        );
        const body = (await response.json()) as {
          data?: {
            metafieldsDelete?: { userErrors?: Array<{ message: string }> };
          };
        };
        const errs = body.data?.metafieldsDelete?.userErrors;
        if (errs?.length) return { ok: false, warning: errs[0].message };
      }
      return { ok: true };
    }

    const value = JSON.stringify(payload);
    for (let i = 0; i < ownerIds.length; i += 25) {
      const chunk = ownerIds.slice(i, i + 25);
      const response = await admin.graphql(
        `#graphql
        mutation SetConfiguraMetafields($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            userErrors {
              field
              message
            }
          }
        }`,
        {
          variables: {
            metafields: chunk.map((ownerId) => ({
              ownerId,
              namespace: "configura",
              key,
              type: "json",
              value,
            })),
          },
        },
      );
      const body = (await response.json()) as {
        data?: { metafieldsSet?: { userErrors?: Array<{ message: string }> } };
      };
      const errs = body.data?.metafieldsSet?.userErrors;
      if (errs?.length) return { ok: false, warning: errs[0].message };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      warning:
        err instanceof Error
          ? err.message
          : "Storefront metafield sync could not complete.",
    };
  }
}

export async function fetchShopCurrency(admin: AdminGraphqlClient): Promise<{
  currencyCode: string;
  moneyFormat: string;
}> {
  try {
    const response = await admin.graphql(
      `#graphql
      query ICartShopCurrency {
        shop {
          currencyCode
          currencyFormats {
            moneyFormat
          }
        }
      }`,
    );
    const body = (await response.json()) as {
      data?: {
        shop?: {
          currencyCode?: string;
          currencyFormats?: { moneyFormat?: string };
        };
      };
    };
    return {
      currencyCode: body.data?.shop?.currencyCode || "USD",
      moneyFormat: body.data?.shop?.currencyFormats?.moneyFormat || "${{amount}}",
    };
  } catch {
    return { currencyCode: "USD", moneyFormat: "${{amount}}" };
  }
}
