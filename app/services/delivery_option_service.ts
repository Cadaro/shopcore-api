import { DomainRuleException } from '#exceptions/domain_exception';
import DeliveryOptionDataMapper from '#mappers/delivery_option_data_mapper';
import DeliveryOption from '#models/delivery_option';
import type { DeliveryOptionDto, DeliverySelectionDto } from '#types/delivery_data';
import type { Currency } from '#types/enum/currency_code';
import { DeliveryMethod } from '#types/enum/delivery_method';
import type { TransactionClientContract } from '@adonisjs/lucid/types/database';
import type { CountryCode } from '#types/enum/country_code';

export default class DeliveryOptionService {
  private deliveryOptionDataMapper = new DeliveryOptionDataMapper();

  async fetchAvailableOptions(countryCode: CountryCode): Promise<DeliveryOptionDto[]> {
    const options = await DeliveryOption.query()
      .where('is_available', true)
      .where('country_code', countryCode)
      .orderBy('id');
    return options.map((option) => this.deliveryOptionDataMapper.mapOptionModelToOptionDto(option));
  }

  async resolveSelection(
    selection: DeliverySelectionDto,
    orderCurrency: Currency,
    trx: TransactionClientContract
  ) {
    const options = await DeliveryOption.query({ client: trx })
      .where('is_available', true)
      .where('country_code', selection.countryCode)
      .orderBy('id')
      .forShare();
    const selected = options.find((option) => option.id === selection.optionId);
    if (!selected) {
      throw new DomainRuleException('Delivery option is unknown or unavailable', [
        {
          field: 'delivery.optionId',
          rule: 'exists',
          message: 'Select an available delivery option',
        },
      ]);
    }
    if (selected.currency !== orderCurrency) {
      throw new DomainRuleException('Order has different currency between items and delivery', [
        {
          field: 'delivery.optionId',
          rule: 'currency',
          message: 'Delivery currency must match the order',
        },
      ]);
    }
    if (selected.method === DeliveryMethod.HOME_DELIVERY && !selection.address) {
      throw new DomainRuleException('Delivery address is required', [
        { field: 'delivery.address', rule: 'required', message: 'Delivery address is required' },
      ]);
    }
    if (
      selected.method === DeliveryMethod.HOME_DELIVERY &&
      selection.address?.countryCode !== selection.countryCode
    ) {
      throw new DomainRuleException('Delivery address country must match the selected country', [
        {
          field: 'delivery.address.countryCode',
          rule: 'country',
          message: 'Delivery address country must match the selected country',
        },
      ]);
    }
    if (selected.method === DeliveryMethod.PICKUP_POINT && !selection.pickupPointId) {
      throw new DomainRuleException('Pickup point ID is required', [
        {
          field: 'delivery.pickupPointId',
          rule: 'required',
          message: 'Pickup point ID is required',
        },
      ]);
    }
    const eligible = options.filter(
      (option) =>
        option.currency === selected.currency && option.method !== DeliveryMethod.PERSONAL_PICKUP
    );
    const cheapestDeliveryPrice = eligible.length
      ? Math.min(...eligible.map((option) => option.price))
      : 0;
    return {
      optionId: selected.id,
      cheapestDeliveryPrice,
      delivery: {
        ...selection,
        courier: selected.courier,
        method: selected.method,
        deliveryPrice: selected.price,
        deliveryVatRate: selected.vatRate,
        deliveryCurrency: selected.currency,
      },
    };
  }
}
