import logger from '@adonisjs/core/services/logger';
import { OrderStatus } from '#types/enum/order_status';
import { OrderStatusValidatorService } from '#services/order_status_validator_service';
import { NotFoundException } from '#exceptions/domain_exception';
import Order from '#models/order';
import OrderHistory from '#models/order_history';
import OrderService from '#services/order_service';
import StockService from '#services/stock_service';
import OrderHistoryService from '#services/order_history_service';
import OrderStatusAuthorizationService from '#services/order_status_authorization_service';
import db from '@adonisjs/lucid/services/db';
import type {
  OrderHistoryDto,
  OrderStatusCreateDto,
  OrderStatusInitiator,
} from '#types/order_status';
import type { TransactionClientContract } from '@adonisjs/lucid/types/database';
import { DomainRuleException } from '#exceptions/domain_exception';
import { OrderHoldReason } from '#types/enum/order_hold_reason';

export default abstract class OrderStatusBaseService {
  private stockService = new StockService();
  private orderService = new OrderService();
  private orderHistoryService = new OrderHistoryService();
  private authorizationService = new OrderStatusAuthorizationService();

  constructor() {
    logger.info(`${new.target.name} initialized`);
  }

  async updateStatus(
    orderStatusCreate: OrderStatusCreateDto,
    initiator: OrderStatusInitiator = { type: 'system' }
  ): Promise<void> {
    await this.updateStatusAndReturnHistory(orderStatusCreate, initiator);
  }

  protected async updateStatusAndReturnHistory(
    orderStatusCreate: OrderStatusCreateDto,
    initiator: OrderStatusInitiator = { type: 'system' }
  ): Promise<OrderHistoryDto> {
    const { orderId, status } = orderStatusCreate;
    logger.info(`Start updating order ${orderId} to status ${status}`);
    return db.transaction(async (trx) => {
      logger.info(`Checking current status for order ${orderId}`);
      const order = await Order.query({ client: trx })
        .where('orderId', orderId)
        .forUpdate()
        .first();
      if (!order) {
        throw new NotFoundException(`Order ${orderId} not found`);
      }
      const history = await this.updateStatusForLockedOrder(
        order,
        orderStatusCreate,
        initiator,
        trx
      );
      return {
        status: history.status,
        statusDatetime: history.statusDatetime.toISO()!,
        ...(history.holdReason ? { holdReason: history.holdReason } : {}),
        ...(history.comment ? { comment: history.comment } : {}),
      };
    });
  }

  protected async authorizeCustomerCancellation(
    order: Order,
    userId: string,
    trx: TransactionClientContract
  ): Promise<void> {
    await this.authorizationService.authorizeCustomerCancellation(order, userId, trx);
  }

  protected async fetchStatusHistory(
    orderId: string,
    options: { userId?: string; includeNonCustomerVisible: boolean }
  ): Promise<Array<OrderHistoryDto>> {
    const orderQuery = Order.query().where('orderId', orderId);
    if (options.userId) {
      orderQuery.where('userId', options.userId);
    }
    if (!(await orderQuery.first())) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }

    const historyQuery = OrderHistory.query().where('orderId', orderId);
    if (!options.includeNonCustomerVisible) {
      historyQuery.andWhere('is_visible_to_customer', true);
    }
    const history = await historyQuery.orderBy('status_datetime', 'asc').orderBy('id', 'asc');
    return history.map((entry) => ({
      status: entry.status,
      statusDatetime: entry.statusDatetime.toISO()!,
      ...(entry.holdReason ? { holdReason: entry.holdReason } : {}),
      ...(entry.comment ? { comment: entry.comment } : {}),
    }));
  }

  protected async updateStatusForLockedOrder(
    order: Order,
    orderStatusCreate: OrderStatusCreateDto,
    initiator: OrderStatusInitiator,
    trx: TransactionClientContract
  ): Promise<OrderHistory> {
    const { orderId, status } = orderStatusCreate;
    if (status === OrderStatus.ON_HOLD) {
      const holdReason = orderStatusCreate.holdReason;
      const comment = orderStatusCreate.comment?.trim();
      if (!holdReason || !Object.values(OrderHoldReason).includes(holdReason)) {
        throw new DomainRuleException('ON_HOLD requires an allowed hold reason', [
          { field: 'holdReason', rule: 'enum', message: 'Allowed hold reason is required' },
        ]);
      }
      if (!comment) {
        throw new DomainRuleException('ON_HOLD requires an explanatory comment', [
          { field: 'comment', rule: 'required', message: 'Comment is required' },
        ]);
      }
      orderStatusCreate.comment = comment;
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
    return this.orderHistoryService.recordStatus(orderStatusCreate, trx, initiator);
  }
}
