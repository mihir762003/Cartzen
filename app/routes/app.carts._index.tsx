import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  useSearchParams,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { checkTotalCartLimit } from "../modules/billing/billing.server";
import { ThemeEmbedBanner } from "../components/icart/ThemeEmbedStatus";
import {
  CART_MODE_LABELS,
  CART_STATUSES,
  parseCartDesign,
} from "../modules/icart/shared";
import { formatMoneyCents } from "../components/shared/money";
import {
  deleteICartAutomaticDiscounts,
  setTemplatesStickyEnabled,
  syncICartToStorefront,
} from "../modules/icart/sync-icart.server";
import { parseCartTemplateInput } from "../modules/icart/validation.server";
import { fetchShopCurrency } from "../modules/products/shopify-products.server";
import { requireShop } from "../modules/shops/require-shop.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, scope } = await requireShop(request);
  const url = new URL(request.url);
  const days = url.searchParams.get("days") === "7" ? 7 : 30;
  const [templates, summary, shopCurr] = await Promise.all([
    scope.cartTemplates.list(),
    scope.cartAnalytics.summary({ days }),
    fetchShopCurrency(admin),
  ]);
  return { templates, summary, days, currencyCode: shopCurr.currencyCode };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "create") {
    const quota = await checkTotalCartLimit(scope);
    if (!quota.allowed) return Response.json({ error: quota.reason }, { status: 403 });
    const parsed = parseCartTemplateInput(formData);
    if (!parsed.ok) return { error: Object.values(parsed.errors)[0] ?? "Invalid cart input." };
    const created = await scope.cartTemplates.create({
      name: parsed.data.name,
      cartMode: "SLIDE_DRAWER",
      status: parsed.data.status,
      isDefault: parsed.data.status === "ACTIVE",
    });
    if (parsed.data.status === "ACTIVE") await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return redirect(`/app/carts/${created.id}`);
  }

  if (intent === "toggle-status") {
    const id = String(formData.get("id") ?? "");
    const existing = await scope.cartTemplates.find(id);
    if (!existing) return { error: "Cart template not found." };
    const nextStatus = existing.status === "ACTIVE" ? "DRAFT" : "ACTIVE";
    await scope.cartTemplates.update(id, { status: nextStatus, isDefault: nextStatus === "ACTIVE" });
    const sync = await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return {
      ok: true,
      message: `${existing.name} is now ${nextStatus === "ACTIVE" ? "Active (other configurations set to Inactive)" : "Inactive"}.${sync.warning ? ` (${sync.warning})` : ""}`,
    };
  }

  if (intent === "toggle-sticky") {
    const id = String(formData.get("id") ?? "");
    const nextSticky = String(formData.get("nextSticky") ?? "") === "true";
    const sync = await setTemplatesStickyEnabled(admin, scope, shop.shopifyGid ?? null, [id], nextSticky);
    return {
      ok: sync.ok,
      message: nextSticky
        ? "Floating sticky cart icon enabled."
        : "Floating sticky cart icon hidden. Theme header cart icon opens Cartzen drawer.",
    };
  }

  if (intent === "duplicate") {
    const quota = await checkTotalCartLimit(scope);
    if (!quota.allowed) return Response.json({ error: quota.reason }, { status: 403 });
    const id = String(formData.get("id") ?? "");
    const copy = await scope.cartTemplates.duplicate(id);
    if (!copy) return { error: "Cart template not found." };
    return { ok: true, message: `Duplicated as "${copy.name}".` };
  }

  if (intent === "delete") {
    const id = String(formData.get("id") ?? "");
    const syncs = await scope.cartDiscounts.listForTemplate(id);
    const idsToDelete = syncs.map((s) => s.shopifyDiscountId).filter((d): d is string => Boolean(d));
    if (idsToDelete.length > 0) await deleteICartAutomaticDiscounts(admin, idsToDelete);
    await scope.cartTemplates.remove(id);
    await syncICartToStorefront(admin, scope, shop.shopifyGid ?? null);
    return { ok: true, message: "Cart template deleted." };
  }

  return { error: "Unsupported cart template action." };
};

export default function CartTemplatesListPage() {
  const { templates, summary, days, currencyCode } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const [, setSearchParams] = useSearchParams();
  const isBusy = navigation.state === "submitting";
  const [showCreate, setShowCreate] = useState(templates.length === 0);
  const [createStatus, setCreateStatus] = useState<string>("DRAFT");

  const liveCarts = templates.filter((t) => t.status === "ACTIVE");
  const draftCarts = templates.filter((t) => t.status !== "ACTIVE");
  const cvr =
    summary.cartOpens > 0
      ? `${((summary.checkoutClicks / summary.cartOpens) * 100).toFixed(2)}%`
      : "0.00%";
  const formattedRevenue = formatMoneyCents(
    summary.totalRevenueCents ?? summary.upsellRevenueCents,
    currencyCode,
  );

  const openCreateForm = (defaultStatus: string) => {
    setCreateStatus(defaultStatus);
    setShowCreate(true);
  };

  const renderCartRowActions = (t: (typeof templates)[number], isLive: boolean) => (
    <s-stack direction="inline" gap="small-200" alignItems="center">
      <s-button href={`/app/carts/${t.id}`} variant="secondary">
        Edit
      </s-button>
      <Form method="post">
        <input type="hidden" name="intent" value="duplicate" />
        <input type="hidden" name="id" value={t.id} />
        <s-button type="submit" variant="tertiary" disabled={isBusy || undefined}>
          Duplicate
        </s-button>
      </Form>
      {!isLive ? (
        <Form method="post">
          <input type="hidden" name="intent" value="delete" />
          <input type="hidden" name="id" value={t.id} />
          <s-button type="submit" tone="critical" variant="tertiary" disabled={isBusy || undefined}>
            Delete
          </s-button>
        </Form>
      ) : null}
      <Form method="post">
        <input type="hidden" name="intent" value="toggle-status" />
        <input type="hidden" name="id" value={t.id} />
        <s-button
          type="submit"
          variant={isLive ? "secondary" : "primary"}
          disabled={isBusy || undefined}
        >
          {isLive ? "Deactivate" : "Activate"}
        </s-button>
      </Form>
    </s-stack>
  );

  const renderCartsSection = (list: typeof templates, isLive: boolean) => {
    if (list.length === 0) {
      return (
        <s-box background="subdued" borderRadius="base" padding="large">
          <s-stack gap="small" alignItems="center">
            <s-text color="subdued">
              {isLive
                ? "No live carts yet. Activate a draft configuration below or create a new cart to go live."
                : "No draft carts yet."}
            </s-text>
            <s-button
              variant="secondary"
              icon="plus"
              onClick={() => openCreateForm(isLive ? "ACTIVE" : "DRAFT")}
            >
              {isLive ? "New live cart" : "New draft"}
            </s-button>
          </s-stack>
        </s-box>
      );
    }

    return (
      <>
        <div className="cartzen-polaris-table-wrap cartzen-polaris-desktop-only">
          <table className="cartzen-polaris-table">
            <thead>
              <tr>
                <th>Cart name</th>
                <th>Status</th>
                <th className="is-num">Impressions</th>
                <th className="is-num">Conversion rate</th>
                <th className="is-num">Revenue ({currencyCode})</th>
                <th className="is-num">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => {
                const d = parseCartDesign(t.designJson);
                return (
                  <tr key={t.id}>
                    <td>
                      <s-stack gap="small-100">
                        <s-link href={`/app/carts/${t.id}`}>{t.name}</s-link>
                        <s-text color="subdued">
                          {CART_MODE_LABELS.SLIDE_DRAWER} ·{" "}
                          {d.stickyCartEnabled ? "Floating Icon: On" : "Floating Icon: Off"}
                        </s-text>
                      </s-stack>
                    </td>
                    <td>
                      <s-badge tone={isLive ? "success" : "neutral"}>
                        {isLive ? "Published" : "Draft"}
                      </s-badge>
                    </td>
                    <td className="is-num">{isLive ? summary.cartOpens.toLocaleString("en-US") : "—"}</td>
                    <td className="is-num">{isLive ? cvr : "—"}</td>
                    <td className="is-num">{isLive ? formattedRevenue : "—"}</td>
                    <td className="is-num">
                      <div style={{ display: "inline-flex", justifyContent: "flex-end" }}>
                        {renderCartRowActions(t, isLive)}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="cartzen-polaris-mobile-only">
          {list.map((t) => {
            const d = parseCartDesign(t.designJson);
            return (
              <s-box key={t.id} background="subdued" borderRadius="base" padding="base">
                <s-stack gap="small">
                  <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                    <s-link href={`/app/carts/${t.id}`}>{t.name}</s-link>
                    <s-badge tone={isLive ? "success" : "neutral"}>
                      {isLive ? "Published" : "Draft"}
                    </s-badge>
                  </s-stack>
                  <s-text color="subdued">
                    {CART_MODE_LABELS.SLIDE_DRAWER} ·{" "}
                    {d.stickyCartEnabled ? "Floating Icon: On" : "Floating Icon: Off"}
                  </s-text>
                  <s-stack direction="inline" gap="base">
                    <s-text color="subdued">Impressions: {isLive ? summary.cartOpens.toLocaleString("en-US") : "—"}</s-text>
                    <s-text color="subdued">CVR: {isLive ? cvr : "—"}</s-text>
                    <s-text color="subdued">Revenue: {isLive ? formattedRevenue : "—"}</s-text>
                  </s-stack>
                  {renderCartRowActions(t, isLive)}
                </s-stack>
              </s-box>
            );
          })}
        </div>
      </>
    );
  };

  return (
    <s-page heading="Carts" inlineSize="large">
      {actionData && "message" in actionData && actionData.message ? (
        <s-banner tone="success" heading={actionData.message} />
      ) : null}
      {actionData && "error" in actionData && actionData.error ? (
        <s-banner tone="critical" heading={actionData.error} />
      ) : null}
      <ThemeEmbedBanner />

      <s-section accessibilityLabel="Cart overview">
        <s-stack gap="base">
          <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
            <s-stack gap="small-100">
              <s-heading>All cart configurations</s-heading>
              <s-text color="subdued">
                Create, duplicate, and publish Slide Cart Drawers. Only one configuration is live at a time.
              </s-text>
            </s-stack>
            <s-stack direction="inline" gap="small" alignItems="center">
              <div role="group" aria-label="Reporting window">
                <s-stack direction="inline" gap="small-200">
                  {([7, 30] as const).map((windowDays) => (
                    <s-button
                      key={windowDays}
                      variant={days === windowDays ? "secondary" : "tertiary"}
                      onClick={() => setSearchParams({ days: String(windowDays) })}
                    >
                      {windowDays} days
                    </s-button>
                  ))}
                </s-stack>
              </div>
              <s-button
                variant="primary"
                icon={showCreate ? undefined : "plus"}
                onClick={() => (showCreate ? setShowCreate(false) : openCreateForm("DRAFT"))}
              >
                {showCreate ? "Close form" : "Create cart"}
              </s-button>
            </s-stack>
          </s-stack>

          <div className="cartzen-dashboard-metrics">
            <s-box padding="base" background="subdued" borderRadius="base">
              <dl>
                <dt><s-text color="subdued">Live / Total carts</s-text></dt>
                <dd className="cartzen-dashboard-metric-value">
                  {liveCarts.length} / {templates.length}
                </dd>
              </dl>
            </s-box>
            <s-box padding="base" background="subdued" borderRadius="base">
              <dl>
                <dt><s-text color="subdued">Impressions ({days}d)</s-text></dt>
                <dd className="cartzen-dashboard-metric-value">
                  {summary.cartOpens.toLocaleString("en-US")}
                </dd>
              </dl>
            </s-box>
            <s-box padding="base" background="subdued" borderRadius="base">
              <dl>
                <dt><s-text color="subdued">Cart conversion rate</s-text></dt>
                <dd className="cartzen-dashboard-metric-value">{cvr}</dd>
              </dl>
            </s-box>
            <s-box padding="base" background="subdued" borderRadius="base">
              <dl>
                <dt><s-text color="subdued">Added revenue ({currencyCode})</s-text></dt>
                <dd className="cartzen-dashboard-metric-value">{formattedRevenue}</dd>
              </dl>
            </s-box>
          </div>
        </s-stack>
      </s-section>

      {showCreate ? (
        <s-section accessibilityLabel="Create New Cart">
          <s-stack gap="base">
            <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
              <s-heading>Create new cart</s-heading>
              <s-button variant="tertiary" onClick={() => setShowCreate(false)}>
                Cancel
              </s-button>
            </s-stack>
            <Form method="post">
              <input type="hidden" name="intent" value="create" />
              <input type="hidden" name="cartMode" value="SLIDE_DRAWER" />
              <s-stack gap="base">
                <div className="cartzen-polaris-grid-2">
                  <label className="cartzen-polaris-field">
                    <span>Cart name</span>
                    <input
                      type="text"
                      name="name"
                      required
                      placeholder="e.g. Main Slide Drawer"
                      className="cartzen-polaris-input"
                    />
                  </label>
                  <label className="cartzen-polaris-field">
                    <span>Status</span>
                    <select
                      name="status"
                      value={createStatus}
                      onChange={(e) => setCreateStatus(e.target.value)}
                      className="cartzen-polaris-select"
                    >
                      {CART_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s === "ACTIVE" ? "Published (deactivates current active cart)" : "Draft"}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div>
                  <s-button
                    type="submit"
                    variant="primary"
                    icon="plus"
                    loading={isBusy || undefined}
                    disabled={isBusy || undefined}
                  >
                    Create cart
                  </s-button>
                </div>
              </s-stack>
            </Form>
          </s-stack>
        </s-section>
      ) : null}

      <s-section accessibilityLabel="Active configuration">
        <s-stack gap="base">
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-heading>Active configuration</s-heading>
            <s-badge tone="success">{liveCarts.length} live</s-badge>
          </s-stack>
          {renderCartsSection(liveCarts, true)}
        </s-stack>
      </s-section>

      <s-section accessibilityLabel="Inactive configurations">
        <s-stack gap="base">
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-heading>Draft configurations</s-heading>
            <s-badge tone="neutral">{draftCarts.length} drafts</s-badge>
          </s-stack>
          {renderCartsSection(draftCarts, false)}
        </s-stack>
      </s-section>

      <div className="cartzen-polaris-spacer" aria-hidden="true" />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
