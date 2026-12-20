import { BaseModel, column } from '@adonisjs/lucid/orm';

export default class OrderReturnItem extends BaseModel {
  static table = 'return_items';

  @column({ isPrimary: true, serializeAs: null })
  declare id: number;

  @column()
  declare returnId: string;

  @column()
  declare orderId: string;

  @column()
  declare orderDetailId: number;

  @column()
  declare itemId: string;

  @column()
  declare sku: string;

  @column()
  declare submittedQty: number;

  @column()
  declare acceptedQty: number;

  @column()
  declare rejectedQty: number;
}
