import { DateTime } from 'luxon';
import { OrderStatus } from '#types/enum/order_status';
import vine from '@vinejs/vine';
import { OrderHoldReason } from '#types/enum/order_hold_reason';

const dateOnlyRule = vine.createRule((value, _options, field) => {
  if (!field.isValid || typeof value !== 'string') {
    return;
  }

  const parsed = DateTime.fromFormat(value, 'yyyy-MM-dd', { zone: 'utc' });
  if (!parsed.isValid || parsed.toFormat('yyyy-MM-dd') !== value) {
    field.report('Must be a valid date in YYYY-MM-DD format', 'date_format', field);
  }
});

export const adminOrderFiltersValidator = vine.create(
  vine.object({
    status: vine.enum(OrderStatus).optional(),
    customerEmail: vine.string().trim().email().optional(),
    createdAtFrom: vine
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .use(dateOnlyRule())
      .optional(),
    createdAtTo: vine
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .use(dateOnlyRule())
      .optional(),
  })
);

export const adminOrderStatusValidator = vine.create(
  vine.object({
    status: vine.enum(OrderStatus),
    holdReason: vine
      .enum(OrderHoldReason)
      .optional()
      .requiredWhen('status', '=', OrderStatus.ON_HOLD),
    comment: vine
      .string()
      .trim()
      .minLength(1)
      .maxLength(4000)
      .optional()
      .requiredWhen('status', '=', OrderStatus.ON_HOLD),
  })
);
