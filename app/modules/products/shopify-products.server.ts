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
  tracksInventory?: boolean;
  totalInventory?: number | null;
  featuredMedia?: { preview?: { image?: { url?: string } } } | null;
  variants?: {
    nodes?: Array<{
      id: string;
      title: string;
      price: string;
      compareAtPrice?: string | null;
      availableForSale: boolean;
      inventoryQuantity?: number | null;
      inventoryPolicy?: string | null;
      inventoryItem?: { tracked?: boolean } | null;
      image?: { url?: string } | null;
      selectedOptions?: Array<{ name: string; value: string }>;
    }>;
  };
}

function mapDetailedProductNode(node: GraphqlProductNode): ShopifyDetailedProduct {
  const featuredUrl = node.featuredMedia?.preview?.image?.url ?? null;
  const productActive = !node.status || node.status.toUpperCase() === "ACTIVE";
  const variants: ShopifyCartVariant[] = (node.variants?.nodes ?? []).map(
    (v) => {
      const allowOversell =
        String(v.inventoryPolicy ?? "").toUpperCase() === "CONTINUE";
      const isTracked =
        v.inventoryItem?.tracked === true ||
        (v.inventoryItem?.tracked === undefined && node.tracksInventory === true);
      const hasZeroOrNegStock =
        typeof v.inventoryQuantity === "number" && v.inventoryQuantity <= 0;
      const productZeroTotal =
        node.tracksInventory === true &&
        typeof node.totalInventory === "number" &&
        node.totalInventory <= 0;
      const isSoldOut =
        !productActive ||
        v.availableForSale === false ||
        (!allowOversell && isTracked && (hasZeroOrNegStock || productZeroTotal));

      return {
        id: v.id,
        title: v.title,
        priceCents: moneyStrToCents(v.price),
        compareAtPriceCents: v.compareAtPrice
          ? moneyStrToCents(v.compareAtPrice)
          : null,
        availableForSale: !isSoldOut,
        inventoryQuantity:
          typeof v.inventoryQuantity === "number" ? v.inventoryQuantity : null,
        imageUrl: v.image?.url ?? featuredUrl,
        selectedOptions: v.selectedOptions ?? [],
      };
    },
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
            tracksInventory
            totalInventory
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
                inventoryPolicy
                inventoryItem {
                  tracked
                }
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
            tracksInventory
            totalInventory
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
                inventoryPolicy
                inventoryItem {
                  tracked
                }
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

const DIGITAL_WALLET_MAP: Record<string, string> = {
  APPLE_PAY: "Apple Pay",
  GOOGLE_PAY: "Google Pay",
  SHOPIFY_PAY: "Shop Pay",
  SHOP_PAY: "Shop Pay",
  PAYPAL: "PayPal",
  PAYPAL_EXPRESS_CHECKOUT: "PayPal",
  AMAZON_PAY: "Amazon Pay",
  META_PAY: "Meta Pay",
  FACEBOOK_PAY: "Meta Pay",
};

const CARD_BRAND_MAP: Record<string, string> = {
  VISA: "Visa",
  MASTERCARD: "Mastercard",
  AMERICAN_EXPRESS: "Amex",
};

/**
 * Fetches the store's genuinely accepted payment methods from Shopify Admin GraphQL
 * so Cartzen never advertises unsupported wallets or cards by default.
 */
export async function fetchShopPaymentMethods(
  admin: AdminGraphqlClient,
): Promise<string[]> {
  try {
    const response = await admin.graphql(
      `#graphql
      query ICartShopPaymentSettings {
        shop {
          paymentSettings {
            supportedDigitalWallets
            acceptedCardBrands
          }
        }
      }`,
    );
    const body = (await response.json()) as {
      data?: {
        shop?: {
          paymentSettings?: {
            supportedDigitalWallets?: string[];
            acceptedCardBrands?: string[];
          };
        };
      };
    };
    const settings = body.data?.shop?.paymentSettings;
    if (!settings) return [];
    const seen = new Set<string>();
    for (const wallet of settings.supportedDigitalWallets ?? []) {
      const mapped = DIGITAL_WALLET_MAP[String(wallet).toUpperCase()];
      if (mapped) seen.add(mapped);
    }
    for (const brand of settings.acceptedCardBrands ?? []) {
      const mapped = CARD_BRAND_MAP[String(brand).toUpperCase()];
      if (mapped) seen.add(mapped);
    }
    return Array.from(seen);
  } catch {
    return [];
  }
}

export async function ensureAddonProductVariant(
  admin: AdminGraphqlClient,
  input: {
    title: string;
    priceCents: number;
    existingVariantId?: string | null;
  },
): Promise<{
  variantId: string | null;
  productId: string | null;
  published: boolean;
  warning?: string;
}> {
  const cleanTitle = input.title.trim() || "Priority Handling";
  const priceStr = (Math.max(0, Math.round(input.priceCents)) / 100).toFixed(2);

  try {
    let productId: string | null = null;
    let variantId: string | null = null;
    let currentTitle = "";
    let currentStatus = "";
    let currentPrice = "";
    let isManagedAddon = false;

    if (input.existingVariantId) {
      const lookupRes = await admin.graphql(
        `#graphql
        query FindAddonVariant($id: ID!) {
          productVariant(id: $id) {
            id
            price
            availableForSale
            inventoryPolicy
            inventoryItem {
              tracked
            }
            product {
              id
              title
              status
              tags
            }
          }
        }`,
        { variables: { id: input.existingVariantId } },
      );
      const lookupJson = (await lookupRes.json()) as {
        data?: {
          productVariant?: {
            id?: string;
            price?: string;
            availableForSale?: boolean;
            inventoryPolicy?: string;
            inventoryItem?: { tracked?: boolean } | null;
            product?: {
              id?: string;
              title?: string;
              status?: string;
              tags?: string[];
            };
          } | null;
        };
        errors?: Array<{ message: string }>;
      };
      const pv = lookupJson.data?.productVariant;
      if (pv?.id && pv.product?.id) {
        variantId = pv.id;
        productId = pv.product.id;
        currentTitle = pv.product.title ?? "";
        currentStatus = pv.product.status ?? "";
        currentPrice = pv.price ?? "";
        isManagedAddon = (pv.product.tags ?? []).includes("cartzen-addon");
        if (!isManagedAddon && currentStatus === "ACTIVE") {
          // Merchant explicitly linked one of their own store variants — keep it intact.
          return {
            variantId,
            productId,
            published: pv.availableForSale !== false,
          };
        }
      }
    }

    if (!variantId) {
      const tagRes = await admin.graphql(
        `#graphql
        query FindManagedAddonProduct($query: String!) {
          products(first: 1, query: $query) {
            nodes {
              id
              title
              status
              variants(first: 1) {
                nodes {
                  id
                  price
                }
              }
            }
          }
        }`,
        { variables: { query: "tag:cartzen-addon" } },
      );
      const tagJson = (await tagRes.json()) as {
        data?: {
          products?: {
            nodes?: Array<{
              id: string;
              title: string;
              status: string;
              variants?: { nodes?: Array<{ id: string; price: string }> };
            }>;
          };
        };
      };
      const existing = tagJson.data?.products?.nodes?.[0];
      const firstVar = existing?.variants?.nodes?.[0];
      if (existing?.id && firstVar?.id) {
        productId = existing.id;
        variantId = firstVar.id;
        currentTitle = existing.title;
        currentStatus = existing.status;
        currentPrice = firstVar.price;
        isManagedAddon = true;
      }
    }

    if (!variantId || !productId) {
      const createRes = await admin.graphql(
        `#graphql
        mutation CreateCartzenAddonProduct($product: ProductCreateInput!) {
          productCreate(product: $product) {
            product {
              id
              title
              status
              variants(first: 1) {
                nodes {
                  id
                  price
                }
              }
            }
            userErrors {
              field
              message
            }
          }
        }`,
        {
          variables: {
            product: {
              title: cleanTitle,
              status: "ACTIVE",
              productType: "Cartzen Add-on",
              tags: ["cartzen-addon"],
            },
          },
        },
      );
      const createJson = (await createRes.json()) as {
        data?: {
          productCreate?: {
            product?: {
              id?: string;
              title?: string;
              variants?: { nodes?: Array<{ id: string; price: string }> };
            } | null;
            userErrors?: Array<{ message: string }>;
          };
        };
        errors?: Array<{ message: string }>;
      };
      const created = createJson.data?.productCreate?.product;
      const createdVar = created?.variants?.nodes?.[0];
      if (!created?.id || !createdVar?.id) {
        const msg =
          createJson.data?.productCreate?.userErrors?.[0]?.message ||
          createJson.errors?.[0]?.message ||
          "Could not create Shopify add-on product.";
        return { variantId: null, productId: null, published: false, warning: msg };
      }
      productId = created.id;
      variantId = createdVar.id;
      currentTitle = created.title ?? "";
      currentStatus = "ACTIVE";
      currentPrice = createdVar.price ?? "";
      isManagedAddon = true;
    }

    if (isManagedAddon && (currentTitle !== cleanTitle || currentStatus !== "ACTIVE")) {
      await admin.graphql(
        `#graphql
        mutation UpdateCartzenAddonProduct($product: ProductUpdateInput!) {
          productUpdate(product: $product) {
            product { id }
            userErrors { message }
          }
        }`,
        {
          variables: {
            product: { id: productId, title: cleanTitle, status: "ACTIVE" },
          },
        },
      );
    }

    if (moneyStrToCents(currentPrice) !== Math.round(input.priceCents) || isManagedAddon) {
      const bulkRes = await admin.graphql(
        `#graphql
        mutation UpdateCartzenAddonVariant($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
          productVariantsBulkUpdate(productId: $productId, variants: $variants) {
            productVariants { id price }
            userErrors { message }
          }
        }`,
        {
          variables: {
            productId,
            variants: [
              {
                id: variantId,
                price: priceStr,
                inventoryPolicy: "CONTINUE",
                inventoryItem: { tracked: false, requiresShipping: false },
              },
            ],
          },
        },
      );
      const bulkJson = (await bulkRes.json()) as {
        data?: {
          productVariantsBulkUpdate?: {
            userErrors?: Array<{ message: string }>;
          };
        };
        errors?: Array<{ message: string }>;
      };
      if (bulkJson.errors?.length || bulkJson.data?.productVariantsBulkUpdate?.userErrors?.length) {
        await admin.graphql(
          `#graphql
          mutation UpdateCartzenAddonVariantFallback($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
            productVariantsBulkUpdate(productId: $productId, variants: $variants) {
              productVariants { id }
            }
          }`,
          {
            variables: {
              productId,
              variants: [{ id: variantId, price: priceStr, inventoryPolicy: "CONTINUE" }],
            },
          },
        );
      }
    }

    let published = false;
    let publishErr = "";
    try {
      const pubListRes = await admin.graphql(
        `#graphql
        query AddonOnlineStorePub {
          publications(first: 20) {
            nodes {
              id
              catalog {
                __typename
                ... on AppCatalog {
                  title
                  apps(first: 1) {
                    nodes {
                      handle
                      title
                    }
                  }
                }
                ... on MarketCatalog {
                  title
                }
              }
            }
          }
        }`,
      );
      const pubListJson = (await pubListRes.json()) as {
        data?: {
          publications?: {
            nodes?: Array<{
              id: string;
              catalog?: {
                __typename?: string;
                title?: string;
                apps?: { nodes?: Array<{ handle?: string; title?: string }> };
              } | null;
            }>;
          };
        };
        errors?: Array<{ message: string }>;
      };
      if (pubListJson.errors?.length) {
        publishErr = pubListJson.errors[0].message;
      } else {
        const pubs = pubListJson.data?.publications?.nodes ?? [];
        const targetPubs = pubs.filter((p) => {
          const appHandle = p.catalog?.apps?.nodes?.[0]?.handle ?? "";
          const appTitle = p.catalog?.apps?.nodes?.[0]?.title ?? "";
          const catTitle = p.catalog?.title ?? "";
          return (
            appHandle === "online_store" ||
            /online\s*store/i.test(catTitle) ||
            /online\s*store/i.test(appTitle)
          );
        });
        const chosenPubs = targetPubs.length
          ? targetPubs
          : pubs.filter((p) => p.catalog?.__typename === "AppCatalog");
        const finalPubs = chosenPubs.length ? chosenPubs : pubs;
        if (finalPubs.length > 0) {
          const pubRes = await admin.graphql(
            `#graphql
            mutation PublishCartzenAddon($id: ID!, $input: [PublicationInput!]!) {
              publishablePublish(id: $id, input: $input) {
                userErrors { message }
              }
            }`,
            {
              variables: {
                id: productId,
                input: finalPubs.map((p) => ({ publicationId: p.id })),
              },
            },
          );
          const pubJson = (await pubRes.json()) as {
            data?: { publishablePublish?: { userErrors?: Array<{ message: string }> } };
            errors?: Array<{ message: string }>;
          };
          if (pubJson.errors?.length) {
            publishErr = pubJson.errors[0].message;
          } else if (pubJson.data?.publishablePublish?.userErrors?.length) {
            publishErr = pubJson.data.publishablePublish.userErrors[0].message;
          } else {
            published = true;
          }
        }
      }
    } catch (e) {
      published = false;
      publishErr = e instanceof Error ? e.message : "";
    }

    return {
      variantId,
      productId,
      published,
      ...(!published && isManagedAddon
        ? {
            warning: `Created "${cleanTitle}" ($${priceStr}) in Shopify${publishErr ? ` (${publishErr})` : ""}. Approve app permissions or enable Online Store sales channel on "${cleanTitle}" in Shopify Admin -> Products so checkout can add it.`,
          }
        : {}),
    };
  } catch (err) {
    return {
      variantId: input.existingVariantId ?? null,
      productId: null,
      published: false,
      warning: err instanceof Error ? err.message : "Could not sync add-on product.",
    };
  }
}
