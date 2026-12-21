import {
  DeliveryDiscountSelectionStrategy,
  DiscountClass,
} from '../generated/api';
import {
  isRuleUnlocked,
  parseDiscountConfig,
  parseFxRate,
  partitionCartLines,
} from './discount-eval';

/**
 * @typedef {import("../generated/api").DeliveryInput} DeliveryInput
 * @typedef {import("../generated/api").CartDeliveryOptionsDiscountsGenerateRunResult} CartDeliveryOptionsDiscountsGenerateRunResult
 */

/**
 * Grants 100% free shipping when a FREE_SHIPPING threshold is unlocked based on paid cart lines.
 *
 * @param {DeliveryInput} input
 * @returns {CartDeliveryOptionsDiscountsGenerateRunResult}
 */
export function cartDeliveryOptionsDiscountsGenerateRun(input) {
  const deliveryGroups = input.cart?.deliveryGroups || [];
  if (!deliveryGroups.length) {
    return { operations: [] };
  }

  const classes = input.discount?.discountClasses || [];
  if (!classes.includes(DiscountClass.Shipping)) {
    return { operations: [] };
  }

  const config = parseDiscountConfig(input.discount);
  if (!config.freeShippings.length) {
    return { operations: [] };
  }

  const fxRate = parseFxRate(input);
  const metrics = partitionCartLines(input.cart?.lines || []);
  const unlockedShipping = config.freeShippings
    .filter((rule) => isRuleUnlocked(rule, metrics, fxRate))
    .sort((a, b) => Number(b.thresholdCents || 0) - Number(a.thresholdCents || 0))[0];
  if (!unlockedShipping) {
    return { operations: [] };
  }

  return {
    operations: [
      {
        deliveryDiscountsAdd: {
          candidates: [
            {
              message: unlockedShipping.title || 'Free Shipping',
              targets: deliveryGroups.map((group) => ({
                deliveryGroup: {
                  id: group.id,
                },
              })),
              value: {
                percentage: {
                  value: 100,
                },
              },
            },
          ],
          selectionStrategy: DeliveryDiscountSelectionStrategy.All,
        },
      },
    ],
  };
}
