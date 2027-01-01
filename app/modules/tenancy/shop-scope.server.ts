import {
  Prisma,
  type CartAnalyticsEventType,
  type CartMode,
  type CartStatus,
  type CartWidgetType,
  type PlanTier,
  type PrismaClient,
  type Role,
} from "@prisma/client";

import {
  CART_WIDGET_META,
  DEFAULT_CART_DESIGN,
  defaultWidgetConfig,
  parseCartReportingDays,
  parseShopICartMeta,
  type CartWidgetTypeValue,
  type ShopICartMeta,
} from "../icart/shared";
import { hasFeature } from "../entitlements/shared";

function requireId(value: string, label: string): string {
  if (!value) throw new Error(`${label} is required`);
  return value;
}

export function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

const STARTER_DEFAULT_ENABLED = new Set<CartWidgetTypeValue>([
  "HEADER",
  "PROGRESS_BAR",
  "CART_ITEMS",
  "PRODUCT_UPSELL",
  "CHECKOUT_BUTTON",
]);

const STARTER_WIDGET_STACK: CartWidgetTypeValue[] = [
  "HEADER",
  "PROGRESS_BAR",
  "CART_ITEMS",
  "PRODUCT_UPSELL",
  "CHECKOUT_ADDONS",
  "DISCOUNT_BOX",
  "COUNTDOWN_TIMER",
  "TRUST_BADGES",
  "CHECKOUT_BUTTON",
];

/**
 * Tenant-isolated data layer: every query is strictly scoped to a single `shopId`.
 */
export function shopScope(db: PrismaClient, shopId: string) {
  if (!shopId) throw new Error("shopScope requires a shop ID");

  const memberKey = (shopifyUserId: string) => ({
    shopId_shopifyUserId: {
      shopId,
      shopifyUserId: requireId(shopifyUserId, "A Shopify user ID"),
    },
  });

  const shopPlanFields = {
    isDevelopmentStore: true,
    subscription: { select: { planTier: true } },
  } as const;
  const canUseCustomCss = (shop: {
    isDevelopmentStore: boolean | null;
    subscription: { planTier: PlanTier } | null;
  } | null) => hasFeature(
    shop?.subscription?.planTier ?? "FREE",
    "feature.custom_css",
    shop?.isDevelopmentStore === true,
  );

  return {
    shopId,
    icartMeta: {
      get: async (): Promise<ShopICartMeta> => {
        const s = await db.shop.findUnique({
          where: { id: shopId },
          select: { icartMeta: true },
        });
        return parseShopICartMeta(s?.icartMeta);
      },
      update: async (patch: Partial<ShopICartMeta>): Promise<ShopICartMeta> => {
        const current = await db.shop.findUnique({
          where: { id: shopId },
          select: { icartMeta: true },
        });
        const merged: ShopICartMeta = {
          ...parseShopICartMeta(current?.icartMeta),
          ...patch,
        };
        await db.shop.update({
          where: { id: shopId },
          data: { icartMeta: merged as unknown as Prisma.InputJsonValue },
        });
        return merged;
      },
    },
    subscription: {
      get: async () => {
        const shop = await db.shop.findUnique({
          where: { id: shopId },
          select: { isDevelopmentStore: true, subscription: true },
        });
        return {
          ...(shop?.subscription ?? {
            id: "default-free",
            shopId,
            planTier: "FREE" as PlanTier,
            status: "ACTIVE",
            createdAt: new Date(0),
            updatedAt: new Date(0),
          }),
          isDevelopmentStore: shop?.isDevelopmentStore === true,
        };
      },
      setPlan: async (planTier: PlanTier) =>
        db.subscription.upsert({
          where: { shopId },
          create: { shopId, planTier, status: "ACTIVE" },
          update: { planTier, status: "ACTIVE" },
        }),
    },
    customCss: {
      get: async () => {
        const shop = await db.shop.findUnique({
          where: { id: shopId },
          select: { ...shopPlanFields, customCss: true },
        });
        const planTier = shop?.subscription?.planTier ?? "FREE";
        const savedCss = shop?.customCss ?? "";
        const enabled = canUseCustomCss(shop);
        return {
          planTier,
          enabled,
          savedCss,
          effectiveCss: enabled ? savedCss : "",
        };
      },
      save: async (css: string) => {
        return db.$transaction(async (tx) => {
          const shop = await tx.shop.findUnique({
            where: { id: shopId },
            select: shopPlanFields,
          });
          if (!canUseCustomCss(shop)) {
            return { ok: false as const, reason: "PRO_REQUIRED" as const };
          }
          await tx.shop.update({
            where: { id: shopId },
            data: { customCss: css || null },
          });
          return { ok: true as const };
        });
      },
    },
    members: {
      list: () =>
        db.shopMember.findMany({
          where: { shopId },
          orderBy: { shopifyUserId: "asc" },
        }),
      find: async (shopifyUserId: string) =>
        db.shopMember.findUnique({
          where: memberKey(shopifyUserId),
        }),
      save: async (shopifyUserId: string, role: Role) => {
        const key = memberKey(shopifyUserId);
        return db.shopMember.upsert({
          where: key,
          create: { ...key.shopId_shopifyUserId, role },
          update: { role },
        });
      },
      remove: async (shopifyUserId: string) => {
        const { count } = await db.shopMember.deleteMany({
          where: memberKey(shopifyUserId).shopId_shopifyUserId,
        });
        return count > 0;
      },
    },
    cartTemplates: {
      list: () =>
        db.cartTemplate.findMany({
          where: { shopId },
          orderBy: { updatedAt: "desc" },
          include: {
            widgets: { orderBy: { position: "asc" } },
            discountSyncs: true,
          },
        }),
      listActive: () =>
        db.cartTemplate.findMany({
          where: { shopId, status: "ACTIVE" },
          orderBy: { updatedAt: "desc" },
          include: {
            widgets: { orderBy: { position: "asc" } },
            discountSyncs: true,
          },
        }),
      find: (id: string) => {
        requireId(id, "A cart template ID");
        return db.cartTemplate.findFirst({
          where: { id, shopId },
          include: {
            widgets: { orderBy: { position: "asc" } },
            discountSyncs: true,
          },
        });
      },
      create: async (data: {
        name: string;
        cartMode: CartMode;
        status?: CartStatus;
        isDefault?: boolean;
      }) => {
        return db.$transaction(async (tx) => {
          const makeActive = data.status === "ACTIVE" || Boolean(data.isDefault);
          if (makeActive) {
            await tx.cartTemplate.updateMany({
              where: { shopId },
              data: { isDefault: false, status: "DRAFT" },
            });
          }
          const created = await tx.cartTemplate.create({
            data: {
              shopId,
              name: data.name,
              cartMode: data.cartMode,
              status: makeActive ? "ACTIVE" : (data.status ?? "DRAFT"),
              isDefault: makeActive,
              designJson: DEFAULT_CART_DESIGN as unknown as Prisma.InputJsonValue,
            },
          });

          for (let i = 0; i < STARTER_WIDGET_STACK.length; i += 1) {
            const wt = STARTER_WIDGET_STACK[i];
            await tx.cartWidget.create({
              data: {
                shopId,
                templateId: created.id,
                widgetType: wt,
                title: CART_WIDGET_META[wt].label,
                enabled: STARTER_DEFAULT_ENABLED.has(wt),
                position: i,
                configJson: defaultWidgetConfig(
                  wt,
                ) as unknown as Prisma.InputJsonValue,
              },
            });
          }

          return created;
        });
      },
      update: async (
        id: string,
        data: {
          name?: string;
          cartMode?: CartMode;
          status?: CartStatus;
          isDefault?: boolean;
          designJson?: Record<string, unknown>;
          lastSyncedAt?: Date | null;
        },
      ) => {
        requireId(id, "A cart template ID");
        return db.$transaction(async (tx) => {
          const existing = await tx.cartTemplate.findFirst({
            where: { id, shopId },
            select: { id: true, cartMode: true },
          });
          if (!existing) return null;

          const makeActive = data.status === "ACTIVE" || Boolean(data.isDefault);
          if (makeActive) {
            await tx.cartTemplate.updateMany({
              where: { shopId, NOT: { id: existing.id } },
              data: { isDefault: false, status: "DRAFT" },
            });
          }

          const nextData = {
            ...data,
            ...(makeActive
              ? { status: "ACTIVE" as CartStatus, isDefault: data.isDefault ?? true }
              : data.status === "DRAFT"
                ? { isDefault: false }
                : {}),
          };

          return tx.cartTemplate.update({
            where: { id: existing.id },
            data: nextData as Prisma.CartTemplateUpdateInput,
          });
        });
      },
      saveEditor: async (
        id: string,
        expectedUpdatedAt: Date,
        template: { name?: string; status?: CartStatus; designJson?: Record<string, unknown>; customCss?: string | null },
        widgets: Array<{ id?: string; widgetType: CartWidgetType; title: string; enabled: boolean; configJson: Record<string, unknown> }>,
      ) => db.$transaction(async (tx) => {
        if (template.customCss !== undefined) {
          const shop = await tx.shop.findUnique({ where: { id: shopId }, select: shopPlanFields });
          if (!canUseCustomCss(shop)) {
            return { ok: false as const, error: "Custom CSS requires the Pro plan." };
          }
        }
        const { count } = await tx.cartTemplate.updateMany({
          where: { id, shopId, updatedAt: expectedUpdatedAt },
          data: {
            ...template,
            designJson: template.designJson as Prisma.InputJsonValue | undefined,
            isDefault: template.status === undefined ? undefined : template.status === "ACTIVE",
            cartMode: template.status === "ACTIVE" ? "SLIDE_DRAWER" : undefined,
            updatedAt: new Date(Math.max(Date.now(), expectedUpdatedAt.getTime() + 1)),
          },
        });
        if (!count) return { ok: false as const, error: "This cart changed while you were editing. Save again to retry." };

        if (template.status === "ACTIVE") {
          await tx.cartTemplate.updateMany({
            where: { shopId, id: { not: id } },
            data: { isDefault: false, status: "DRAFT" },
          });
        }

        const positions = await tx.cartWidget.aggregate({
          where: { shopId, templateId: id },
          _max: { position: true },
        });
        let nextPosition = (positions._max.position ?? -1) + 1;
        for (const { id: widgetId, widgetType, ...widget } of widgets) {
          const data = { ...widget, configJson: widget.configJson as Prisma.InputJsonValue };
          if (widgetId) {
            await tx.cartWidget.update({ where: { id: widgetId, shopId, templateId: id }, data });
          } else {
            await tx.cartWidget.create({
              data: { ...data, shopId, templateId: id, widgetType, position: nextPosition++ },
            });
          }
        }
        return { ok: true as const };
      }),
      saveCustomCss: async (id: string, css: string | null) => {
        requireId(id, "A cart template ID");
        return db.$transaction(async (tx) => {
          const shop = await tx.shop.findUnique({
            where: { id: shopId },
            select: shopPlanFields,
          });
          if (!canUseCustomCss(shop)) {
            return { ok: false as const, reason: "PRO_REQUIRED" as const };
          }
          const existing = await tx.cartTemplate.findFirst({
            where: { id, shopId },
            select: { id: true },
          });
          if (!existing) {
            return { ok: false as const, reason: "NOT_FOUND" as const };
          }
          await tx.cartTemplate.update({
            where: { id: existing.id },
            data: { customCss: css || null },
          });
          return { ok: true as const };
        });
      },
      duplicate: async (id: string) => {
        requireId(id, "A cart template ID");
        return db.$transaction(async (tx) => {
          const source = await tx.cartTemplate.findFirst({
            where: { id, shopId },
            include: { widgets: { orderBy: { position: "asc" } } },
          });
          if (!source) return null;

          const copy = await tx.cartTemplate.create({
            data: {
              shopId,
              name: `${source.name} (Copy)`,
              cartMode: source.cartMode,
              status: "DRAFT",
              isDefault: false,
              designJson: source.designJson as Prisma.InputJsonValue,
              customCss: source.customCss,
            },
          });

          for (const w of source.widgets) {
            await tx.cartWidget.create({
              data: {
                shopId,
                templateId: copy.id,
                widgetType: w.widgetType,
                title: w.title,
                enabled: w.enabled,
                position: w.position,
                configJson: w.configJson as Prisma.InputJsonValue,
              },
            });
          }
          return copy;
        });
      },
      remove: async (id: string) => {
        requireId(id, "A cart template ID");
        const { count } = await db.cartTemplate.deleteMany({
          where: { id, shopId },
        });
        return count > 0;
      },
    },
    cartWidgets: {
      add: async (
        templateId: string,
        widgetType: CartWidgetType,
        title?: string,
      ) => {
        requireId(templateId, "A cart template ID");
        return db.$transaction(async (tx) => {
          const parent = await tx.cartTemplate.findFirst({
            where: { id: templateId, shopId },
            select: { id: true },
          });
          if (!parent) return null;

          const agg = await tx.cartWidget.aggregate({
            where: { shopId, templateId },
            _max: { position: true },
          });
          const wt = widgetType as CartWidgetTypeValue;
          return tx.cartWidget.create({
            data: {
              shopId,
              templateId,
              widgetType,
              title: title?.trim() || CART_WIDGET_META[wt].label,
              enabled: true,
              position: (agg._max.position ?? -1) + 1,
              configJson: defaultWidgetConfig(
                wt,
              ) as unknown as Prisma.InputJsonValue,
            },
          });
        });
      },
      update: async (
        widgetId: string,
        data: {
          title?: string;
          enabled?: boolean;
          configJson?: Record<string, unknown>;
        },
      ) => {
        requireId(widgetId, "A widget ID");
        return db.$transaction(async (tx) => {
          const existing = await tx.cartWidget.findFirst({
            where: { id: widgetId, shopId },
            select: { id: true },
          });
          if (!existing) return false;
          await tx.cartWidget.update({
            where: { id: existing.id },
            data: data as Prisma.CartWidgetUpdateInput,
          });
          return true;
        });
      },
      move: async (widgetId: string, direction: "UP" | "DOWN") => {
        requireId(widgetId, "A widget ID");
        return db.$transaction(async (tx) => {
          const current = await tx.cartWidget.findFirst({
            where: { id: widgetId, shopId },
            select: { id: true, templateId: true },
          });
          if (!current) return false;

          const siblings = await tx.cartWidget.findMany({
            where: { shopId, templateId: current.templateId },
            orderBy: { position: "asc" },
          });
          const idx = siblings.findIndex((s) => s.id === widgetId);
          const swapIdx = direction === "UP" ? idx - 1 : idx + 1;
          if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) {
            return false;
          }

          const a = siblings[idx];
          const b = siblings[swapIdx];
          await Promise.all([
            tx.cartWidget.update({
              where: { id: a.id },
              data: { position: swapIdx },
            }),
            tx.cartWidget.update({
              where: { id: b.id },
              data: { position: idx },
            }),
          ]);
          return true;
        });
      },
      remove: async (widgetId: string) => {
        requireId(widgetId, "A widget ID");
        const { count } = await db.cartWidget.deleteMany({
          where: { id: widgetId, shopId },
        });
        return count > 0;
      },
    },
    cartDiscounts: {
      listForTemplate: (templateId: string) =>
        db.cartDiscountSync.findMany({
          where: { shopId, templateId },
        }),
      upsert: (data: {
        templateId: string;
        widgetId: string;
        tierId: string;
        title: string;
        rewardType: string;
        thresholdCents: number;
        giftProductId?: string | null;
        giftVariantId?: string | null;
        shopifyDiscountId: string | null;
      }) =>
        db.cartDiscountSync.upsert({
          where: {
            shopId_widgetId_tierId: {
              shopId,
              widgetId: data.widgetId,
              tierId: data.tierId,
            },
          },
          create: {
            shopId,
            ...data,
          },
          update: {
            title: data.title,
            rewardType: data.rewardType,
            thresholdCents: data.thresholdCents,
            giftProductId: data.giftProductId ?? null,
            giftVariantId: data.giftVariantId ?? null,
            shopifyDiscountId: data.shopifyDiscountId,
          },
        }),
      removeById: async (id: string) => {
        const { count } = await db.cartDiscountSync.deleteMany({
          where: { id, shopId },
        });
        return count > 0;
      },
    },
    cartAnalytics: {
      summary: async (options?: { days?: number; templateId?: string | null }) => {
        const days = parseCartReportingDays(options?.days);
        const since = new Date();
        since.setUTCHours(0, 0, 0, 0);
        since.setUTCDate(since.getUTCDate() - (days - 1));

        const templateId =
          options?.templateId && options.templateId !== "all"
            ? options.templateId
            : null;

        const baseWhere = {
          shopId,
          createdAt: { gte: since },
          ...(templateId ? { templateId } : {}),
        };

        const [
          cartOpens,
          upsellClicks,
          upsellAdds,
          rewardUnlocks,
          checkoutClicks,
          totalTemplates,
          activeTemplates,
          recentEvents,
          upsellRevenueAgg,
          addonsRevenueAgg,
          periodEvents,
        ] = await Promise.all([
          db.cartAnalyticsEvent.count({
            where: { ...baseWhere, eventType: "CART_OPEN" },
          }),
          db.cartAnalyticsEvent.count({
            where: { ...baseWhere, eventType: "UPSELL_CLICK" },
          }),
          db.cartAnalyticsEvent.count({
            where: { ...baseWhere, eventType: "UPSELL_ADD" },
          }),
          db.cartAnalyticsEvent.count({
            where: { ...baseWhere, eventType: "REWARD_UNLOCK" },
          }),
          db.cartAnalyticsEvent.count({
            where: { ...baseWhere, eventType: "CHECKOUT_CLICK" },
          }),
          db.cartTemplate.count({ where: { shopId } }),
          db.cartTemplate.count({ where: { shopId, status: "ACTIVE" } }),
          db.cartAnalyticsEvent.findMany({
            where: baseWhere,
            orderBy: { createdAt: "desc" },
            take: 25,
            include: { template: { select: { id: true, name: true } } },
          }),
          db.cartAnalyticsEvent.aggregate({
            where: {
              ...baseWhere,
              eventType: "UPSELL_ADD",
              OR: [
                { upsellProductId: null },
                { NOT: { upsellProductId: { startsWith: "addon:" } } },
              ],
            },
            _sum: { revenueCents: true },
          }),
          db.cartAnalyticsEvent.aggregate({
            where: {
              ...baseWhere,
              eventType: "UPSELL_ADD",
              upsellProductId: { startsWith: "addon:" },
            },
            _sum: { revenueCents: true },
          }),
          db.cartAnalyticsEvent.findMany({
            where: baseWhere,
            orderBy: { createdAt: "asc" },
            select: {
              createdAt: true,
              eventType: true,
              revenueCents: true,
              upsellProductId: true,
            },
          }),
        ]);

        const dayMap = new Map<
          string,
          {
            date: string;
            cartOpens: number;
            checkoutClicks: number;
            revenueCents: number;
            upsellRevenueCents: number;
            addonsRevenueCents: number;
          }
        >();
        for (let i = 0; i < days; i += 1) {
          const d = new Date(since);
          d.setUTCDate(since.getUTCDate() + i);
          const key = d.toISOString().slice(0, 10);
          dayMap.set(key, {
            date: key,
            cartOpens: 0,
            checkoutClicks: 0,
            revenueCents: 0,
            upsellRevenueCents: 0,
            addonsRevenueCents: 0,
          });
        }
        for (const ev of periodEvents) {
          const key = ev.createdAt.toISOString().slice(0, 10);
          const bucket = dayMap.get(key);
          if (!bucket) continue;
          if (ev.eventType === "CART_OPEN") bucket.cartOpens += 1;
          if (ev.eventType === "CHECKOUT_CLICK") bucket.checkoutClicks += 1;
          if (ev.eventType === "UPSELL_ADD") {
            const rev = ev.revenueCents ?? 0;
            bucket.revenueCents += rev;
            if (ev.upsellProductId?.startsWith("addon:")) {
              bucket.addonsRevenueCents += rev;
            } else {
              bucket.upsellRevenueCents += rev;
            }
          }
        }

        const upsellRevenueCents = upsellRevenueAgg._sum.revenueCents ?? 0;
        const addonsRevenueCents = addonsRevenueAgg._sum.revenueCents ?? 0;

        return {
          days,
          templateId: templateId ?? "all",
          cartOpens,
          upsellClicks,
          upsellAdds,
          rewardUnlocks,
          checkoutClicks,
          totalTemplates,
          activeTemplates,
          upsellRevenueCents,
          addonsRevenueCents,
          totalRevenueCents: upsellRevenueCents + addonsRevenueCents,
          dailySeries: Array.from(dayMap.values()),
          recentEvents,
        };
      },
      monthlyEventCount: async () => {
        const monthStart = new Date();
        monthStart.setUTCDate(1);
        monthStart.setUTCHours(0, 0, 0, 0);
        return db.cartAnalyticsEvent.count({
          where: { shopId, createdAt: { gte: monthStart } },
        });
      },
      recordEvent: (data: {
        templateId?: string | null;
        widgetId?: string | null;
        eventType: CartAnalyticsEventType;
        upsellProductId?: string | null;
        revenueCents?: number;
      }) =>
        db.cartAnalyticsEvent.create({
          data: {
            shopId,
            templateId: data.templateId ?? null,
            widgetId: data.widgetId ?? null,
            eventType: data.eventType,
            upsellProductId: data.upsellProductId ?? null,
            revenueCents: data.revenueCents ?? 0,
          },
        }),
    },

    supportTickets: {
      list: (limit = 20) =>
        db.supportTicket.findMany({
          where: { shopId },
          orderBy: { createdAt: "desc" },
          take: Math.max(1, Math.min(50, limit)),
        }),
      create: (data: {
        ticketNumber: string;
        category: string;
        priority: string;
        subject: string;
        message: string;
        replyToEmail: string;
        pageUrl?: string | null;
        status: string;
        deliveryMethod: string;
        deliveryError?: string | null;
        diagnosticsJson?: unknown;
      }) =>
        db.supportTicket.create({
          data: {
            shopId,
            ticketNumber: data.ticketNumber,
            category: data.category,
            priority: data.priority,
            subject: data.subject,
            message: data.message,
            replyToEmail: data.replyToEmail,
            pageUrl: data.pageUrl ?? null,
            status: data.status,
            deliveryMethod: data.deliveryMethod,
            deliveryError: data.deliveryError ?? null,
            diagnosticsJson: (data.diagnosticsJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          },
        }),
    },
  };
}

export type ShopScope = ReturnType<typeof shopScope>;
