import AdminOrderStatusService from '#services/admin_order_status_service';
import { inject } from '@adonisjs/core';
import type { HttpContext } from '@adonisjs/core/http';

@inject()
export default class AdminOrdersController {
  constructor(private adminOrderStatusService: AdminOrderStatusService) {}

  async cancel({ auth, params, response }: HttpContext) {
    await this.adminOrderStatusService.cancelOrder(params.orderId, auth.user!.uuid);
    return response.noContent();
  }
}
