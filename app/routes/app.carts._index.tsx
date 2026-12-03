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
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import {
  CART_MODES,
  CART_MODE_LABELS,
  CART_STATUSES,
  formatMoneyCents,
  parseCartDesign,
  type CartModeValue,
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
  const [templates, summary, shopCurr] = await Promise.all([
    scope.cartTemplates.list(),
    scope.cartAnalytics.summary(),
    fetchShopCurrency(admin),
  ]);
  return { templates, summary, currencyCode: shopCurr.currencyCode };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "create") {
    const parsed = parseCartTemplateInput(formData);
    if (!parsed.ok) return { error: Object.values(parsed.errors)[0] ?? "Invalid cart input." };
    const created = await scope.cartTemplates.create({
      name: parsed.data.name,
      cartMode: parsed.data.cartMode,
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
      message: `${existing.name} is now ${nextStatus === "ACTIVE" ? "Live" : "Draft"}.${sync.warning ? ` (${sync.warning})` : ""}`,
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
  const { templates, summary, currencyCode } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isBusy = navigation.state === "submitting";
  const [showCreate, setShowCreate] = useState(templates.length === 0);
  const [range, setRange] = useState("Last 30 days");

  const liveCarts = templates.filter((t) => t.status === "ACTIVE");
  const draftCarts = templates.filter((t) => t.status !== "ACTIVE");
  const cvr = summary.cartOpens > 0 ? `${((summary.checkoutClicks / summary.cartOpens) * 100).toFixed(2)}%` : "0.00%";

  const renderCartsTable = (list: typeof templates, isLive: boolean) => (
    <div className="cfg-card" style={{ padding: 0, overflow: "hidden" }}>
      {list.length === 0 ? (
        <div style={{ padding: "18px", fontSize: "13px", color: "#6b7280" }}>
          {isLive ? "No live carts yet. Publish a draft cart below to go live." : "No draft carts yet."}
        </div>
      ) : (
        <s-table>
          <s-table-header-row>
            <s-table-header>Cart name</s-table-header>
            {isLive ? <s-table-header>Status</s-table-header> : null}
            <s-table-header>Impressions</s-table-header>
            <s-table-header>Cart conversion rate (%)</s-table-header>
            <s-table-header>Added revenue ({currencyCode})</s-table-header>
            <s-table-header>Actions</s-table-header>
          </s-table-header-row>
          <s-table-body>
            {list.map((t) => {
              const d = parseCartDesign(t.designJson);
              return (
                <s-table-row key={t.id}>
                  <s-table-cell>
                    <strong>{t.name}</strong>
                    <div style={{ fontSize: "11px", color: "#6b7280" }}>
                      {CART_MODE_LABELS[t.cartMode as CartModeValue] ?? t.cartMode} ·{" "}
                      {t.cartMode !== "FULL_CART"
                        ? d.stickyCartEnabled
                          ? "Floating Icon: On"
                          : "Floating Icon: Off"
                        : "Section"}
                    </div>
                  </s-table-cell>
                  {isLive ? (
                    <s-table-cell><span className="cfg-pill cfg-pill-success">Live</span></s-table-cell>
                  ) : null}
                  <s-table-cell>{isLive ? summary.cartOpens : "—"}</s-table-cell>
                  <s-table-cell>{isLive ? cvr : "—"}</s-table-cell>
                  <s-table-cell>{isLive ? formatMoneyCents(summary.upsellRevenueCents, currencyCode) : "—"}</s-table-cell>
                  <s-table-cell>
                    <div className="cfg-inline-actions">
                      <Link
                        to={`/app/carts/${t.id}`}
                        className="icart-icon-btn"
                        title="Edit cart"
                        aria-label={`Edit ${t.name}`}
                        style={{
                          width: "30px",
                          height: "30px",
                          padding: 0,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          textDecoration: "none",
                        }}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12 20h9" />
                          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
                        </svg>
                      </Link>
                      <Form method="post">
                        <input type="hidden" name="intent" value="duplicate" />
                        <input type="hidden" name="id" value={t.id} />
                        <button
                          type="submit"
                          className="icart-icon-btn"
                          disabled={isBusy}
                          title="Duplicate cart"
                          aria-label={`Duplicate ${t.name}`}
                          style={{
                            width: "30px",
                            height: "30px",
                            padding: 0,
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                          </svg>
                        </button>
                      </Form>
                      <Form method="post">
                        <input type="hidden" name="intent" value="toggle-status" />
                        <input type="hidden" name="id" value={t.id} />
                        <s-button type="submit" variant={isLive ? "secondary" : "primary"} disabled={isBusy}>
                          {isLive ? "Unpublish" : "Publish"}
                        </s-button>
                      </Form>
                      {!isLive ? (
                        <Form method="post">
                          <input type="hidden" name="intent" value="delete" />
                          <input type="hidden" name="id" value={t.id} />
                          <s-button type="submit" variant="secondary" tone="critical" disabled={isBusy}>Delete</s-button>
                        </Form>
                      ) : null}
                    </div>
                  </s-table-cell>
                </s-table-row>
              );
            })}
          </s-table-body>
        </s-table>
      )}
    </div>
  );

  return (
    <s-page heading="All Carts">
      <div className="cfg-stack">
        {actionData && "message" in actionData && actionData.message ? (
          <s-banner tone="success" heading={actionData.message} />
        ) : null}
        {actionData && "error" in actionData && actionData.error ? (
          <s-banner tone="critical" heading={actionData.error} />
        ) : null}

        <div className="cfg-page-topbar">
          <div className="cfg-inline-actions">
            <s-button href="/app" variant="secondary">←</s-button>
            <h2 className="cfg-page-title">All Carts</h2>
          </div>
          <div className="cfg-inline-actions">
            <select className="icart-select" style={{ width: "auto" }} value={range} onChange={(e) => setRange(e.target.value)}>
              <option value="Last 30 days">Last 30 days</option>
              <option value="Last 7 days">Last 7 days</option>
            </select>
            <s-button variant="primary" onClick={() => setShowCreate((v) => !v)}>
              {showCreate ? "Close Form" : "+ Create cart"}
            </s-button>
          </div>
        </div>

        {showCreate ? (
          <div className="cfg-card">
            <h3 className="cfg-card-title">Create New Cart</h3>
            <Form method="post" className="icart-form-bar">
              <input type="hidden" name="intent" value="create" />
              <label className="icart-field">
                Cart Name
                <input type="text" name="name" required placeholder="e.g. Main Slide Drawer" className="icart-input" />
              </label>
              <label className="icart-field">
                Cart Mode
                <select name="cartMode" defaultValue="SLIDE_DRAWER" className="icart-select">
                  {CART_MODES.map((m) => <option key={m} value={m}>{CART_MODE_LABELS[m]}</option>)}
                </select>
              </label>
              <label className="icart-field">
                Status
                <select name="status" defaultValue="DRAFT" className="icart-select">
                  {CART_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <s-button type="submit" variant="primary" disabled={isBusy}>+ Create Cart</s-button>
            </Form>
          </div>
        ) : null}

        <div className="upcart-section-head">
          <span className="upcart-dot-live" />
          <strong>Live carts</strong>
        </div>
        {renderCartsTable(liveCarts, true)}

        <div className="upcart-section-head" style={{ marginTop: "6px" }}>
          <span>📝</span>
          <strong>Draft carts</strong>
        </div>
        {renderCartsTable(draftCarts, false)}
      </div>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
