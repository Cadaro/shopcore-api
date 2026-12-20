import { BaseSeeder } from '@adonisjs/lucid/seeders';
import DeliveryOption from '#models/delivery_option';
import { Currency } from '#types/enum/currency_code';
import { DeliveryMethod } from '#types/enum/delivery_method';
import { CountryCode } from '#types/enum/country_code';

export default class extends BaseSeeder {
  static environment = ['test', 'development'];

  async run() {
    await DeliveryOption.createMany([
      {
        id: 1,
        courier: 'FAST_SHIP',
        method: DeliveryMethod.HOME_DELIVERY,
        countryCode: CountryCode.DE,
        currency: Currency.EUR,
        price: 5.99,
        vatRate: 0.19,
        isAvailable: true,
      },
      {
        id: 2,
        courier: 'GLOBAL COURIER SERVICE',
        method: DeliveryMethod.PICKUP_POINT,
        countryCode: CountryCode.CH,
        currency: Currency.CHF,
        price: 5.99,
        vatRate: 0.19,
        isAvailable: true,
      },
      {
        id: 3,
        courier: 'GLOBAL COURIER',
        method: DeliveryMethod.PICKUP_POINT,
        countryCode: CountryCode.PL,
        currency: Currency.PLN,
        price: 12.99,
        vatRate: 0.23,
        isAvailable: true,
      },
    ]);
  }
}
