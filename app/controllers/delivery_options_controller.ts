import DeliveryOptionService from '#services/delivery_option_service';
import { inject } from '@adonisjs/core';
import type { HttpContext } from '@adonisjs/core/http';
import { listDeliveryOptionsValidator } from '#validators/delivery_options';

@inject()
export default class DeliveryOptionsController {
  constructor(private deliveryOptionService: DeliveryOptionService) {}

  async index({ request, response }: HttpContext) {
    const { countryCode } = await request.validateUsing(listDeliveryOptionsValidator, {
      data: request.qs(),
    });
    const options = await this.deliveryOptionService.fetchAvailableOptions(countryCode);
    return response.ok(options);
  }
}
