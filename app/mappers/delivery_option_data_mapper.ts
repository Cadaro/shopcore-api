import type DeliveryOption from '#models/delivery_option';
import type { AdminDeliveryOptionDto, DeliveryOptionDto } from '#types/delivery_data';

export default class DeliveryOptionDataMapper {
  mapOptionModelToOptionDto(option: DeliveryOption): DeliveryOptionDto {
    return {
      optionId: option.id,
      courier: option.courier,
      method: option.method,
      countryCode: option.countryCode,
      price: option.price,
      currency: option.currency,
      vatRate: option.vatRate,
    };
  }

  mapOptionModelToAdminOptionDto(option: DeliveryOption): AdminDeliveryOptionDto {
    return {
      ...this.mapOptionModelToOptionDto(option),
      isAvailable: Boolean(option.isAvailable),
    };
  }
}
