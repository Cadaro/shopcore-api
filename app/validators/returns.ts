import vine from '@vinejs/vine';
import { RefundReason } from '#types/enum/refund_reason';

export const createReturnValidator = vine.create(
  vine.object({
    items: vine
      .array(
        vine.object({
          sku: vine.string().trim().minLength(1).maxLength(20),
          quantity: vine.number({ strict: true }).positive().withoutDecimals(),
        })
      )
      .distinct('sku')
      .notEmpty(),
  })
);

export const inspectReturnValidator = vine.create(
  vine.object({
    items: vine
      .array(
        vine.object({
          sku: vine.string().trim().minLength(1).maxLength(20),
          acceptedQuantity: vine.number({ strict: true }).min(0).withoutDecimals(),
          rejectedQuantity: vine.number({ strict: true }).min(0).withoutDecimals(),
        })
      )
      .distinct('sku')
      .notEmpty(),
  })
);

export const recordCodPaymentValidator = vine.create(
  vine.object({
    amount: vine.number({ strict: true }).positive().decimal(2),
  })
);

export const confirmManualRefundValidator = vine.create(
  vine.object({
    moneyReturned: vine.literal(true),
    bankAccountProvided: vine.literal(true),
  })
);

export const adminRefundValidator = vine.create(
  vine.object({
    reason: vine.enum(RefundReason),
    amount: vine.number({ strict: true }).positive().decimal(2).optional(),
    customerWithdrew: vine.boolean().optional(),
  })
);
