import { Currency } from '#types/enum/currency_code';
import { CountryCode } from '#types/enum/country_code';
import { PaymentMethod } from '#types/enum/payment_method';
import { OrderCreateRequestDto } from '#types/order';

export const orderCreatePickupPointCOD: OrderCreateRequestDto = {
  firstName: 'John',
  lastName: 'Doe',
  email: 'john.doe@example.com',
  phoneNumber: '1234567890',
  paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
  delivery: {
    optionId: 2,
    countryCode: CountryCode.CH,
    pickupPointId: 'pickup-123',
  },
  items: [
    {
      itemId: 'test-stock-item',
      itemName: 'blue t-shirt',
      itemPrice: 7.99,
      currency: Currency.CHF,
      qty: 1,
      vatAmount: 1.43,
      vatRate: 0.19,
    },
  ],
};
