import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, Link, useActionData, useLoaderData, useNavigation, useRevalidator } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ThemeEmbedBanner, useThemeEmbedStatus } from "../components/icart/ThemeEmbedStatus";
import { ProFeatureGate } from "../components/shared/ProFeatureGate";
import {
  getPlanUsageSnapshot,
  isBillingTestMode,
  requestOrCancelPlan,
  syncBillingWithShopify,
} from "../modules/billing/billing.server";
import { getShopEntitlements } from "../modules/entitlements/entitlements.server";
import {
  PLAN_DEFINITIONS,
  PLAN_TIERS,
  formatLimitValue,
  formatPlanPrice,
  getAnnualMonthlyEquivalentUsd,
  getAnnualTotalUsd,
  getFeatureMatrix,
  type BillingIntervalChoice,
  type PlanTierValue,
} from "../modules/entitlements/shared";
import { parseCartDesign } from "../modules/icart/shared";
import { setTemplatesStickyEnabled } from "../modules/icart/sync-icart.server";
import { requireShop } from "../modules/shops/require-shop.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { billing, shop, scope } = await requireShop(request);
  const url = new URL(request.url);
  const hasChargeId = url.searchParams.has("charge_id");
  const billingSync = await syncBillingWithShopify(billing, scope, {
    downgradeIfAbsent: hasChargeId || url.searchParams.get("sync_billing") === "1",
  });

  const [entitlements, usageSnapshot, members, customCssState, templates] = await Promise.all([
    getShopEntitlements(scope),
    getPlanUsageSnapshot(scope),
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
    usageSnapshot,
    activeShopifySub: billingSync.activeSubscription,
    billingTestMode: isBillingTestMode(),
    billingBanner: hasChargeId
      ? `Shopify billing confirmed. Active plan: ${PLAN_DEFINITIONS[entitlements.planTier].label}.`
      : null,
    members,
    hasOverlayTemplates: overlayTemplates.length > 0,
    stickyCartEnabled,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, billing, shop, scope } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "switch-plan") {
    const planTier = String(formData.get("planTier") ?? "") as PlanTierValue;
    const rawInterval = String(formData.get("billingInterval") ?? "monthly");
    const billingInterval: BillingIntervalChoice = rawInterval === "annual" ? "annual" : "monthly";
    const reqUrl = new URL(request.url);
    const appOrigin = (process.env.SHOPIFY_APP_URL || reqUrl.origin).replace(/\/$/, "");
    const returnUrl = `${appOrigin}/app/settings?billing_plan=${encodeURIComponent(planTier)}&sync_billing=1`;
    const res = await requestOrCancelPlan(billing, scope, planTier, { returnUrl, billingInterval });
    if (!res.ok) return Response.json({ error: res.error ?? "Billing request failed." }, { status: 400 });
    return {
      ok: true,
      message: res.message ?? `Store plan updated to ${PLAN_DEFINITIONS[planTier].label}.`,
    };
  }

  if (intent === "sync-billing") {
    const billingSync = await syncBillingWithShopify(billing, scope, { downgradeIfAbsent: true });
    if (!billingSync.synced) {
      return { error: billingSync.error ?? "Could not sync billing status from Shopify." };
    }
    return {
      ok: true,
      message: `Billing status synced with Shopify. Active plan: ${PLAN_DEFINITIONS[billingSync.planTier].label}.`,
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
    usageSnapshot,
    activeShopifySub,
    billingTestMode,
    billingBanner,
    members,
    hasOverlayTemplates,
    stickyCartEnabled,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const [section, setSection] = useState<
    "plans" | "styling" | "roles" | "installation"
  >("plans");
  const [billingInterval, setBillingInterval] = useState<BillingIntervalChoice>("monthly");
  const isSubmitting = navigation.state === "submitting";
  const embedStatus = useThemeEmbedStatus();
  const revalidator = useRevalidator();

  const usageMetrics = [
    {
      label: "Cart templates",
      used: usageSnapshot.usage.totalCarts,
      limit: usageSnapshot.limits.totalCarts,
    },
    {
      label: "Max upsells per cart",
      used: usageSnapshot.usage.maxUpsellsInCart,
      limit: usageSnapshot.limits.upsellProducts,
    },
    {
      label: "Triggered discounts",
      used: usageSnapshot.usage.triggeredDiscounts,
      limit: usageSnapshot.limits.triggeredDiscounts,
    },
    {
      label: "Monthly tracked events",
      used: usageSnapshot.usage.monthlyTrackedEvents,
      limit: usageSnapshot.limits.monthlyTrackedEvents,
    },
  ];

  const sectionHeaderMap: Record<
    typeof section,
    { title: string; subtitle: string; badge?: string }
  > = {
    plans: {
      title: "Subscription & Plans",
      subtitle:
        "Manage your Cartzen recurring Shopify subscription, monitor monthly quotas, and compare plan entitlements.",
      badge: `Current tier: ${PLAN_DEFINITIONS[currentTier].label}`,
    },
    roles: {
      title: "Team & Handoff roles",
      subtitle: `Store: ${domain} · Review collaborator permissions assigned for your store.`,
    },
    styling: {
      title: "Floating Icon & Global Custom CSS",
      subtitle:
        "Configure floating cart icon visibility, storefront tokens, or scoped Pro CSS overrides.",
    },
    installation: {
      title: "Theme installation",
      subtitle: `Store: ${domain} · Enable and verify the Cartzen Slide Cart App Embed on your live Shopify theme.`,
    },
  };
  const headerInfo = sectionHeaderMap[section];

  const CheckSvg = (
    <svg className="upcart-settings-plan-check" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );

  return (
    <div className="upcart-admin-shell">
      <main className="upcart-admin-main upcart-admin-main--wide">
        <header className="upcart-admin-header">
          <div>
            <h1 className="upcart-admin-h1">Settings</h1>
            <p className="upcart-admin-sub">
              Store: <strong>{domain}</strong> · Manage your subscription, styling, team access, and theme setup.
            </p>
          </div>
          <div className="upcart-admin-header-actions">
            <span className="upcart-settings-tier-badge">
              Current tier: {PLAN_DEFINITIONS[currentTier].label}
            </span>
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
              <span
                className={`upcart-carts-pill ${
                  embedStatus.enabled ? "upcart-carts-pill--active" : "upcart-carts-pill--error"
                }`}
              >
                {embedStatus.enabled ? "On" : "Off"}
              </span>
            </button>
            <Link
              to="/app/support"
              className="upcart-settings-nav-item"
              style={{ textDecoration: "none" }}
            >
              <span>App Support &amp; Mail</span>
              <span className="upcart-carts-pill upcart-carts-pill--draft">Help</span>
            </Link>
          </aside>

          <div className="upcart-admin-stack">
            <div className="upcart-settings-section-head">
              <h2 className="upcart-analytics-selected-title">{headerInfo.title}</h2>
              <p className="upcart-admin-sub">{headerInfo.subtitle}</p>
            </div>

            <ThemeEmbedBanner />
            {billingBanner ? (
              <s-banner tone="success" heading={billingBanner} />
            ) : null}
            {actionData && "ok" in actionData && actionData.message ? (
              <s-banner tone="success" heading={actionData.message} />
            ) : null}
            {actionData && "error" in actionData && actionData.error ? (
              <s-banner tone="critical" heading={actionData.error} />
            ) : null}

            {section === "plans" ? (
              <>
                <section className="upcart-admin-card upcart-usage-card">
                  <div className="upcart-usage-head">
                    <div className="upcart-settings-section-head">
                      <h2 className="upcart-carts-section-title">
                        Plan Usage — {PLAN_DEFINITIONS[currentTier].label} ({formatPlanPrice(PLAN_DEFINITIONS[currentTier])})
                      </h2>
                      <p className="upcart-admin-sub">
                        {activeShopifySub
                          ? `Active recurring Shopify charge (${activeShopifySub.id}${
                              activeShopifySub.currentPeriodEnd
                                ? ` · Next cycle: ${new Date(activeShopifySub.currentPeriodEnd).toLocaleDateString("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" })}`
                                : ""
                            }).`
                          : currentTier === "FREE"
                            ? "Free tier active — no recurring charge. Upgrade anytime for higher quotas."
                            : `Local ${PLAN_DEFINITIONS[currentTier].label} tier (${PLAN_DEFINITIONS[currentTier].trialDays}-day trial eligible) — click Sync to verify Shopify charge.`}
                      </p>
                    </div>
                    <div className="upcart-usage-mode-wrap">
                      <span className="upcart-usage-mode-pill">
                        {billingTestMode ? "Test Charge Mode" : "Live Billing"}
                      </span>
                      <Form method="post">
                        <input type="hidden" name="intent" value="sync-billing" />
                        <button type="submit" className="upcart-usage-sync-btn" disabled={isSubmitting}>
                          Sync
                        </button>
                      </Form>
                    </div>
                  </div>

                  <div className="upcart-usage-grid">
                    {usageMetrics.map((m) => (
                      <div className="upcart-usage-stat" key={m.label}>
                        <span className="upcart-usage-stat-label">{m.label}</span>
                        <span className="upcart-usage-stat-value">
                          {m.used.toLocaleString()} / {formatLimitValue(m.limit)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <div className="upcart-choose-plan-bar">
                  <h2 className="upcart-choose-plan-title">Choose a plan</h2>
                  <div className="upcart-billing-seg" role="group" aria-label="Billing interval">
                    <button
                      type="button"
                      className={`upcart-billing-seg-btn ${billingInterval === "monthly" ? "is-active" : ""}`}
                      onClick={() => setBillingInterval("monthly")}
                    >
                      Monthly
                    </button>
                    <button
                      type="button"
                      className={`upcart-billing-seg-btn ${billingInterval === "annual" ? "is-active" : ""}`}
                      onClick={() => setBillingInterval("annual")}
                    >
                      Annual (Save 20%)
                    </button>
                  </div>
                </div>

                <div className="upcart-settings-plans-grid">
                  {plans.map((plan) => {
                    const isCurrent = plan.tier === currentTier;
                    const monthlyEq =
                      plan.priceMonthlyUsd <= 0
                        ? 0
                        : billingInterval === "annual"
                          ? getAnnualMonthlyEquivalentUsd(plan.priceMonthlyUsd)
                          : plan.priceMonthlyUsd;
                    const displayAmount = monthlyEq <= 0 ? "$0" : `$${monthlyEq.toFixed(2)}`;
                    const annualBilled = getAnnualTotalUsd(plan.priceMonthlyUsd);
                    return (
                      <div
                        className={`upcart-admin-card upcart-settings-plan-card ${
                          isCurrent ? "is-current" : ""
                        }`}
                        key={plan.tier}
                      >
                        <div className="upcart-settings-plan-top">
                          <div className="upcart-settings-plan-head">
                            <h3 className="upcart-settings-plan-name">{plan.label}</h3>
                            {isCurrent ? (
                              <span className="upcart-settings-plan-badge">Current</span>
                            ) : plan.trialDays > 0 && plan.tier !== "PRO" ? (
                              <span className="upcart-settings-plan-badge">
                                {plan.trialDays}d trial
                              </span>
                            ) : null}
                          </div>

                          <div className="upcart-settings-plan-price-row">
                            <span className="upcart-settings-plan-price">{displayAmount}</span>
                            <span className="upcart-settings-plan-cadence">/ month</span>
                          </div>

                          {billingInterval === "annual" && annualBilled > 0 ? (
                            <div className="upcart-settings-plan-billed-note">
                              Billed ${annualBilled.toFixed(2)} / year
                            </div>
                          ) : null}

                          <p className="upcart-settings-plan-tagline">{plan.tagline}</p>

                          <div className="upcart-settings-plan-divider" />

                          <ul className="upcart-settings-plan-list">
                            {plan.highlights.map((h) => (
                              <li key={h}>
                                {CheckSvg}
                                <span>{h}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <Form method="post">
                          <input type="hidden" name="intent" value="switch-plan" />
                          <input type="hidden" name="planTier" value={plan.tier} />
                          <input type="hidden" name="billingInterval" value={billingInterval} />
                          <button
                            type="submit"
                            className={`${
                              isCurrent
                                ? "upcart-carts-btn-outline upcart-settings-plan-cta upcart-settings-plan-cta--active"
                                : plan.tier === "FREE"
                                  ? "upcart-carts-btn-outline upcart-settings-plan-cta"
                                  : "upcart-carts-btn-primary upcart-settings-plan-cta"
                            }`}
                            disabled={isCurrent || isSubmitting}
                          >
                            {isCurrent
                              ? "Active plan"
                              : plan.tier === "FREE"
                                ? "Downgrade to Free"
                                : `Subscribe · ${displayAmount}/mo`}
                          </button>
                        </Form>
                      </div>
                    );
                  })}
                </div>

                <section className="upcart-carts-table-card">
                  <div className="upcart-settings-matrix-head">
                    <h3 className="upcart-carts-section-title">Centralized Entitlement &amp; Quota Matrix</h3>
                    <span className="upcart-settings-matrix-compare">Compare all plans</span>
                  </div>
                  <div className="upcart-settings-table-scroll">
                    <table className="upcart-carts-table upcart-settings-matrix-table">
                      <thead>
                        <tr>
                          <th>Permission / Limit</th>
                          {plans.map((p) => {
                            const hdrAmt =
                              p.priceMonthlyUsd <= 0
                                ? "$0"
                                : `$${(
                                    billingInterval === "annual"
                                      ? getAnnualMonthlyEquivalentUsd(p.priceMonthlyUsd)
                                      : p.priceMonthlyUsd
                                  ).toFixed(2)}`;
                            return (
                              <th key={p.tier}>
                                {p.label} ({hdrAmt})
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td><strong>Cart templates (total / active)</strong></td>
                          {PLAN_TIERS.map((tier) => {
                            const lim = PLAN_DEFINITIONS[tier].limits;
                            return (
                              <td key={tier}>
                                {lim.totalCarts === null ? (
                                  <strong>Unlimited</strong>
                                ) : (
                                  `${lim.totalCarts} / ${lim.activeCarts}`
                                )}
                              </td>
                            );
                          })}
                        </tr>
                        <tr>
                          <td><strong>Upsell products / Reward tiers</strong></td>
                          {PLAN_TIERS.map((tier) => {
                            const lim = PLAN_DEFINITIONS[tier].limits;
                            return (
                              <td key={tier}>
                                {lim.upsellProducts === null ? (
                                  <strong>Unlimited</strong>
                                ) : (
                                  `${lim.upsellProducts} / ${lim.rewardTiers}`
                                )}
                              </td>
                            );
                          })}
                        </tr>
                        <tr>
                          <td><strong>Triggered discounts / Monthly events</strong></td>
                          {PLAN_TIERS.map((tier) => {
                            const lim = PLAN_DEFINITIONS[tier].limits;
                            return (
                              <td key={tier}>
                                {lim.triggeredDiscounts === null ? (
                                  <strong>Unlimited</strong>
                                ) : (
                                  `${lim.triggeredDiscounts} / ${formatLimitValue(lim.monthlyTrackedEvents)}`
                                )}
                              </td>
                            );
                          })}
                        </tr>
                        {featureMatrix.map((row) => (
                          <tr key={row.featureKey}>
                            <td title={row.featureKey}><strong>{row.label}</strong></td>
                            {PLAN_TIERS.map((tier) => (
                              <td key={tier}>
                                {row.availability[tier] ? (
                                  <span className="upcart-matrix-pill-in">Included</span>
                                ) : (
                                  <span className="upcart-matrix-pill-lock">Locked</span>
                                )}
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
                <div className="upcart-settings-row-head">
                  <div>
                    <h2 className="upcart-carts-section-title">Storefront Theme App Extension</h2>
                    <p className="upcart-admin-sub">
                      Cartzen uses Online Store 2.0 App Embeds and Cart Page Sections—no theme liquid files are modified.
                    </p>
                  </div>
                  <span
                    className={`upcart-carts-pill ${
                      embedStatus.enabled ? "upcart-carts-pill--active" : "upcart-carts-pill--error"
                    }`}
                  >
                    <span className="upcart-carts-pill-dot" aria-hidden="true" />
                    {embedStatus.enabled
                      ? `Live theme active${embedStatus.themeName ? `: ${embedStatus.themeName}` : ""}`
                      : `Off on live theme${embedStatus.themeName ? `: ${embedStatus.themeName}` : ""}`}
                  </span>
                </div>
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
                      2. Turn on <strong>Cartzen Slide Cart</strong> inside{" "}
                      <strong>Online Store → Themes → Customize → App embeds</strong> on your live theme (duplicate/unpublished test themes work normally when enabled there).
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                      <button
                        type="button"
                        className="upcart-carts-btn-outline"
                        disabled={revalidator.state !== "idle"}
                        onClick={() => revalidator.revalidate()}
                      >
                        {revalidator.state !== "idle" ? "Checking..." : "Refresh status"}
                      </button>
                      {embedStatus.deepLinkUrl ? (
                        <a
                          href={embedStatus.deepLinkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="upcart-carts-btn-primary"
                          style={{ textDecoration: "none" }}
                        >
                          {embedStatus.enabled ? "Open App Settings" : "Turn on in App Settings"}
                        </a>
                      ) : null}
                    </div>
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
