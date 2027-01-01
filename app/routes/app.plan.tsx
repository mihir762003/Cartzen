import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData, useNavigation, useSearchParams, useSubmit } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";

import { ProFeatureGate } from "../components/shared/ProFeatureGate";
import {
  getPlanUsageSnapshot,
  isBillingTestMode,
  requestOrCancelPlan,
  syncBillingWithShopify,
} from "../modules/billing/billing.server";
import { getShopEntitlements } from "../modules/entitlements/entitlements.server";
import {
  DEVELOPMENT_PLAN,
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
    developmentStore: shop.isDevelopmentStore === true,
    downgradeIfAbsent: true,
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
    isDevelopmentStore: entitlements.plan.tier === DEVELOPMENT_PLAN.tier,
    canCustomCss: entitlements.can("feature.custom_css"),
    savedCss: customCssState.savedCss,
    plans: PLAN_TIERS.filter((tier) => tier !== "FREE").map((tier) => PLAN_DEFINITIONS[tier]),
    featureMatrix: getFeatureMatrix(),
    usageSnapshot,
    activeShopifySub: billingSync.activeSubscription,
    subscribedTier: billingSync.activeSubscription ? billingSync.planTier : null,
    billingTestMode: isBillingTestMode(),
    billingBanner: hasChargeId && billingSync.activeSubscription
      ? `Shopify ${shop.isDevelopmentStore ? "test " : ""}subscription confirmed. Active plan: ${PLAN_DEFINITIONS[billingSync.planTier].label}.`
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
    if (shop.isDevelopmentStore === null) {
      return Response.json(
        { error: "Could not verify your Shopify store type. Reload Plan and try again." },
        { status: 503 },
      );
    }
    const planTier = String(formData.get("planTier") ?? "") as PlanTierValue;
    if (planTier === "FREE") {
      return Response.json({ error: "Choose Starter, Growth, or Pro." }, { status: 400 });
    }
    const rawInterval = String(formData.get("billingInterval") ?? "monthly");
    const billingInterval: BillingIntervalChoice = rawInterval === "annual" ? "annual" : "monthly";
    // Return through the Shopify admin: the app's own URL has no shop/host and would land on login.
    const storeHandle = shop.domain.replace(/\.myshopify\.com$/, "");
    const returnUrl = `https://admin.shopify.com/store/${storeHandle}/apps/${process.env.SHOPIFY_API_KEY}/app/plan?billing_plan=${encodeURIComponent(planTier)}&sync_billing=1`;
    const res = await requestOrCancelPlan(billing, scope, planTier, {
      returnUrl,
      billingInterval,
      isTest: shop.isDevelopmentStore ? true : undefined,
    });
    if (!res.ok) return Response.json({ error: res.error ?? "Billing request failed." }, { status: 400 });
    return {
      ok: true,
      message: res.message ?? `Store plan updated to ${PLAN_DEFINITIONS[planTier].label}.`,
    };
  }

  if (intent === "sync-billing") {
    const billingSync = await syncBillingWithShopify(billing, scope, {
      developmentStore: shop.isDevelopmentStore === true,
      downgradeIfAbsent: true,
    });
    if (!billingSync.synced) {
      return { error: billingSync.error ?? "Could not sync billing status from Shopify." };
    }
    const plan = shop.isDevelopmentStore && !billingSync.activeSubscription
      ? DEVELOPMENT_PLAN
      : PLAN_DEFINITIONS[billingSync.planTier];
    return {
      ok: true,
      message: `Billing status synced with Shopify. Current plan: ${plan.label}.`,
    };
  }

  if (intent === "cancel-plan") {
    const subscriptionId = String(formData.get("subscriptionId") ?? "");
    const billingSync = await syncBillingWithShopify(billing, scope, {
      developmentStore: shop.isDevelopmentStore === true,
    });
    if (!billingSync.synced) {
      return {
        error: "Could not verify the active Shopify subscription. Try again.",
      };
    }
    const subscription = billingSync.activeSubscription;
    if (!subscription || subscription.id !== subscriptionId) {
      return {
        error:
          "This subscription is no longer active. Check your current plan and try again.",
      };
    }

    try {
      const cancelled = await billing.cancel({
        subscriptionId: subscription.id,
        isTest: subscription.test ?? isBillingTestMode(),
        prorate: true,
      });
      if (cancelled?.status !== "CANCELLED") {
        return {
          error:
            "Shopify did not confirm the cancellation. Check your current plan and try again.",
        };
      }
    } catch (error) {
      if (error instanceof Response) throw error;
      return { error: "Shopify could not cancel the subscription. Try again." };
    }

    const label = PLAN_DEFINITIONS[billingSync.planTier].label;
    return { ok: true, message: `${label} was canceled.` };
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

  return { error: "Unsupported Plan page action." };
};

export default function PlanPage() {
  const {
    domain,
    currentTier,
    isDevelopmentStore,
    canCustomCss,
    savedCss,
    plans,
    featureMatrix,
    usageSnapshot,
    activeShopifySub,
    subscribedTier,
    billingTestMode,
    billingBanner,
    members,
    hasOverlayTemplates,
    stickyCartEnabled,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submit = useSubmit();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawSection = searchParams.get("section");
  const section: "plans" | "styling" | "roles" =
    rawSection === "styling" || rawSection === "roles"
      ? rawSection
      : "plans";
  const setSection = (next: typeof section) => {
    const updated = new URLSearchParams(searchParams);
    updated.set("section", next);
    setSearchParams(updated, { replace: true });
  };
  const [billingInterval, setBillingInterval] = useState<BillingIntervalChoice>("monthly");
  const isSubmitting = navigation.state === "submitting";
  const currentPlan = subscribedTier
    ? PLAN_DEFINITIONS[subscribedTier]
    : isDevelopmentStore ? DEVELOPMENT_PLAN : PLAN_DEFINITIONS[currentTier];
  const displayedPlans = isDevelopmentStore ? [DEVELOPMENT_PLAN, ...plans] : plans;
  const hasActivePlan = currentPlan.tier !== "FREE";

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
    { title: string; subtitle: string }
  > = {
    plans: {
      title: "Subscription & Plans",
      subtitle: isDevelopmentStore
        ? "Your Shopify development store has free access to all Cartzen features."
        : "Manage your Cartzen recurring Shopify subscription, monitor monthly quotas, and compare plan entitlements.",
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
  };
  const headerInfo = sectionHeaderMap[section];

  const CheckSvg = (
    <svg className="upcart-settings-plan-check" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );

  return (
    <s-page heading="Plan" inlineSize="large">
      {billingBanner ? (
        <s-banner tone="success" heading={billingBanner} />
      ) : null}
      {actionData && "ok" in actionData && actionData.message ? (
        <s-banner tone="success" heading={actionData.message} />
      ) : null}
      {actionData && "error" in actionData && actionData.error ? (
        <s-banner tone="critical" heading={actionData.error} />
      ) : null}

      <s-section accessibilityLabel="Plan overview">
        <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
          <s-stack gap="small-100">
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-heading>{headerInfo.title}</s-heading>
              <s-badge tone={hasActivePlan ? "success" : "neutral"}>
                {hasActivePlan ? `Current plan: ${currentPlan.label}` : "No active subscription"}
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

      <s-stack gap="base">
        {section === "plans" ? (
          <>
            <s-section accessibilityLabel="Plan Usage">
              <s-stack gap="base">
                <s-stack direction="inline" gap="base" alignItems="center" justifyContent="space-between">
                  <s-stack gap="small-100">
                    <s-heading>
                      {hasActivePlan ? `Plan usage — ${currentPlan.label} (${formatPlanPrice(currentPlan)})` : "Plan usage"}
                    </s-heading>
                    <s-text color="subdued">
                      {isDevelopmentStore
                        ? activeShopifySub
                          ? "Shopify test subscription active. Development store access still includes all features and unlimited usage."
                          : "All Cartzen features and unlimited plan usage are included."
                        : activeShopifySub
                          ? `Active recurring Shopify charge (${activeShopifySub.id}${
                              activeShopifySub.currentPeriodEnd
                                ? ` · Next cycle: ${new Date(activeShopifySub.currentPeriodEnd).toLocaleDateString("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" })}`
                                : ""
                            }).`
                          : currentTier === "FREE"
                            ? "Choose a plan to start a subscription and raise your usage limits."
                            : `Local ${currentPlan.label} tier (${currentPlan.trialDays}-day trial eligible) — click Sync to verify Shopify charge.`}
                    </s-text>
                  </s-stack>
                  <s-stack direction="inline" gap="small" alignItems="center">
                    <s-badge tone="neutral">
                      {isDevelopmentStore && !activeShopifySub
                        ? "Billing not required"
                        : isDevelopmentStore || billingTestMode ? "Test Charge Mode" : "Live Billing"}
                    </s-badge>
                    {!isDevelopmentStore ? (
                      <Form method="post">
                        <input type="hidden" name="intent" value="sync-billing" />
                        <s-button type="submit" variant="secondary" disabled={isSubmitting || undefined}>
                          Sync billing
                        </s-button>
                      </Form>
                    ) : null}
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

                {isDevelopmentStore ? (
                  <s-text color="subdued">Subscribe to Starter, Growth, or Pro to test Shopify checkout without a live charge.</s-text>
                ) : null}
                <div className={isDevelopmentStore ? "cartzen-polaris-grid-4" : "cartzen-polaris-grid-3"}>
                  {displayedPlans.map((plan) => {
                    const isDevelopmentPlan = plan.tier === DEVELOPMENT_PLAN.tier;
                    const isCurrent = plan.tier === currentPlan.tier;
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
                        className="cartzen-polaris-plan-card"
                        key={plan.tier}
                      >
                        <s-stack gap="small">
                          <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                            <s-heading>{plan.label}</s-heading>
                            {isCurrent ? (
                              <s-badge tone="success">Active</s-badge>
                            ) : plan.trialDays > 0 && plan.tier !== "PRO" ? (
                              <s-badge tone="info">{plan.trialDays}d trial</s-badge>
                            ) : null}
                          </s-stack>

                          <s-stack direction="inline" gap="small-100" alignItems="baseline">
                            <span className="cartzen-polaris-plan-price">{isDevelopmentPlan ? "Free" : displayAmount}</span>
                            {!isDevelopmentPlan ? <s-text color="subdued">/ month</s-text> : null}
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

                        {isCurrent && activeShopifySub ? (
                          <s-button
                            commandFor="plan-cancellation"
                            command="--show"
                            variant="primary"
                            tone="critical"
                            disabled={isSubmitting || undefined}
                          >
                            Cancel plan
                          </s-button>
                        ) : !isCurrent && !isDevelopmentPlan ? (
                          <Form method="post">
                            <input type="hidden" name="intent" value="switch-plan" />
                            <input type="hidden" name="planTier" value={plan.tier} />
                            <input type="hidden" name="billingInterval" value={billingInterval} />
                            <s-button
                              type="submit"
                              variant="primary"
                              disabled={isSubmitting || undefined}
                            >
                              Subscribe · {displayAmount}/mo
                            </s-button>
                          </Form>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                {activeShopifySub ? (
                  <s-modal
                    id="plan-cancellation"
                    heading={`Cancel ${currentPlan.label} plan?`}
                  >
                    <s-text>
                      {isDevelopmentStore
                        ? "This ends the Shopify test subscription. The free Development stores plan resumes when there’s no active subscription."
                        : "This ends your subscription and removes access to paid plan features."}
                    </s-text>
                    <s-button
                      slot="secondary-actions"
                      commandFor="plan-cancellation"
                      command="--hide"
                    >
                      Keep plan
                    </s-button>
                    <s-button
                      slot="primary-action"
                      variant="primary"
                      tone="critical"
                      commandFor="plan-cancellation"
                      command="--hide"
                      disabled={isSubmitting || undefined}
                      onClick={() =>
                        submit(
                          {
                            intent: "cancel-plan",
                            subscriptionId: activeShopifySub.id,
                          },
                          { method: "post" },
                        )
                      }
                    >
                      Cancel plan
                    </s-button>
                  </s-modal>
                ) : null}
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
                        {displayedPlans.map((p) => {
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
                        {displayedPlans.map(({ tier, limits: lim }) => {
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
                        {displayedPlans.map(({ tier, limits: lim }) => {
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
                        {displayedPlans.map(({ tier, limits: lim }) => {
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
                          {displayedPlans.map((plan) => {
                            const included = plan.features.includes(row.featureKey);
                            return (
                              <td key={plan.tier}>
                                <s-badge tone={included ? "success" : "neutral"}>
                                  {included ? "Included" : "Locked"}
                                </s-badge>
                              </td>
                            );
                          })}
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
                  <s-button href="/app#your-carts" variant="secondary">
                    View carts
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
                    Create a Slide Cart Drawer in <s-link href="/app#your-carts">Your carts</s-link> to configure the floating icon.
                  </s-text>
                )}
              </s-stack>
            </s-section>

            {!canCustomCss ? (
              <ProFeatureGate
                title="Global Custom CSS"
                requiredPlan="Pro"
                description="Upgrade to the Pro plan to unlock custom storefront CSS overrides."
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
      </s-stack>

      <div className="cartzen-polaris-spacer" aria-hidden="true" />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
