import { BaseModel, column } from '@adonisjs/lucid/orm';
import { DateTime } from 'luxon';
import { moneyColumn } from '#models/types/money';
import { Currency } from '#types/enum/currency_code';
import { DeliveryMethod } from '#types/enum/delivery_method';
import { CountryCode } from '#types/enum/country_code';

export default class DeliveryOption extends BaseModel {
  @column({ isPrimary: true, serializeAs: 'optionId' })
  declare id: number;

  @column()
  declare courier: string;

  @column()
  declare method: DeliveryMethod;

  @column()
  declare countryCode: CountryCode;

  @column(moneyColumn)
  declare price: number;

  @column()
  declare currency: Currency;

  @column()
  declare vatRate: number;

  @column({ serializeAs: null })
  declare isAvailable: boolean;

  @column({ serializeAs: null })
  declare createdBy: string | null;

  @column({ serializeAs: null })
  declare updatedBy: string | null;

  @column.dateTime({ autoCreate: true, serializeAs: null })
  declare createdAt: DateTime;

  @column.dateTime({ autoCreate: true, autoUpdate: true, serializeAs: null })
  declare updatedAt: DateTime;
}
