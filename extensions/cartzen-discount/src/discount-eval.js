/**
 * Shared Cartzen discount evaluation logic for cart line/order and delivery targets.
 * Separates `_icart_gift` lines from paid lines so free gifts never inflate thresholds
 * and never receive percentage/fixed order discounts.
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
  const paidLines = [];

  for (const line of lines || []) {
    if (line?.attribute?.value === "true") {
      giftLines.push(line);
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
  return { giftLines, paidLines, paidSubtotalMajor, paidSubtotalCents, paidQuantity };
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

export function selectBestOrderDiscount(orderDiscounts, metrics, fxRate) {
  if (metrics.paidLines.length === 0 || metrics.paidSubtotalMajor <= 0) {
    return null;
  }

  let best = null;
  let bestSavingsMajor = 0;

  for (const rule of orderDiscounts) {
    if (!isRuleUnlocked(rule, metrics, fxRate)) continue;

    let savingsMajor = 0;
    if (rule.valueType === "PERCENTAGE") {
      const pct = Math.min(95, Math.max(0, Number(rule.value || 0)));
      if (pct <= 0) continue;
      savingsMajor = (metrics.paidSubtotalMajor * pct) / 100;
    } else if (rule.valueType === "FIXED_AMOUNT") {
      const amountMajor = (Math.max(0, Number(rule.value || 0)) / 100) * fxRate;
      if (amountMajor <= 0) continue;
      savingsMajor = Math.min(metrics.paidSubtotalMajor, amountMajor);
    }

    if (savingsMajor > bestSavingsMajor) {
      bestSavingsMajor = savingsMajor;
      best = {
        ...rule,
        presentmentAmountMajor: Number(savingsMajor.toFixed(2)),
      };
    }
  }

  return best;
}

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
