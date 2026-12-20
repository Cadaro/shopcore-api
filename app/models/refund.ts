import { DateTime } from 'luxon';
import { BaseModel, column } from '@adonisjs/lucid/orm';
import type { RefundStatus } from '#types/enum/refund_status';
import type { RefundReason } from '#types/enum/refund_reason';
import type { Currency } from '#types/enum/currency_code';

export default class Refund extends BaseModel {
  @column({ isPrimary: true, serializeAs: null })
  declare id: number;

  @column()
  declare refundId: string;

  @column()
  declare orderId: string;

  @column()
  declare paymentId: number | null;

  @column()
  declare returnId: string | null;

  @column()
  declare idempotencyKey: string;

  @column()
  declare provider: string;

  @column()
  declare providerReference: string | null;

  @column()
  declare reason: RefundReason;

  @column()
  declare amount: number;

  @column()
  declare itemAmount: number;

  @column()
  declare deliveryAmount: number;

  @column()
  declare currency: Currency;

  @column()
  declare status: RefundStatus;

  @column()
  declare customerContactRequired: boolean;

  @column()
  declare createdBy: string;

  @column()
  declare updatedBy: string | null;

  @column.dateTime()
  declare confirmedAt: DateTime | null;

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime;

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime;
}
