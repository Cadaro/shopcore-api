import AdminOrderService from '#services/admin_order_service';
import { createPaginationValidator } from '#validators/pagination';
import { orderSortColumns } from '#common/pagination';
import { adminOrderFiltersValidator } from '#validators/admin_orders';
import { inject } from '@adonisjs/core';
import type { HttpContext } from '@adonisjs/core/http';

const paginationValidator = createPaginationValidator(Object.keys(orderSortColumns));

@inject()
export default class AdminOrdersController {
  constructor(private adminOrderService: AdminOrderService) {}

  async index({ request, response }: HttpContext) {
    const query = request.qs();
    const pagination = await request.validateUsing(paginationValidator, { data: query });
    const filters = await request.validateUsing(adminOrderFiltersValidator, { data: query });
    const orders = await this.adminOrderService.fetchOrderPage(pagination, filters);
    return response.ok(orders);
  }

  async show({ params, response }: HttpContext) {
    const order = await this.adminOrderService.fetchSingleOrder(params.orderId);
    return response.ok(order);
  }
}
