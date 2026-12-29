import type { CartWidgetTypeValue } from "./shared";

export const DRAWER_WIDGET_TYPES = [
  "COUNTDOWN_TIMER", "PROGRESS_BAR", "CART_ITEMS", "PRODUCT_UPSELL", "TRUST_BADGES",
] as const satisfies readonly CartWidgetTypeValue[];

export const WIDGET_FEATURES = {
  showTrustBar: { type: "TRUST_BADGES", other: "showPaymentIcons", defaultOn: true },
  showPaymentIcons: { type: "TRUST_BADGES", other: "showTrustBar", defaultOn: true },
  enableSubscriptionUpgrade: { type: "CHECKOUT_ADDONS", other: "enableProductAddon", defaultOn: false },
} as const;

export type WidgetFeature = keyof typeof WIDGET_FEATURES;

export function applyWidgetToggle<T extends { enabled: boolean; configJson: Record<string, unknown> }>(
  widget: T,
  enabled: boolean,
  feature?: WidgetFeature,
): T {
  if (!feature) return { ...widget, enabled };
  const { other, defaultOn } = WIDGET_FEATURES[feature];
  const otherEnabled = widget.enabled && (defaultOn ? widget.configJson[other] !== false : Boolean(widget.configJson[other]));
  const otherCheckoutControl = feature === "enableSubscriptionUpgrade" && widget.enabled && Boolean(widget.configJson.enableTermsCheckbox || widget.configJson.enableOrderNote);
  return {
    ...widget,
    enabled: enabled || otherEnabled || otherCheckoutControl,
    configJson: {
      ...widget.configJson,
      [feature]: enabled,
      ...(widget.enabled ? {} : { [other]: false }),
    },
  };
}

export function reorderWidgets<T extends string>(order: T[], source: T, target: T, after: boolean) {
  if (source === target || !order.includes(source) || !order.includes(target)) return order;
  const next = order.filter((id) => id !== source);
  next.splice(next.indexOf(target) + Number(after), 0, source);
  return next.every((id, index) => id === order[index]) ? order : next;
}

export function isWidgetOrder(order: string[], expected: string[]) {
  return order.length === expected.length &&
    new Set(order).size === order.length &&
    expected.every((id) => order.includes(id));
}

export function drawerWidgetPosition(type: CartWidgetTypeValue, order: CartWidgetTypeValue[], previous: number) {
  if (type === "HEADER") return -1;
  const index = order.indexOf(type);
  return index === -1 ? order.length + previous : index;
}
