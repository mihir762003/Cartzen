import type { CartAnalyticsEventType, PrismaClient } from "@prisma/client";

import db from "../../db.server";
import { authenticate } from "../../shopify.server";
import { getShopEntitlements } from "../entitlements/entitlements.server";
import { shopScope } from "../tenancy/shop-scope.server";

const ALLOWED_EVENTS: readonly CartAnalyticsEventType[] = [
  "CART_OPEN",
  "UPSELL_CLICK",
  "UPSELL_ADD",
  "REWARD_UNLOCK",
  "CHECKOUT_CLICK",
];

export interface TrackEventDeps {
  db: PrismaClient;
  authenticateAppProxy: (
    request: Request,
  ) => Promise<{ session?: { shop?: string | null } | null }>;
}

export async function handleTrackEventRequest(
  request: Request,
  deps: TrackEventDeps = {
    db,
    authenticateAppProxy: (req) => authenticate.public.appProxy(req),
  },
) {
  if (request.method.toUpperCase() !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  let shopDomain: string | null = null;
  try {
    const auth = await deps.authenticateAppProxy(request);
    shopDomain = auth.session?.shop ?? null;
  } catch {
    return Response.json({ error: "Invalid App Proxy signature" }, { status: 401 });
  }

  if (!shopDomain) {
    return Response.json({ error: "Shop session unavailable" }, { status: 401 });
  }

  const rawBody = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!rawBody || typeof rawBody !== "object") {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const eventType = String(rawBody.eventType ?? "").trim() as CartAnalyticsEventType;
  if (!ALLOWED_EVENTS.includes(eventType)) {
    return Response.json({ error: "Unsupported analytics event type" }, { status: 400 });
  }

  const shop = await deps.db.shop.findUnique({
    where: { domain: shopDomain },
    select: { id: true },
  });
  if (!shop) {
    return Response.json({ error: "Shop not found" }, { status: 404 });
  }

  const scope = shopScope(deps.db, shop.id);
  const requestedTemplateId =
    typeof rawBody.templateId === "string" && rawBody.templateId.trim()
      ? rawBody.templateId.trim()
      : null;

  let resolvedTemplateId: string | null = null;
  if (requestedTemplateId) {
    const found = await scope.cartTemplates.find(requestedTemplateId);
    if (found) resolvedTemplateId = found.id;
  }
  if (!resolvedTemplateId) {
    const active = await scope.cartTemplates.listActive();
    resolvedTemplateId = active[0]?.id ?? null;
  }

  const upsellProductId =
    typeof rawBody.upsellProductId === "string" && rawBody.upsellProductId.trim()
      ? rawBody.upsellProductId.trim().slice(0, 128)
      : null;
  const revenueCentsRaw = Number(rawBody.revenueCents ?? 0);
  const revenueCents = Number.isFinite(revenueCentsRaw)
    ? Math.max(0, Math.min(100_000_000, Math.round(revenueCentsRaw)))
    : 0;

  // Plan limit: past it, events are accepted but not stored.
  const limit = (await getShopEntitlements(scope)).plan.limits.monthlyTrackedEvents;
  if (limit !== null && (await scope.cartAnalytics.monthlyEventCount()) >= limit) {
    return Response.json({ ok: true, skipped: "monthly-event-limit" });
  }

  const record = await scope.cartAnalytics.recordEvent({
    templateId: resolvedTemplateId,
    eventType,
    upsellProductId,
    revenueCents: eventType === "UPSELL_ADD" ? revenueCents : 0,
  });

  return Response.json({ ok: true, id: record.id });
}
