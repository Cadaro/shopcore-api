import { DateTime } from 'luxon';
import { BaseModel, column, hasMany, manyToMany } from '@adonisjs/lucid/orm';
import StockPhoto from '#models/stock_photo';
import type { HasMany, ManyToMany } from '@adonisjs/lucid/types/relations';
import StockPrice from '#models/stock_price';
import Category from '#models/category';

export default class Stock extends BaseModel {
  @manyToMany(() => Category, { pivotTable: 'stock_categories' })
  declare categories: ManyToMany<typeof Category>;
  @hasMany(() => StockPhoto, { foreignKey: 'stockId', localKey: 'id' })
  declare photos: HasMany<typeof StockPhoto>;
  @hasMany(() => StockPrice, { foreignKey: 'stockId', localKey: 'id' })
  declare prices: HasMany<typeof StockPrice>;
  @column({ isPrimary: true, serializeAs: null })
  declare id: number;

  @column()
  declare itemId: string;

  @column()
  declare itemDescription: string;

  @column()
  declare sku: string;

  @column()
  declare name: string;

  @column()
  declare color: string;

  @column()
  declare isVisible: boolean;

  @column.dateTime()
  declare deletedAt: DateTime | null;

  @column()
  declare size: string;

  @column()
  declare availableQty: number;

  @column()
  declare version: number;

  @column.dateTime({ autoCreate: true, serializeAs: null })
  declare createdAt: DateTime;

  @column.dateTime({ autoCreate: true, autoUpdate: true, serializeAs: null })
  declare updatedAt: DateTime;
}
