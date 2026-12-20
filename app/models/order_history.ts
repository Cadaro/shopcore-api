import { DateTime } from 'luxon';
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm';
import type { BelongsTo } from '@adonisjs/lucid/types/relations';
import { type OrderStatus } from '#types/enum/order_status';
import Order from '#models/order';
import type { OrderHistorySource } from '#types/order_status';
import type { OrderHoldReason } from '#types/enum/order_hold_reason';

export default class OrderHistory extends BaseModel {
  @belongsTo(() => Order)
  declare order: BelongsTo<typeof Order>;

  @column({ isPrimary: true, serializeAs: null })
  declare id: number;

  @column()
  declare orderId: string;

  @column()
  declare status: OrderStatus;

  @column()
  declare isVisibleToCustomer: boolean;

  @column()
  declare source: OrderHistorySource;

  @column()
  declare createdBy: string;

  @column()
  declare updatedBy: string | null;

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime;

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime;

  @column.dateTime()
  declare statusDatetime: DateTime;

  @column()
  declare holdReason: OrderHoldReason | null;

  @column()
  declare comment: string | null;
}
