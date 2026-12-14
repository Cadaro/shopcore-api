import logger from '@adonisjs/core/services/logger';
import { OrderStatusBase } from '#types/interfaces/order_status/order_status_base';
import { OrderStatusInitiator, OrderStatusCreateDto } from '#types/order_status';
import { OrderStatus } from '#types/enum/order_status';
import { OrderStatusValidatorService } from '#services/order_status_validator_service';
import { NotFoundException } from '#exceptions/domain_exception';
import OrderStatusHistory from '#models/order_history';
import OrderService from '#services/order_service';
import StockService from '#services/stock_service';
import OrderHistoryService from '#services/order_history_service';
import OrderStatusAuthorizationService from '#services/order_status_authorization_service';
import db from '@adonisjs/lucid/services/db';
import Order from '#models/order';
import { OrderHistoryDto } from '#types/order_status';

export default class OrderStatusService implements OrderStatusBase {
  private stockService = new StockService();
  private orderService = new OrderService();
  private orderHistoryService = new OrderHistoryService();
  private authorizationService = new OrderStatusAuthorizationService();

  constructor() {
    logger.info('OrderStatusService initialized');
  }

  async updateStatus(
    orderStatusCreate: OrderStatusCreateDto,
    initiator: OrderStatusInitiator = { type: 'system' }
  ): Promise<void> {
    const { orderId, status } = orderStatusCreate;
    logger.info(`Start updating order ${orderId} to status ${status}`);
    await db.transaction(async (trx) => {
      logger.info(`Checking current status for order ${orderId}`);
      const order = await Order.query({ client: trx })
        .where('orderId', orderId)
        .forUpdate()
        .first();
      if (!order) {
        throw new NotFoundException(`Order ${orderId} not found`);
      }
      await this.authorizationService.authorize(order, status, initiator, trx);
      logger.info(`Current status for order ${orderId} is ${order.status}`);
      logger.info(`Validating status transition for order ${orderId}`);
      OrderStatusValidatorService.validateTransition(
        order.status as OrderStatus,
        status,
        order.deliveryMethod
      );
      if (status === OrderStatus.CANCELED) {
        const items = await this.orderService.fetchItemsForStockRestoration(orderId, trx);
        await this.stockService.restoreCanceledOrderStock(items, trx);
      }
      order.status = status;
      await order.save();
      logger.info(`Order ${orderId} successfully updated to status ${status}`);
      await this.orderHistoryService.recordStatus(orderStatusCreate, trx);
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
