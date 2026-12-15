import { DateTime } from 'luxon';
import { BaseModel, column } from '@adonisjs/lucid/orm';

export default class PaymentWebhookEvent extends BaseModel {
  @column({ isPrimary: true, serializeAs: null })
  declare id: number;

  @column()
  declare provider: string;

  @column()
  declare eventId: string;

  @column()
  declare paymentId: number;

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime;
}
