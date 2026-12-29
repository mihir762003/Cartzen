import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData, useNavigation, useRevalidator, useSearchParams } from "react-router";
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
    // Return through the Shopify admin: the app's own URL has no shop/host and would land on login.
    const storeHandle = shop.domain.replace(/\.myshopify\.com$/, "");
    const returnUrl = `https://admin.shopify.com/store/${storeHandle}/apps/${process.env.SHOPIFY_API_KEY}/app/settings?billing_plan=${encodeURIComponent(planTier)}&sync_billing=1`;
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
  const [searchParams, setSearchParams] = useSearchParams();
  const rawSection = searchParams.get("section");
  const section: "plans" | "styling" | "roles" | "installation" =
    rawSection === "styling" || rawSection === "roles" || rawSection === "installation"
      ? rawSection
      : "plans";
  const setSection = (next: "plans" | "styling" | "roles" | "installation") => {
    const updated = new URLSearchParams(searchParams);
    updated.set("section", next);
    setSearchParams(updated, { replace: true });
  };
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
      subtitle: "Review collaborator permissions assigned for your store.",
    },
    styling: {
      title: "Floating Icon & Global Custom CSS",
      subtitle:
        "Configure floating cart icon visibility, storefront tokens, or scoped Pro CSS overrides.",
    },
    installation: {
      title: "Theme installation",
      subtitle: "Enable and verify the Cartzen Slide Cart App Embed on your live Shopify theme.",
    },
  };
  const headerInfo = sectionHeaderMap[section];

  const CheckSvg = (
    <svg className="upcart-settings-plan-check" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );

  return (
    <s-page heading="Settings" inlineSize="large">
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

      <s-section accessibilityLabel="Settings overview">
        <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
          <s-stack gap="small-100">
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-heading>{headerInfo.title}</s-heading>
              <s-badge tone="success">
                Current tier: {PLAN_DEFINITIONS[currentTier].label}
              </s-badge>
            </s-stack>
            <s-text color="subdued">
              Store: {domain} · {headerInfo.subtitle}
            </s-text>
          </s-stack>
          <s-button href="/app/support" variant="secondary">
            App support
          </s-button>
        </s-stack>
      </s-section>

      <div className="cartzen-polaris-sidebar-split">
        <s-section accessibilityLabel="Settings navigation">
          <s-stack gap="small">
            <s-text color="subdued">General</s-text>
            <div className="cartzen-polaris-nav-list">
              <s-button
                variant={section === "plans" ? "secondary" : "tertiary"}
                onClick={() => setSection("plans")}
              >
                Subscription &amp; Plans ({PLAN_DEFINITIONS[currentTier].label})
              </s-button>
              <s-button
                variant={section === "roles" ? "secondary" : "tertiary"}
                onClick={() => setSection("roles")}
              >
                Team &amp; Handoff roles
              </s-button>
            </div>

            <s-divider />
            <s-text color="subdued">Styling &amp; Install</s-text>
            <div className="cartzen-polaris-nav-list">
              <s-button
                variant={section === "styling" ? "secondary" : "tertiary"}
                onClick={() => setSection("styling")}
              >
                Floating Icon &amp; CSS
              </s-button>
              <s-button
                variant={section === "installation" ? "secondary" : "tertiary"}
                onClick={() => setSection("installation")}
              >
                Theme installation ({embedStatus.enabled ? "On" : "Off"})
              </s-button>
            </div>
          </s-stack>
        </s-section>

        <s-stack gap="base">
          {section === "plans" ? (
            <>
              <s-section accessibilityLabel="Plan Usage">
                <s-stack gap="base">
                  <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
                    <s-stack gap="small-100">
                      <s-heading>
                        Plan usage — {PLAN_DEFINITIONS[currentTier].label} ({formatPlanPrice(PLAN_DEFINITIONS[currentTier])})
                      </s-heading>
                      <s-text color="subdued">
                        {activeShopifySub
                          ? `Active recurring Shopify charge (${activeShopifySub.id}${
                              activeShopifySub.currentPeriodEnd
                                ? ` · Next cycle: ${new Date(activeShopifySub.currentPeriodEnd).toLocaleDateString("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" })}`
                                : ""
                            }).`
                          : currentTier === "FREE"
                            ? "Free tier active — no recurring charge. Upgrade anytime for higher quotas."
                            : `Local ${PLAN_DEFINITIONS[currentTier].label} tier (${PLAN_DEFINITIONS[currentTier].trialDays}-day trial eligible) — click Sync to verify Shopify charge.`}
                      </s-text>
                    </s-stack>
                    <s-stack direction="inline" gap="small" alignItems="center">
                      <s-badge tone="neutral">
                        {billingTestMode ? "Test Charge Mode" : "Live Billing"}
                      </s-badge>
                      <Form method="post">
                        <input type="hidden" name="intent" value="sync-billing" />
                        <s-button type="submit" variant="secondary" disabled={isSubmitting || undefined}>
                          Sync billing
                        </s-button>
                      </Form>
                    </s-stack>
                  </s-stack>

                  <div className="cartzen-dashboard-metrics">
                    {usageMetrics.map((m) => (
                      <s-box key={m.label} padding="base" background="subdued" borderRadius="base">
                        <dl>
                          <dt><s-text color="subdued">{m.label}</s-text></dt>
                          <dd className="cartzen-dashboard-metric-value">
                            {m.used.toLocaleString("en-US")} / {formatLimitValue(m.limit)}
                          </dd>
                        </dl>
                      </s-box>
                    ))}
                  </div>
                </s-stack>
              </s-section>

              <s-section accessibilityLabel="Choose a plan">
                <s-stack gap="base">
                  <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
                    <s-heading>Choose a plan</s-heading>
                    <div role="group" aria-label="Billing interval">
                      <s-stack direction="inline" gap="small-200">
                        <s-button
                          variant={billingInterval === "monthly" ? "secondary" : "tertiary"}
                          onClick={() => setBillingInterval("monthly")}
                        >
                          Monthly
                        </s-button>
                        <s-button
                          variant={billingInterval === "annual" ? "secondary" : "tertiary"}
                          onClick={() => setBillingInterval("annual")}
                        >
                          Annual (Save 20%)
                        </s-button>
                      </s-stack>
                    </div>
                  </s-stack>

                  <div className="cartzen-polaris-grid-4">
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
                          className={`cartzen-polaris-plan-card ${isCurrent ? "is-current" : ""}`}
                          key={plan.tier}
                        >
                          <s-stack gap="small">
                            <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                              <s-heading>{plan.label}</s-heading>
                              {isCurrent ? (
                                <s-badge tone="success">Current</s-badge>
                              ) : plan.trialDays > 0 && plan.tier !== "PRO" ? (
                                <s-badge tone="info">{plan.trialDays}d trial</s-badge>
                              ) : null}
                            </s-stack>

                            <s-stack direction="inline" gap="small-100" alignItems="baseline">
                              <span className="cartzen-polaris-plan-price">{displayAmount}</span>
                              <s-text color="subdued">/ month</s-text>
                            </s-stack>

                            {billingInterval === "annual" && annualBilled > 0 ? (
                              <s-text color="subdued">Billed ${annualBilled.toFixed(2)} / year</s-text>
                            ) : null}

                            <s-text color="subdued">{plan.tagline}</s-text>
                            <s-divider />

                            <ul className="cartzen-polaris-plan-list">
                              {plan.highlights.map((h) => (
                                <li key={h}>
                                  {CheckSvg}
                                  <span>{h}</span>
                                </li>
                              ))}
                            </ul>
                          </s-stack>

                          <Form method="post">
                            <input type="hidden" name="intent" value="switch-plan" />
                            <input type="hidden" name="planTier" value={plan.tier} />
                            <input type="hidden" name="billingInterval" value={billingInterval} />
                            <s-button
                              type="submit"
                              variant={isCurrent || plan.tier === "FREE" ? "secondary" : "primary"}
                              disabled={isCurrent || isSubmitting || undefined}
                            >
                              {isCurrent
                                ? "Active plan"
                                : plan.tier === "FREE"
                                  ? "Downgrade to Free"
                                  : `Subscribe · ${displayAmount}/mo`}
                            </s-button>
                          </Form>
                        </div>
                      );
                    })}
                  </div>
                </s-stack>
              </s-section>

              <s-section accessibilityLabel="Centralized Entitlement and Quota Matrix">
                <s-stack gap="base">
                  <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                    <s-heading>Centralized entitlement &amp; quota matrix</s-heading>
                    <s-text color="subdued">Compare all plans</s-text>
                  </s-stack>
                  <div className="cartzen-polaris-table-wrap">
                    <table className="cartzen-polaris-table">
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
                                <s-badge tone={row.availability[tier] ? "success" : "neutral"}>
                                  {row.availability[tier] ? "Included" : "Locked"}
                                </s-badge>
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </s-stack>
              </s-section>
            </>
          ) : null}

          {section === "styling" ? (
            <>
              <s-section accessibilityLabel="Floating Sticky Cart Icon">
                <s-stack gap="base">
                  <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
                    <s-stack gap="small-100">
                      <s-stack direction="inline" gap="small" alignItems="center">
                        <s-heading>Floating sticky cart icon</s-heading>
                        <s-badge tone={stickyCartEnabled ? "success" : "neutral"}>
                          {stickyCartEnabled ? "Shown" : "Hidden (Theme Cart Icon)"}
                        </s-badge>
                      </s-stack>
                      <s-text color="subdued">
                        Control the floating cart bubble on your store. When hidden, clicking your theme header cart icon opens Cartzen.
                      </s-text>
                    </s-stack>
                    <s-button href="/app/carts" variant="secondary">
                      Open Cart Editor
                    </s-button>
                  </s-stack>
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
                        disabled={isSubmitting || undefined}
                      >
                        {stickyCartEnabled
                          ? "Hide floating cart icon"
                          : "Show floating cart icon"}
                      </s-button>
                    </Form>
                  ) : (
                    <s-text color="subdued">
                      Create a Slide Cart Drawer in <s-link href="/app/carts">Carts</s-link> to configure the floating icon.
                    </s-text>
                  )}
                </s-stack>
              </s-section>

              {!canCustomCss ? (
                <ProFeatureGate
                  title="Global Custom CSS"
                  requiredPlan="Pro"
                  description="Upgrade to the Pro plan inside Settings to unlock custom storefront CSS overrides."
                  onUpgrade={() => {
                    setSection("plans");
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                />
              ) : (
                <s-section accessibilityLabel="Global Cartzen Custom CSS">
                  <s-stack gap="base">
                    <s-heading>Global Cartzen custom CSS (Pro)</s-heading>
                    <Form method="post">
                      <input type="hidden" name="intent" value="save-custom-css" />
                      <s-stack gap="base">
                        <label className="cartzen-polaris-field">
                          <span>Scoped CSS rules (applied when Cartzen Cart Drawer renders)</span>
                          <textarea
                            name="customCss"
                            rows={7}
                            defaultValue={savedCss}
                            className="cartzen-polaris-textarea"
                            placeholder=".icart-drawer { border-radius: 16px; }"
                          />
                        </label>
                        <div>
                          <s-button
                            type="submit"
                            variant="primary"
                            loading={isSubmitting || undefined}
                            disabled={isSubmitting || undefined}
                          >
                            Save global CSS
                          </s-button>
                        </div>
                      </s-stack>
                    </Form>
                  </s-stack>
                </s-section>
              )}
            </>
          ) : null}

          {section === "roles" ? (
            <s-section accessibilityLabel="Team roles and client handoff">
              <s-stack gap="base">
                <s-heading>Team roles &amp; client handoff</s-heading>
                {members.length === 0 ? (
                  <s-text color="subdued">
                    No explicit member roles assigned yet. Store owner access is verified automatically through your Shopify session.
                  </s-text>
                ) : (
                  <div className="cartzen-polaris-table-wrap">
                    <table className="cartzen-polaris-table">
                      <thead>
                        <tr>
                          <th>Shopify User ID</th>
                          <th>Role</th>
                        </tr>
                      </thead>
                      <tbody>
                        {members.map((m) => (
                          <tr key={m.id}>
                            <td>{m.shopifyUserId}</td>
                            <td>
                              <s-badge tone="neutral">{m.role}</s-badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </s-stack>
            </s-section>
          ) : null}

          {section === "installation" ? (
            <s-section accessibilityLabel="Storefront Theme App Extension">
              <s-stack gap="base">
                <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
                  <s-stack gap="small-100">
                    <s-heading>Storefront theme app extension</s-heading>
                    <s-text color="subdued">
                      Cartzen uses Online Store 2.0 App Embeds and Cart Page Sections—no theme liquid files are modified.
                    </s-text>
                  </s-stack>
                  <s-badge tone={embedStatus.enabled ? "success" : "critical"}>
                    {embedStatus.enabled
                      ? `Live theme active${embedStatus.themeName ? `: ${embedStatus.themeName}` : ""}`
                      : `Off on live theme${embedStatus.themeName ? `: ${embedStatus.themeName}` : ""}`}
                  </s-badge>
                </s-stack>

                <s-divider />

                <s-stack gap="small">
                  <s-box padding="base" background="subdued" borderRadius="base">
                    <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                      <s-text>
                        1. Activate a cart template &amp; click Save in <s-link href="/app/carts">Carts</s-link>.
                      </s-text>
                      <s-badge tone="success">Sync</s-badge>
                    </s-stack>
                  </s-box>

                  <s-box padding="base" background="subdued" borderRadius="base">
                    <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                      <s-text>
                        2. Turn on <strong>Cartzen Slide Cart</strong> inside Online Store → Themes → Customize → App embeds.
                      </s-text>
                      <s-stack direction="inline" gap="small" alignItems="center">
                        <s-button
                          variant="secondary"
                          disabled={revalidator.state !== "idle" || undefined}
                          loading={revalidator.state !== "idle" || undefined}
                          onClick={() => revalidator.revalidate()}
                        >
                          Refresh status
                        </s-button>
                        {embedStatus.deepLinkUrl ? (
                          <s-button
                            href={embedStatus.deepLinkUrl}
                            target="_blank"
                            icon="external"
                            variant="primary"
                          >
                            {embedStatus.enabled ? "Open app settings" : "Turn on in app settings"}
                          </s-button>
                        ) : null}
                      </s-stack>
                    </s-stack>
                  </s-box>
                </s-stack>
              </s-stack>
            </s-section>
          ) : null}
        </s-stack>
      </div>

      <div className="cartzen-polaris-spacer" aria-hidden="true" />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
