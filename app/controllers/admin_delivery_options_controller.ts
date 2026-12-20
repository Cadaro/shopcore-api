import AdminDeliveryOptionService from '#services/admin_delivery_option_service';
import { inject } from '@adonisjs/core';
import type { HttpContext } from '@adonisjs/core/http';

@inject()
export default class AdminDeliveryOptionsController {
  constructor(private deliveryOptionService: AdminDeliveryOptionService) {}

  async index({ response }: HttpContext) {
    const options = await this.deliveryOptionService.fetchAllOptions();
    return response.ok(options);
  }
}
