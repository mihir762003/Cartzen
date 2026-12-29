import {
  formatMoneyCents as formatCents,
  getCurrencySymbol as currencySymbol,
} from "../../modules/icart/shared";

// Admin pages are server rendered, so the locale must be fixed: the browser's own
// locale would print different text and break hydration.
export const formatMoneyCents = (cents: number, currencyCode?: string | null) =>
  formatCents(cents, currencyCode, "en-US");
export const getCurrencySymbol = (currencyCode?: string | null) =>
  currencySymbol(currencyCode, "en-US");
