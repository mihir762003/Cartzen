/**
 * Shared Cartzen discount evaluation logic for cart line/order and delivery targets.
 * Separates `_icart_gift` and `_icart_addon` lines from paid lines so they never inflate
 * thresholds and never receive percentage/fixed order discounts.
 */

export function extractGidId(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const slashIdx = raw.lastIndexOf("/");
  return slashIdx >= 0 ? raw.slice(slashIdx + 1) : raw;
}

export function parseDiscountConfig(discount) {
  const raw = discount?.metafield?.jsonValue;
  let parsed = {};
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = {};
    }
  } else if (raw && typeof raw === "object") {
    parsed = raw;
  }

  return {
    gifts: Array.isArray(parsed.gifts) ? parsed.gifts : [],
    orderDiscounts: Array.isArray(parsed.orderDiscounts) ? parsed.orderDiscounts : [],
    freeShippings: Array.isArray(parsed.freeShippings) ? parsed.freeShippings : [],
  };
}

export function partitionCartLines(lines) {
  const giftLines = [];
  const addonLines = [];
  const paidLines = [];

  for (const line of lines || []) {
    if (line?.attribute?.value === "true") {
      giftLines.push(line);
    } else if (line?.addon?.value === "true") {
      addonLines.push(line);
    } else {
      paidLines.push(line);
    }
  }

  let paidSubtotalMajor = 0;
  let paidQuantity = 0;
  for (const line of paidLines) {
    const lineAmount = Number.parseFloat(String(line?.cost?.subtotalAmount?.amount ?? "0"));
    if (Number.isFinite(lineAmount)) {
      paidSubtotalMajor += lineAmount;
    }
    paidQuantity += Number(line?.quantity || 0);
  }

  const paidSubtotalCents = Math.round(paidSubtotalMajor * 100);
  return { giftLines, addonLines, paidLines, paidSubtotalMajor, paidSubtotalCents, paidQuantity };
}

export function parseFxRate(input) {
  const rate = Number.parseFloat(String(input?.presentmentCurrencyRate ?? "1"));
  return Number.isFinite(rate) && rate > 0 ? rate : 1;
}

export function isRuleUnlocked(rule, metrics, fxRate) {
  if (!rule) return false;
  if (rule.thresholdType === "QUANTITY") {
    return metrics.paidQuantity >= Number(rule.thresholdCents || 0);
  }
  const thresholdCents = Math.round(Number(rule.thresholdCents || 0) * fxRate);
  return metrics.paidSubtotalCents >= thresholdCents;
}

export function buildStackedOrderDiscount(orderDiscounts, metrics, fxRate) {
  if (metrics.paidLines.length === 0 || metrics.paidSubtotalCents <= 0) {
    return null;
  }

  let totalSavingsCents = 0;
  const applied = [];

  for (const rule of orderDiscounts) {
    if (!isRuleUnlocked(rule, metrics, fxRate)) continue;

    let rawCents = 0;
    if (rule.valueType === "PERCENTAGE") {
      const pct = Math.min(95, Math.max(0, Number(rule.value || 0)));
      if (pct <= 0) continue;
      // Automatic offers apply to what is left after earlier rewards, as the cart shows it.
      const base = String(rule.id).startsWith("triggered-")
        ? metrics.paidSubtotalCents - totalSavingsCents
        : metrics.paidSubtotalCents;
      rawCents = Math.round((base * pct) / 100);
    } else if (rule.valueType === "FIXED_AMOUNT") {
      rawCents = Math.round(Math.max(0, Number(rule.value || 0)) * fxRate);
    }

    const appliedCents = Math.max(
      0,
      Math.min(metrics.paidSubtotalCents - totalSavingsCents, rawCents),
    );
    if (appliedCents > 0) {
      totalSavingsCents += appliedCents;
      applied.push({ rule, appliedCents });
    }
  }

  if (applied.length === 0 || totalSavingsCents <= 0) {
    return null;
  }

  if (applied.length === 1 && applied[0].rule.valueType === "PERCENTAGE") {
    return {
      ...applied[0].rule,
      presentmentAmountMajor: Number((totalSavingsCents / 100).toFixed(2)),
    };
  }

  const combinedTitle = applied
    .map((entry) => entry.rule.title)
    .filter(Boolean)
    .join(" + ");

  return {
    id: applied.map((entry) => entry.rule.id).filter(Boolean).join("+"),
    title: combinedTitle || "Cartzen Discount",
    valueType: "FIXED_AMOUNT",
    presentmentAmountMajor: Number((totalSavingsCents / 100).toFixed(2)),
  };
}

export const selectBestOrderDiscount = buildStackedOrderDiscount;

export function matchesGiftRule(line, rule) {
  const merchandise = line?.merchandise;
  const lineVariantId = extractGidId(merchandise?.id);
  const ruleVariantId = extractGidId(rule?.giftVariantId);
  if (ruleVariantId && lineVariantId) {
    return ruleVariantId === lineVariantId;
  }
  const lineProductId = extractGidId(merchandise?.product?.id);
  const ruleProductId = extractGidId(rule?.giftProductId);
  return Boolean(ruleProductId && lineProductId && ruleProductId === lineProductId);
}
