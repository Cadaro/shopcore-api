import { DateTime } from 'luxon';
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm';
import type { HasMany } from '@adonisjs/lucid/types/relations';
import OrderReturnItem from '#models/order_return_item';
import type { ReturnStatus } from '#types/enum/return_status';

export default class OrderReturn extends BaseModel {
  static table = 'returns';

  @hasMany(() => OrderReturnItem, { foreignKey: 'returnId', localKey: 'returnId' })
  declare items: HasMany<typeof OrderReturnItem>;

  @column({ isPrimary: true })
  declare returnId: string;

  @column()
  declare orderId: string;

  @column()
  declare idempotencyKey: string;

  @column()
  declare createdBy: string;

  @column()
  declare updatedBy: string | null;

  @column()
  declare status: ReturnStatus;

  @column.dateTime()
  declare processedAt: DateTime | null;

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime;

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime;
}
