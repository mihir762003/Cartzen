import {
  DiscountClass,
  OrderDiscountSelectionStrategy,
  ProductDiscountSelectionStrategy,
} from '../generated/api';
import {
  buildStackedOrderDiscount,
  isRuleUnlocked,
  matchesGiftRule,
  parseDiscountConfig,
  parseFxRate,
  partitionCartLines,
} from './discount-eval';

/**
 * @typedef {import("../generated/api").CartInput} RunInput
 * @typedef {import("../generated/api").CartLinesDiscountsGenerateRunResult} CartLinesDiscountsGenerateRunResult
 */

/**
 * Generates product discounts for unlocked `_icart_gift` lines (100% off qty 1)
 * and order discounts excluding all gift and add-on lines, matching the cart's totals.
 *
 * @param {RunInput} input
 * @returns {CartLinesDiscountsGenerateRunResult}
 */
export function cartLinesDiscountsGenerateRun(input) {
  const lines = input.cart?.lines || [];
  if (!lines.length) {
    return { operations: [] };
  }

  const classes = input.discount?.discountClasses || [];
  const hasProductClass = classes.includes(DiscountClass.Product);
  const hasOrderClass = classes.includes(DiscountClass.Order);
  if (!hasProductClass && !hasOrderClass) {
    return { operations: [] };
  }

  const config = parseDiscountConfig(input.discount);
  const fxRate = parseFxRate(input);
  const metrics = partitionCartLines(lines);
  const operations = [];

  if (hasProductClass && metrics.giftLines.length > 0 && config.gifts.length > 0) {
    const targetedLineIds = new Set();
    const giftCandidates = [];

    for (const rule of config.gifts) {
      if (!isRuleUnlocked(rule, metrics, fxRate)) continue;
      for (const line of metrics.giftLines) {
        if (targetedLineIds.has(line.id) || !matchesGiftRule(line, rule)) continue;
        targetedLineIds.add(line.id);
        giftCandidates.push({
          message: rule.title || 'Free Gift',
          targets: [
            {
              cartLine: {
                id: line.id,
                quantity: 1,
              },
            },
          ],
          value: {
            percentage: {
              value: 100,
            },
          },
        });
        break;
      }
    }

    if (giftCandidates.length > 0) {
      operations.push({
        productDiscountsAdd: {
          candidates: giftCandidates,
          selectionStrategy: ProductDiscountSelectionStrategy.All,
        },
      });
    }
  }

  if (hasOrderClass && config.orderDiscounts.length > 0) {
    const stackedOrder = buildStackedOrderDiscount(config.orderDiscounts, metrics, fxRate);
    if (stackedOrder) {
      const excludedCartLineIds = [...metrics.giftLines, ...metrics.addonLines].map(
        (line) => line.id,
      );
      const value =
        stackedOrder.valueType === 'PERCENTAGE'
          ? { percentage: { value: Math.min(95, Math.max(0, Number(stackedOrder.value))) } }
          : { fixedAmount: { amount: stackedOrder.presentmentAmountMajor.toFixed(2) } };

      operations.push({
        orderDiscountsAdd: {
          candidates: [
            {
              message: stackedOrder.title || 'Cartzen Discount',
              targets: [
                {
                  orderSubtotal: {
                    excludedCartLineIds,
                  },
                },
              ],
              value,
            },
          ],
          selectionStrategy: OrderDiscountSelectionStrategy.First,
        },
      });
    }
  }

  return { operations };
}
