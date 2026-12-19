import AdminOrderStatusService from '#services/admin_order_status_service';
import { inject } from '@adonisjs/core';
import type { HttpContext } from '@adonisjs/core/http';

@inject()
export default class AdminOrderStatusController {
  constructor(private adminOrderStatusService: AdminOrderStatusService) {}

  async history({ params, response }: HttpContext) {
    const history = await this.adminOrderStatusService.fetchAdminOrderStatusHistory(params.orderId);
    return response.ok(history);
  }

  async cancel({ auth, params, response }: HttpContext) {
    await this.adminOrderStatusService.cancelOrder(params.orderId, auth.user!.uuid);
    return response.noContent();
  }
}
