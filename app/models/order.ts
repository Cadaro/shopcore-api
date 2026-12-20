import { DateTime } from 'luxon';
import { BaseModel, column, hasMany, hasOne } from '@adonisjs/lucid/orm';
import OrderDetail from '#models/order_detail';
import type { HasMany, HasOne } from '@adonisjs/lucid/types/relations';
import OrderHistory from '#models/order_history';
import { DeliveryMethod } from '#types/enum/delivery_method';
import { Currency } from '#types/enum/currency_code';
import { OrderStatus } from '#types/enum/order_status';
import { PaymentMethod } from '#types/enum/payment_method';
import OrderDeliveryAddress from '#models/order_delivery_address';
import { moneyColumn } from '#models/types/money';
import Payment from '#models/payment';

export default class Order extends BaseModel {
  @hasMany(() => OrderDetail, { foreignKey: 'orderId', localKey: 'orderId' })
  declare details: HasMany<typeof OrderDetail>;

  @hasOne(() => OrderDeliveryAddress, { foreignKey: 'orderId', localKey: 'orderId' })
  declare deliveryAddress: HasOne<typeof OrderDeliveryAddress>;

  @hasMany(() => OrderHistory, { foreignKey: 'orderId', localKey: 'orderId' })
  declare history: HasMany<typeof OrderHistory>;

  @hasMany(() => Payment, { foreignKey: 'orderId', localKey: 'orderId' })
  declare payments: HasMany<typeof Payment>;

  @column({ isPrimary: true, serializeAs: null })
  declare id: number;

  @column()
  declare orderId: string;

  @column()
  declare status: OrderStatus;

  @column()
  declare firstName?: string;

  @column()
  declare lastName?: string;

  @column()
  declare companyName?: string;

  @column()
  declare email: string;

  @column()
  declare phoneNumber: string;

  @column()
  declare courier: string;

  @column()
  declare deliveryMethod: DeliveryMethod;

  @column()
  declare pickupPointId?: string;

  @column()
  declare additionalNote?: string;

  @column(moneyColumn)
  declare deliveryPrice: number;

  @column()
  declare deliveryOptionId: number;

  @column(moneyColumn)
  declare cheapestDeliveryPrice: number | null;

  @column()
  declare deliveryCurrency: Currency;

  @column()
  declare deliveryVatRate: number;

  @column()
  declare paymentMethod: PaymentMethod;

  @column({ serializeAs: null })
  declare userId: string | null;

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime;

  @column.dateTime({ autoCreate: true, autoUpdate: true, serializeAs: null })
  declare updatedAt: DateTime;
}
