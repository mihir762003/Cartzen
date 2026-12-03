import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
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
  const overlayTemplates = templates.filter((t) => t.cartMode !== "FULL_CART");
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
    const overlayIds = templates
      .filter((t) => t.cartMode !== "FULL_CART")
      .map((t) => t.id);
    if (overlayIds.length === 0) {
      return { error: "Create a Slide Cart Drawer or Popup Cart first." };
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
    <s-page heading="Settings">
      <div className="cfg-workspace">
        <aside className="cfg-subnav" aria-label="Settings navigation">
          <div className="cfg-subnav-group">General</div>
          <button
            type="button"
            className={`cfg-subnav-item ${section === "plans" ? "is-active" : ""}`}
            onClick={() => setSection("plans")}
          >
            <span>Subscription &amp; Plans</span>
            <span className="cfg-pill cfg-pill-pro">
              {PLAN_DEFINITIONS[currentTier].label}
            </span>
          </button>
          <button
            type="button"
            className={`cfg-subnav-item ${section === "roles" ? "is-active" : ""}`}
            onClick={() => setSection("roles")}
          >
            <span>Team &amp; Handoff roles</span>
          </button>

          <div className="cfg-subnav-group">Styling</div>
          <button
            type="button"
            className={`cfg-subnav-item ${section === "styling" ? "is-active" : ""}`}
            onClick={() => setSection("styling")}
          >
            <span>Floating Icon &amp; CSS</span>
            <span className="cfg-pill cfg-pill-pro">PRO</span>
          </button>

          <div className="cfg-subnav-group">More settings</div>
          <button
            type="button"
            className={`cfg-subnav-item ${section === "installation" ? "is-active" : ""}`}
            onClick={() => setSection("installation")}
          >
            <span>Theme installation</span>
          </button>
        </aside>

        <div className="cfg-main-col">
          {actionData && "ok" in actionData && actionData.message ? (
            <s-banner tone="success" heading={actionData.message} />
          ) : null}
          {actionData && "error" in actionData && actionData.error ? (
            <s-banner tone="critical" heading={actionData.error} />
          ) : null}

          {section === "plans" ? (
            <>
              <div className="cfg-page-topbar">
                <div>
                  <h2 className="cfg-page-title">
                    Subscription &amp; Feature Entitlements
                  </h2>
                  <p className="cfg-page-subtitle">
                    Store: <strong>{domain}</strong> · Current tier:{" "}
                    <strong>{PLAN_DEFINITIONS[currentTier].label}</strong>
                  </p>
                </div>
              </div>

              <div className="cfg-cards-grid">
                {plans.map((plan) => {
                  const isCurrent = plan.tier === currentTier;
                  return (
                    <div className="cfg-card" key={plan.tier}>
                      <div>
                        <div className="cfg-card-header">
                          <h3 className="cfg-card-title">{plan.label}</h3>
                          {isCurrent ? (
                            <span className="cfg-pill cfg-pill-success">
                              Current
                            </span>
                          ) : plan.tier === "PRO" ? (
                            <span className="cfg-pill cfg-pill-pro">
                              Custom CSS
                            </span>
                          ) : null}
                        </div>
                        <p className="cfg-card-desc">{plan.tagline}</p>
                        <ul className="cfg-list-plain">
                          {plan.highlights.map((h) => (
                            <li key={h}>{h}</li>
                          ))}
                        </ul>
                      </div>

                      <Form method="post">
                        <input
                          type="hidden"
                          name="intent"
                          value="switch-plan"
                        />
                        <input
                          type="hidden"
                          name="planTier"
                          value={plan.tier}
                        />
                        <s-button
                          type="submit"
                          variant={isCurrent ? "secondary" : "primary"}
                          disabled={isCurrent || isSubmitting}
                        >
                          {isCurrent ? "Active plan" : `Select ${plan.label}`}
                        </s-button>
                      </Form>
                    </div>
                  );
                })}
              </div>

              <div className="cfg-card">
                <h3 className="cfg-card-title">Centralized Entitlement Matrix</h3>
                <s-table>
                  <s-table-header-row>
                    <s-table-header>Feature key</s-table-header>
                    <s-table-header>Free</s-table-header>
                    <s-table-header>Starter</s-table-header>
                    <s-table-header>Growth</s-table-header>
                    <s-table-header>Pro</s-table-header>
                  </s-table-header-row>
                  <s-table-body>
                    {featureMatrix.map((row) => (
                      <s-table-row key={row.featureKey}>
                        <s-table-cell>
                          <code>{row.featureKey}</code>
                        </s-table-cell>
                        {PLAN_TIERS.map((tier) => (
                          <s-table-cell key={tier}>
                            {row.availability[tier] ? "Included" : "Locked"}
                          </s-table-cell>
                        ))}
                      </s-table-row>
                    ))}
                  </s-table-body>
                </s-table>
              </div>
            </>
          ) : null}

          {section === "styling" ? (
            <>
              <div className="cfg-page-topbar">
                <div>
                  <h2 className="cfg-page-title">Floating Icon &amp; Global Custom CSS</h2>
                  <p className="cfg-page-subtitle">
                    Configure floating cart icon visibility, storefront tokens, or scoped Pro CSS overrides.
                  </p>
                </div>
                <s-button href="/app/carts" variant="secondary">
                  Open Cart Editor
                </s-button>
              </div>

              <div className="cfg-card">
                <div className="cfg-card-header">
                  <div>
                    <h3 className="cfg-card-title">Floating Sticky Cart Icon</h3>
                    <p className="cfg-card-desc">
                      Control the bottom-right floating cart bubble on your store. When hidden, clicking your default theme header cart icon opens the Cartzen drawer.
                    </p>
                  </div>
                  <span
                    className={`cfg-pill ${
                      stickyCartEnabled ? "cfg-pill-success" : "cfg-pill-muted"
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
                    <s-button
                      type="submit"
                      variant={stickyCartEnabled ? "secondary" : "primary"}
                      disabled={isSubmitting}
                    >
                      {stickyCartEnabled
                        ? "Hide Floating Cart Icon"
                        : "Show Floating Cart Icon"}
                    </s-button>
                  </Form>
                ) : (
                  <p className="cfg-card-desc">
                    Create a Slide Cart Drawer or Popup Cart in{" "}
                    <s-link href="/app/carts">Cart Editor</s-link> to configure the floating icon.
                  </p>
                )}
              </div>

              {!canCustomCss ? (
                <ProFeatureGate
                  title="Global Custom CSS"
                  requiredPlan="Pro"
                  description="Upgrade to the Pro plan inside Settings to unlock custom storefront CSS overrides."
                />
              ) : (
                <div className="cfg-card">
                  <h3 className="cfg-card-title">Global Cartzen Custom CSS (Pro)</h3>
                  <Form method="post" className="icart-field-stack">
                    <input type="hidden" name="intent" value="save-custom-css" />
                    <label className="icart-field">
                      Scoped CSS rules (applied when Cartzen Drawer or Full Cart renders)
                      <textarea
                        name="customCss"
                        rows={7}
                        defaultValue={savedCss}
                        className="icart-textarea"
                        placeholder=".icart-drawer { border-radius: 16px; }"
                      />
                    </label>
                    <div>
                      <s-button
                        type="submit"
                        variant="primary"
                        disabled={isSubmitting}
                      >
                        Save Global CSS
                      </s-button>
                    </div>
                  </Form>
                </div>
              )}
            </>
          ) : null}

          {section === "roles" ? (
            <div className="cfg-card">
              <h3 className="cfg-card-title">Team roles &amp; client handoff</h3>
              {members.length === 0 ? (
                <s-paragraph>
                  No explicit member roles assigned yet. Store owner access is
                  verified automatically through your Shopify session.
                </s-paragraph>
              ) : (
                <s-table>
                  <s-table-header-row>
                    <s-table-header>Shopify User ID</s-table-header>
                    <s-table-header>Role</s-table-header>
                  </s-table-header-row>
                  <s-table-body>
                    {members.map((m) => (
                      <s-table-row key={m.id}>
                        <s-table-cell>{m.shopifyUserId}</s-table-cell>
                        <s-table-cell>{m.role}</s-table-cell>
                      </s-table-row>
                    ))}
                  </s-table-body>
                </s-table>
              )}
            </div>
          ) : null}

          {section === "installation" ? (
            <div className="cfg-card">
              <h3 className="cfg-card-title">Storefront Theme App Extension</h3>
              <p className="cfg-card-desc">
                Cartzen uses Online Store 2.0 App Embeds and Cart Page Sections—no
                theme liquid files are modified.
              </p>
              <ul className="cfg-checklist">
                <li>
                  <span>
                    1. Activate a cart template &amp; click{" "}
                    <strong>Publish &amp; Sync to Storefront</strong> in{" "}
                    <s-link href="/app/carts">Cart Editor</s-link>
                  </span>
                  <span className="cfg-pill cfg-pill-success">Sync</span>
                </li>
                <li>
                  <span>
                    2. Open{" "}
                    <strong>Online Store → Themes → Customize → App embeds</strong>{" "}
                    and turn on <strong>Cartzen Slide Cart</strong> (and optionally add{" "}
                    <strong>Cartzen Full Cart</strong> on the Cart page template).
                  </span>
                  <span className="cfg-pill cfg-pill-muted">Theme Editor</span>
                </li>
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
