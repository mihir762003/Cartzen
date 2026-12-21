import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  Form,
  Link,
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
  formatMoneyCents,
  parseCartDesign,
} from "../modules/icart/shared";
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
  const range = days === 7 ? "Last 7 days" : "Last 30 days";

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

  const renderStatusPill = (isLive: boolean) => (
    <span className={`upcart-carts-pill ${isLive ? "upcart-carts-pill--active" : "upcart-carts-pill--draft"}`}>
      <span className="upcart-carts-pill-dot" aria-hidden="true" />
      {isLive ? "Active" : "Draft"}
    </span>
  );

  const renderIconActions = (t: (typeof templates)[number]) => (
    <div className="upcart-carts-action-icons">
      <Link
        to={`/app/carts/${t.id}`}
        className="upcart-carts-icon-btn"
        title="Edit cart"
        aria-label={`Edit ${t.name}`}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </Link>
      <Form method="post">
        <input type="hidden" name="intent" value="duplicate" />
        <input type="hidden" name="id" value={t.id} />
        <button
          type="submit"
          className="upcart-carts-icon-btn"
          disabled={isBusy}
          title="Duplicate cart"
          aria-label={`Duplicate ${t.name}`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </svg>
        </button>
      </Form>
    </div>
  );

  const renderPrimaryActions = (t: (typeof templates)[number], isLive: boolean) => (
    <div className="upcart-carts-action-buttons">
      {!isLive ? (
        <Form method="post">
          <input type="hidden" name="intent" value="delete" />
          <input type="hidden" name="id" value={t.id} />
          <button
            type="submit"
            className="upcart-carts-btn-outline upcart-carts-btn-danger"
            disabled={isBusy}
          >
            Delete
          </button>
        </Form>
      ) : null}
      <Form method="post">
        <input type="hidden" name="intent" value="toggle-status" />
        <input type="hidden" name="id" value={t.id} />
        <button
          type="submit"
          className={isLive ? "upcart-carts-btn-outline" : "upcart-carts-btn-primary upcart-carts-btn-compact"}
          disabled={isBusy}
        >
          {isLive ? "Deactivate" : "Activate"}
        </button>
      </Form>
    </div>
  );

  const renderCartsSection = (list: typeof templates, isLive: boolean) => {
    if (list.length === 0) {
      return (
        <div className="upcart-carts-empty-card">
          <span className="upcart-carts-empty-text">
            {isLive
              ? "No live carts yet. Activate a draft configuration below or create a new cart to go live."
              : "No draft carts yet."}
          </span>
          <button
            type="button"
            className="upcart-carts-btn-subtle"
            onClick={() => openCreateForm(isLive ? "ACTIVE" : "DRAFT")}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            {isLive ? "New cart" : "New draft"}
          </button>
        </div>
      );
    }

    return (
      <>
        <div className="upcart-carts-table-card">
          <table className="upcart-carts-table">
            <thead>
              <tr>
                <th>Cart name</th>
                <th>Status</th>
                <th className="upcart-carts-th-right">Impressions</th>
                <th className="upcart-carts-th-right">Cart conversion rate (%)</th>
                <th className="upcart-carts-th-right">Added revenue ({currencyCode})</th>
                <th className="upcart-carts-th-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => {
                const d = parseCartDesign(t.designJson);
                return (
                  <tr key={t.id}>
                    <td>
                      <Link to={`/app/carts/${t.id}`} className="upcart-carts-row-title">
                        {t.name}
                      </Link>
                      <div className="upcart-carts-row-sub">
                        {CART_MODE_LABELS.SLIDE_DRAWER} ·{" "}
                        {d.stickyCartEnabled ? "Floating Icon: On" : "Floating Icon: Off"}
                      </div>
                    </td>
                    <td>{renderStatusPill(isLive)}</td>
                    <td className="upcart-carts-td-num">{isLive ? summary.cartOpens : "—"}</td>
                    <td className="upcart-carts-td-num">{isLive ? cvr : "—"}</td>
                    <td className="upcart-carts-td-num">{isLive ? formattedRevenue : "—"}</td>
                    <td>
                      <div className="upcart-carts-row-actions">
                        {renderIconActions(t)}
                        {renderPrimaryActions(t, isLive)}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="upcart-carts-mobile-list">
          {list.map((t) => {
            const d = parseCartDesign(t.designJson);
            return (
              <div key={t.id} className="upcart-carts-mobile-card">
                <div className="upcart-carts-mobile-card-head">
                  <div className="upcart-carts-mobile-card-title-wrap">
                    <Link to={`/app/carts/${t.id}`} className="upcart-carts-row-title">
                      {t.name}
                    </Link>
                    <div className="upcart-carts-row-sub">
                      {CART_MODE_LABELS.SLIDE_DRAWER} ·{" "}
                      {d.stickyCartEnabled ? "Floating Icon: On" : "Floating Icon: Off"}
                    </div>
                  </div>
                  {renderStatusPill(isLive)}
                </div>

                <div className="upcart-carts-mobile-metrics">
                  <div>
                    <div className="upcart-carts-metric-label">Impressions</div>
                    <div className="upcart-carts-metric-value">{isLive ? summary.cartOpens : "—"}</div>
                  </div>
                  <div>
                    <div className="upcart-carts-metric-label">Conv. rate</div>
                    <div className="upcart-carts-metric-value">{isLive ? cvr : "—"}</div>
                  </div>
                  <div className="upcart-carts-metric-col-right">
                    <div className="upcart-carts-metric-label">Revenue</div>
                    <div className="upcart-carts-metric-value">{isLive ? formattedRevenue : "—"}</div>
                  </div>
                </div>

                <div className="upcart-carts-mobile-card-foot">
                  {renderIconActions(t)}
                  {renderPrimaryActions(t, isLive)}
                </div>
              </div>
            );
          })}
        </div>
      </>
    );
  };

  return (
    <div className="upcart-carts-shell">
      <main className="upcart-carts-main">
        {actionData && "message" in actionData && actionData.message ? (
          <s-banner tone="success" heading={actionData.message} />
        ) : null}
        {actionData && "error" in actionData && actionData.error ? (
          <s-banner tone="critical" heading={actionData.error} />
        ) : null}
        <ThemeEmbedBanner />

        <div className="upcart-carts-page-header">
          <div className="upcart-carts-title-group">
            <h1 className="upcart-carts-h1">All Carts</h1>
          </div>

            <div className="upcart-carts-range-wrap">
              <span className="upcart-carts-range-label">Reporting window</span>
              <div className="upcart-carts-select-wrap">
                <select
                  aria-label="Reporting window"
                  className="upcart-carts-select"
                  value={range}
                  onChange={(e) => {
                    setSearchParams({ days: e.target.value === "Last 7 days" ? "7" : "30" });
                  }}
                >
                  <option value="Last 30 days">Last 30 days</option>
                  <option value="Last 7 days">Last 7 days</option>
                </select>
                <svg className="upcart-carts-select-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </div>
            </div>

            <button
              type="button"
              className="upcart-carts-btn-primary upcart-carts-header-cta"
              onClick={() => (showCreate ? setShowCreate(false) : openCreateForm("DRAFT"))}
            >
              {showCreate ? (
                "Close form"
              ) : (
                <>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  Create cart
                </>
              )}
            </button>
          </div>

          {showCreate ? (
            <section className="upcart-carts-create-card" aria-label="Create New Cart">
              <div className="upcart-carts-create-head">
                <h2 className="upcart-carts-section-title">Create New Cart</h2>
                <button
                  type="button"
                  className="upcart-carts-btn-outline"
                  onClick={() => setShowCreate(false)}
                >
                  Cancel
                </button>
              </div>
              <Form method="post" className="upcart-carts-create-form">
                <input type="hidden" name="intent" value="create" />
                <input type="hidden" name="cartMode" value="SLIDE_DRAWER" />
                <label className="upcart-carts-field">
                  <span>Cart Name</span>
                  <input
                    type="text"
                    name="name"
                    required
                    placeholder="e.g. Main Slide Drawer"
                    className="upcart-carts-input"
                  />
                </label>
                <label className="upcart-carts-field">
                  <span>Status</span>
                  <select
                    name="status"
                    value={createStatus}
                    onChange={(e) => setCreateStatus(e.target.value)}
                    className="upcart-carts-select upcart-carts-select--full"
                  >
                    {CART_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s === "ACTIVE" ? "Active (deactivates current active cart)" : "Inactive (Draft)"}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  className="upcart-carts-btn-primary upcart-carts-create-submit"
                  disabled={isBusy}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  Create Cart
                </button>
              </Form>
            </section>
          ) : null}

          <section className="upcart-carts-section">
            <div className="upcart-carts-section-head">
              <span className="upcart-carts-dot-active" aria-hidden="true" />
              <h2 className="upcart-carts-section-title">Active configuration</h2>
              <span className="upcart-carts-section-sub">
                Only one cart configuration can be active at a time.
              </span>
            </div>
            {renderCartsSection(liveCarts, true)}
          </section>

          <section className="upcart-carts-section">
            <div className="upcart-carts-section-head">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#525252" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                <path d="M9 12h6" />
                <path d="M9 16h4" />
                <rect x="8" y="2" width="8" height="4" rx="1" />
              </svg>
              <h2 className="upcart-carts-section-title">Inactive configurations</h2>
            </div>
            {renderCartsSection(draftCarts, false)}
          </section>
      </main>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
