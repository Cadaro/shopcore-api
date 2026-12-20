import DeliveryOptionDataMapper from '#mappers/delivery_option_data_mapper';
import DeliveryOption from '#models/delivery_option';
import type { AdminDeliveryOptionDto } from '#types/delivery_data';

export default class AdminDeliveryOptionService {
  private deliveryOptionDataMapper = new DeliveryOptionDataMapper();

  async fetchAllOptions(): Promise<AdminDeliveryOptionDto[]> {
    const options = await DeliveryOption.query().orderBy('id');
    return options.map((option) =>
      this.deliveryOptionDataMapper.mapOptionModelToAdminOptionDto(option)
    );
  }
}
