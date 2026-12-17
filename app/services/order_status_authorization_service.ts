import { ForbiddenException } from '#exceptions/domain_exception';
import type Order from '#models/order';
import User from '#models/user';
import { OrderStatus } from '#types/enum/order_status';
import { Role } from '#types/enum/role';
import type { OrderStatusInitiator } from '#types/order_status';
import type { TransactionClientContract } from '@adonisjs/lucid/types/database';

export default class OrderStatusAuthorizationService {
  async authorizeCustomerCancellation(
    order: Order,
    userId: string,
    trx: TransactionClientContract
  ): Promise<void> {
    const user = await User.query({ client: trx }).where('uuid', userId).first();
    if (user?.role === Role.CUSTOMER && user.uuid === order.userId) {
      return;
    }

    throw new ForbiddenException(
      `User is not authorized to change order status to ${OrderStatus.CANCELED}`
    );
  }

  async authorize(
    order: Order,
    status: OrderStatus,
    initiator: OrderStatusInitiator,
    trx: TransactionClientContract
  ): Promise<void> {
    if (initiator?.type === 'system') {
      const courierStatuses = [
        OrderStatus.ON_THE_WAY,
        OrderStatus.DELIVERED,
        OrderStatus.DELIVERED_PICKUP_POINT,
        OrderStatus.FAILED_DELIVERY,
        OrderStatus.RETURN_TO_SENDER,
      ];
      if (
        courierStatuses.includes(status) ||
        (order.status === OrderStatus.WAITING_FOR_PAYMENT &&
          (status === OrderStatus.NEW || status === OrderStatus.CANCELED))
      ) {
        return;
      }
    } else if (initiator?.type === 'user') {
      const user = await User.query({ client: trx }).where('uuid', initiator.userId).first();
      if (user?.role === Role.CUSTOMER) {
        if (
          user.uuid === order.userId &&
          order.status === OrderStatus.WAITING_FOR_PAYMENT &&
          status === OrderStatus.CANCELED
        ) {
          return;
        }
      } else if (user?.role === Role.STAFF || user?.role === Role.ADMIN) {
        if (
          [
            OrderStatus.PROCESSING,
            OrderStatus.ON_HOLD,
            OrderStatus.COMPLETED,
            OrderStatus.SENT,
          ].includes(status) ||
          (status === OrderStatus.CANCELED &&
            [OrderStatus.WAITING_FOR_PAYMENT, OrderStatus.NEW].includes(order.status))
        ) {
          return;
        }
      }
    }
    throw new ForbiddenException('Initiator is not authorized to change this order status');
  }
}
