import OrderStatusBaseService from '#services/order_status_base_service';
import { NotFoundException } from '#exceptions/domain_exception';
import OrderStatusHistory from '#models/order_history';
import Order from '#models/order';
import type { OrderHistoryDto } from '#types/order_status';

export default class OrderStatusService extends OrderStatusBaseService {
  async fetchUserOrderStatusHistory(
    orderId: string,
    userId: string
  ): Promise<Array<OrderHistoryDto>> {
    const order = await Order.findBy({ orderId, userId });
    if (!order) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }
    const history = await OrderStatusHistory.query()
      .where('orderId', orderId)
      .andWhere('is_visible_to_customer', true)
      .orderBy('status_datetime', 'asc')
      .orderBy('id', 'asc');
    return history.map((entry) => ({
      status: entry.status,
      statusDatetime: entry.statusDatetime.toISO()!,
    }));
  }
}
