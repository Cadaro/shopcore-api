import { DateTime } from 'luxon';
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm';
import type { BelongsTo } from '@adonisjs/lucid/types/relations';
import Order from '#models/order';
import type { Currency } from '#types/enum/currency_code';
import { PaymentStatus } from '#types/enum/payment_status';

export default class Payment extends BaseModel {
  @belongsTo(() => Order, { foreignKey: 'orderId', localKey: 'orderId' })
  declare order: BelongsTo<typeof Order>;

  @column({ isPrimary: true, serializeAs: null })
  declare id: number;

  @column()
  declare orderId: string;

  @column()
  declare provider: string;

  @column()
  declare providerReference: string | null;

  @column()
  declare idempotencyKey: string;

  @column()
  declare createdBy: string | null;

  @column()
  declare updatedBy: string | null;

  @column()
  declare amount: number;

  @column()
  declare currency: Currency;

  @column()
  declare status: PaymentStatus;

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime;

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime;
}
