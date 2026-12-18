import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, Link, useActionData, useLoaderData, useNavigation } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ProFeatureGate } from "../components/shared/ProFeatureGate";
import { getShopEntitlements } from "../modules/entitlements/entitlements.server";
import {
  PLAN_DEFINITIONS,
  PLAN_TIERS,
  getFeatureMatrix,
  type PlanTierValue,
} from "../modules/entitlements/shared";
import { parseCartDesign } from "../modules/icart/shared";
import { setTemplatesStickyEnabled } from "../modules/icart/sync-icart.server";
import { requireShop } from "../modules/shops/require-shop.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop, scope } = await requireShop(request);
  const [entitlements, members, customCssState, templates] = await Promise.all([
    getShopEntitlements(scope),
    scope.members.list(),
    scope.customCss.get(),
    scope.cartTemplates.list(),
  ]);
  const overlayTemplates = templates;
  const stickyCartEnabled = overlayTemplates.some(
    (t) => parseCartDesign(t.designJson).stickyCartEnabled,
  );

  return {
    domain: shop.domain,
    currentTier: entitlements.planTier,
    canCustomCss: entitlements.can("feature.custom_css"),
    savedCss: customCssState.savedCss,
    plans: PLAN_TIERS.map((t) => PLAN_DEFINITIONS[t]),
    featureMatrix: getFeatureMatrix(),
    members,
    hasOverlayTemplates: overlayTemplates.length > 0,
    stickyCartEnabled,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, shop, scope } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "switch-plan") {
    const planTier = String(formData.get("planTier") ?? "") as PlanTierValue;
    if (!PLAN_TIERS.includes(planTier)) {
      return { error: "Invalid subscription tier." };
    }
    await scope.subscription.setPlan(planTier);
    return {
      ok: true,
      message: `Store plan updated to ${PLAN_DEFINITIONS[planTier].label}.`,
    };
  }

  if (intent === "save-custom-css") {
    const css = String(formData.get("customCss") ?? "");
    const saved = await scope.customCss.save(css);
    if (!saved.ok) {
      return Response.json(
        { error: "Custom CSS requires the Pro plan." },
        { status: 403 },
      );
    }
    return {
      ok: true,
      message: "Global store Custom CSS saved.",
    };
  }

  if (intent === "toggle-sticky") {
    const nextSticky = String(formData.get("nextSticky") ?? "") === "true";
    const templates = await scope.cartTemplates.list();
    const overlayIds = templates.map((t) => t.id);
    if (overlayIds.length === 0) {
      return { error: "Create a Slide Cart Drawer first." };
    }
    const sync = await setTemplatesStickyEnabled(
      admin,
      scope,
      shop.shopifyGid ?? null,
      overlayIds,
      nextSticky,
    );
    return {
      ok: sync.ok,
      message: nextSticky
        ? "Floating sticky cart icon enabled on your storefront."
        : "Floating sticky cart icon hidden. Shoppers open Cartzen from your default theme header cart icon.",
    };
  }

  return { error: "Unsupported settings action." };
};

export default function SettingsPage() {
  const {
    domain,
    currentTier,
    canCustomCss,
    savedCss,
    plans,
    featureMatrix,
    members,
    hasOverlayTemplates,
    stickyCartEnabled,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const [section, setSection] = useState<
    "plans" | "styling" | "roles" | "installation"
  >("plans");
  const isSubmitting = navigation.state === "submitting";

  return (
    <div className="upcart-admin-shell">
      <main className="upcart-admin-main">
        <header className="upcart-admin-header">
          <div>
            <h1 className="upcart-admin-h1">Settings</h1>
            <p className="upcart-admin-sub">
              Store: <strong>{domain}</strong> · Current tier:{" "}
              <strong>{PLAN_DEFINITIONS[currentTier].label}</strong>
            </p>
          </div>
        </header>

        <div className="upcart-settings-layout">
          <aside className="upcart-settings-subnav" aria-label="Settings navigation">
            <div className="upcart-analytics-nav-label">General</div>
            <button
              type="button"
              className={`upcart-settings-nav-item ${section === "plans" ? "is-active" : ""}`}
              onClick={() => setSection("plans")}
            >
              <span>Subscription &amp; Plans</span>
              <span className="upcart-carts-pill upcart-carts-pill--active">
                {PLAN_DEFINITIONS[currentTier].label}
              </span>
            </button>
            <button
              type="button"
              className={`upcart-settings-nav-item ${section === "roles" ? "is-active" : ""}`}
              onClick={() => setSection("roles")}
            >
              <span>Team &amp; Handoff roles</span>
            </button>

            <div className="upcart-analytics-nav-label" style={{ marginTop: "6px" }}>Styling</div>
            <button
              type="button"
              className={`upcart-settings-nav-item ${section === "styling" ? "is-active" : ""}`}
              onClick={() => setSection("styling")}
            >
              <span>Floating Icon &amp; CSS</span>
              <span className="upcart-carts-pill upcart-carts-pill--draft">PRO</span>
            </button>

            <div className="upcart-analytics-nav-label" style={{ marginTop: "6px" }}>More settings</div>
            <button
              type="button"
              className={`upcart-settings-nav-item ${section === "installation" ? "is-active" : ""}`}
              onClick={() => setSection("installation")}
            >
              <span>Theme installation</span>
            </button>
          </aside>

          <div className="upcart-admin-stack">
            {actionData && "ok" in actionData && actionData.message ? (
              <s-banner tone="success" heading={actionData.message} />
            ) : null}
            {actionData && "error" in actionData && actionData.error ? (
              <s-banner tone="critical" heading={actionData.error} />
            ) : null}

            {section === "plans" ? (
              <>
                <div className="upcart-settings-section-head">
                  <h2 className="upcart-carts-section-title">Subscription &amp; Feature Entitlements</h2>
                  <p className="upcart-admin-sub">
                    Manage your Cartzen plan tier and review feature availability across plans.
                  </p>
                </div>

                <div className="upcart-settings-plans-grid">
                  {plans.map((plan) => {
                    const isCurrent = plan.tier === currentTier;
                    return (
                      <div
                        className={`upcart-admin-card upcart-settings-plan-card ${isCurrent ? "is-current" : ""}`}
                        key={plan.tier}
                      >
                        <div>
                          <div className="upcart-settings-plan-head">
                            <h3 className="upcart-carts-section-title">{plan.label}</h3>
                            {isCurrent ? (
                              <span className="upcart-carts-pill upcart-carts-pill--active">Current</span>
                            ) : plan.tier === "PRO" ? (
                              <span className="upcart-carts-pill upcart-carts-pill--draft">Custom CSS</span>
                            ) : null}
                          </div>
                          <p className="upcart-admin-sub">{plan.tagline}</p>
                          <ul className="upcart-settings-plan-list">
                            {plan.highlights.map((h) => (
                              <li key={h}>{h}</li>
                            ))}
                          </ul>
                        </div>

                        <Form method="post">
                          <input type="hidden" name="intent" value="switch-plan" />
                          <input type="hidden" name="planTier" value={plan.tier} />
                          <button
                            type="submit"
                            className={isCurrent ? "upcart-carts-btn-outline" : "upcart-carts-btn-primary"}
                            style={{ width: "100%" }}
                            disabled={isCurrent || isSubmitting}
                          >
                            {isCurrent ? "Active plan" : `Select ${plan.label}`}
                          </button>
                        </Form>
                      </div>
                    );
                  })}
                </div>

                <section className="upcart-carts-table-card">
                  <div className="upcart-settings-matrix-head">
                    <h3 className="upcart-carts-section-title">Centralized Entitlement Matrix</h3>
                  </div>
                  <div className="upcart-settings-table-scroll">
                    <table className="upcart-carts-table">
                      <thead>
                        <tr>
                          <th>Feature key</th>
                          <th>Free</th>
                          <th>Starter</th>
                          <th>Growth</th>
                          <th>Pro</th>
                        </tr>
                      </thead>
                      <tbody>
                        {featureMatrix.map((row) => (
                          <tr key={row.featureKey}>
                            <td>
                              <code className="upcart-settings-code">{row.featureKey}</code>
                            </td>
                            {PLAN_TIERS.map((tier) => (
                              <td key={tier}>
                                <span
                                  className={`upcart-carts-pill ${
                                    row.availability[tier]
                                      ? "upcart-carts-pill--active"
                                      : "upcart-carts-pill--draft"
                                  }`}
                                >
                                  {row.availability[tier] ? "Included" : "Locked"}
                                </span>
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            ) : null}

            {section === "styling" ? (
              <>
                <div className="upcart-settings-row-head">
                  <div>
                    <h2 className="upcart-carts-section-title">Floating Icon &amp; Global Custom CSS</h2>
                    <p className="upcart-admin-sub">
                      Configure floating cart icon visibility, storefront tokens, or scoped Pro CSS overrides.
                    </p>
                  </div>
                  <Link
                    to="/app/carts"
                    className="upcart-carts-btn-outline"
                    style={{ textDecoration: "none" }}
                  >
                    Open Cart Editor
                  </Link>
                </div>

                <section className="upcart-admin-card">
                  <div className="upcart-settings-row-head">
                    <div>
                      <h3 className="upcart-carts-section-title">Floating Sticky Cart Icon</h3>
                      <p className="upcart-admin-sub">
                        Control the floating cart bubble on your store. When hidden, clicking your default theme header cart icon opens the Cartzen drawer.
                      </p>
                    </div>
                    <span
                      className={`upcart-carts-pill ${
                        stickyCartEnabled ? "upcart-carts-pill--active" : "upcart-carts-pill--draft"
                      }`}
                    >
                      {stickyCartEnabled ? "Shown" : "Hidden (Theme Cart Icon)"}
                    </span>
                  </div>
                  {hasOverlayTemplates ? (
                    <Form method="post">
                      <input type="hidden" name="intent" value="toggle-sticky" />
                      <input
                        type="hidden"
                        name="nextSticky"
                        value={stickyCartEnabled ? "false" : "true"}
                      />
                      <button
                        type="submit"
                        className={stickyCartEnabled ? "upcart-carts-btn-outline" : "upcart-carts-btn-primary"}
                        disabled={isSubmitting}
                      >
                        {stickyCartEnabled
                          ? "Hide Floating Cart Icon"
                          : "Show Floating Cart Icon"}
                      </button>
                    </Form>
                  ) : (
                    <p className="upcart-admin-sub">
                      Create a Slide Cart Drawer in{" "}
                      <Link to="/app/carts" className="upcart-settings-inline-link">Cart Editor</Link>{" "}
                      to configure the floating icon.
                    </p>
                  )}
                </section>

                {!canCustomCss ? (
                  <ProFeatureGate
                    title="Global Custom CSS"
                    requiredPlan="Pro"
                    description="Upgrade to the Pro plan inside Settings to unlock custom storefront CSS overrides."
                  />
                ) : (
                  <section className="upcart-admin-card">
                    <h3 className="upcart-carts-section-title">Global Cartzen Custom CSS (Pro)</h3>
                    <Form method="post" className="upcart-admin-stack">
                      <input type="hidden" name="intent" value="save-custom-css" />
                      <label className="upcart-carts-field">
                        <span>Scoped CSS rules (applied when Cartzen Cart Drawer renders)</span>
                        <textarea
                          name="customCss"
                          rows={7}
                          defaultValue={savedCss}
                          className="upcart-admin-textarea"
                          placeholder=".icart-drawer { border-radius: 16px; }"
                        />
                      </label>
                      <div>
                        <button
                          type="submit"
                          className="upcart-carts-btn-primary"
                          disabled={isSubmitting}
                        >
                          Save Global CSS
                        </button>
                      </div>
                    </Form>
                  </section>
                )}
              </>
            ) : null}

            {section === "roles" ? (
              <section className="upcart-admin-card">
                <h2 className="upcart-carts-section-title">Team roles &amp; client handoff</h2>
                {members.length === 0 ? (
                  <p className="upcart-admin-sub">
                    No explicit member roles assigned yet. Store owner access is verified automatically through your Shopify session.
                  </p>
                ) : (
                  <div className="upcart-carts-table-card">
                    <table className="upcart-carts-table">
                      <thead>
                        <tr>
                          <th>Shopify User ID</th>
                          <th>Role</th>
                        </tr>
                      </thead>
                      <tbody>
                        {members.map((m) => (
                          <tr key={m.id}>
                            <td className="upcart-carts-td-num" style={{ textAlign: "left" }}>
                              {m.shopifyUserId}
                            </td>
                            <td>
                              <span className="upcart-carts-pill upcart-carts-pill--draft">{m.role}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            ) : null}

            {section === "installation" ? (
              <section className="upcart-admin-card">
                <h2 className="upcart-carts-section-title">Storefront Theme App Extension</h2>
                <p className="upcart-admin-sub">
                  Cartzen uses Online Store 2.0 App Embeds and Cart Page Sections—no theme liquid files are modified.
                </p>
                <div className="upcart-settings-checklist">
                  <div className="upcart-settings-check-item">
                    <span>
                      1. Activate a cart template &amp; click{" "}
                      <strong>Publish &amp; Sync to Storefront</strong> in{" "}
                      <Link to="/app/carts" className="upcart-settings-inline-link">Cart Editor</Link>
                    </span>
                    <span className="upcart-carts-pill upcart-carts-pill--active">Sync</span>
                  </div>
                  <div className="upcart-settings-check-item">
                    <span>
                      2. Open{" "}
                      <strong>Online Store → Themes → Customize → App embeds</strong>{" "}
                      and turn on <strong>Cartzen Slide Cart</strong> (and optionally add{" "}
                      <strong>Cartzen Full Cart</strong> on the Cart page template).
                    </span>
                    <span className="upcart-carts-pill upcart-carts-pill--draft">Theme Editor</span>
                  </div>
                </div>
              </section>
            ) : null}
          </div>
        </div>
      </main>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
