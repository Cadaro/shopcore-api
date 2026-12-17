import OrderStatusBaseService from '#services/order_status_base_service';
import { DomainRuleException, NotFoundException } from '#exceptions/domain_exception';
import OrderStatusHistory from '#models/order_history';
import Order from '#models/order';
import type { OrderHistoryDto } from '#types/order_status';
import db from '@adonisjs/lucid/services/db';
import { OrderStatus } from '#types/enum/order_status';
import { DateTime } from 'luxon';

export default class OrderStatusService extends OrderStatusBaseService {
  async cancelCustomerOrder(orderId: string, userId: string): Promise<void> {
    await db.transaction(async (trx) => {
      const order = await Order.query({ client: trx })
        .where('orderId', orderId)
        .forUpdate()
        .first();
      if (!order) {
        throw new NotFoundException(`Order ${orderId} not found`);
      }

      await this.authorizeCustomerCancellation(order, userId, trx);
      if (order.status === OrderStatus.CANCELED) {
        return;
      }
      if (order.status !== OrderStatus.WAITING_FOR_PAYMENT) {
        throw new DomainRuleException(
          `Customer can only cancel orders waiting for payment; order ${orderId} is ${order.status}`,
          [
            {
              field: 'status',
              rule: 'transition',
              message: 'Customer cancellation requires WAITING_FOR_PAYMENT',
            },
          ]
        );
      }

      await this.updateStatusForLockedOrder(
        order,
        {
          orderId,
          status: OrderStatus.CANCELED,
          statusDatetime: DateTime.utc(),
          isVisibleToCustomer: true,
        },
        { type: 'user', userId },
        trx
      );
    });
  }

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
