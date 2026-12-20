import logger from '@adonisjs/core/services/logger';
import { DomainRuleException } from '#exceptions/domain_exception';
import OrderHistory from '#models/order_history';
import { OrderStatus } from '#types/enum/order_status';
import type { OrderStatusCreateDto, OrderStatusInitiator } from '#types/order_status';
import type { TransactionClientContract } from '@adonisjs/lucid/types/database';

export default class OrderHistoryService {
  async recordInitialStatus(
    orderStatusCreate: OrderStatusCreateDto,
    trx: TransactionClientContract
  ): Promise<void> {
    if (
      orderStatusCreate.status !== OrderStatus.NEW &&
      orderStatusCreate.status !== OrderStatus.WAITING_FOR_PAYMENT
    ) {
      throw new DomainRuleException('Initial order status must be NEW or WAITING_FOR_PAYMENT');
    }
    await this.recordStatus(orderStatusCreate, trx);
  }

  async recordStatus(
    orderStatusCreate: OrderStatusCreateDto,
    trx: TransactionClientContract,
    initiator: OrderStatusInitiator = { type: 'system' }
  ): Promise<OrderHistory> {
    const createdBy = initiator.type === 'user' ? initiator.userId : 'shopcore';
    logger.info(
      `Saving order status history for order ${orderStatusCreate.orderId} and status ${orderStatusCreate.status}`
    );
    const history = await OrderHistory.create(
      {
        orderId: orderStatusCreate.orderId,
        status: orderStatusCreate.status,
        statusDatetime: orderStatusCreate.statusDatetime,
        isVisibleToCustomer: orderStatusCreate.isVisibleToCustomer,
        source: 'shopcore',
        createdBy,
        updatedBy: null,
        holdReason:
          orderStatusCreate.status === OrderStatus.ON_HOLD ? orderStatusCreate.holdReason : null,
        comment:
          orderStatusCreate.status === OrderStatus.ON_HOLD ? orderStatusCreate.comment : null,
      },
      { client: trx }
    );
    logger.info(`Order status history for order ${orderStatusCreate.orderId} saved successfully`);
    return history;
  }
}
