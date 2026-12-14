import { DateTime } from 'luxon';
import { BaseModel, column } from '@adonisjs/lucid/orm';
import type { RecoveredStockEventType } from '#types/enum/recovered_stock_event_type';

export default class RecoveredStockUnit extends BaseModel {
  @column({ isPrimary: true })
  declare id: number;

  @column()
  declare stockId: number;

  @column()
  declare orderDetailId: number;

  @column()
  declare qty: number;

  @column()
  declare eventType: RecoveredStockEventType;

  @column()
  declare sourceReference: string;

  @column()
  declare reconciledQty: number;

  @column()
  declare createdBy: string;

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime;

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime;
}
