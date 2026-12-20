import Order from '#models/order';
import {
  OrderCreatedDto,
  OrderCreateRequestDto,
  OrderDataDto,
  OrderSummaryDto,
} from '#types/order';
import db from '@adonisjs/lucid/services/db';
import OrderDataMapper from '#mappers/order/order_data_mapper';
import { OrderServiceBase } from '#types/interfaces/order/order_service_base';
import { DeliveryMethod } from '#types/enum/delivery_method';
import logger from '@adonisjs/core/services/logger';
import {
  DomainRuleException,
  InternalServerException,
  NotFoundException,
} from '#exceptions/domain_exception';
import StockService from '#services/stock_service';
import OrderHistoryService from '#services/order_history_service';
import { DateTime } from 'luxon';
import { PaginationQuery } from '#types/pagination';
import PaginationDataMapper from '#mappers/pagination_data_mapper';
import paginationConfig from '#config/pagination';
import { orderSortColumns } from '#common/pagination';
import OrderDetail from '#models/order_detail';
import type { CanceledOrderStockItem } from '#types/stock';
import type { TransactionClientContract } from '@adonisjs/lucid/types/database';
import Stock from '#models/stock';
import DeliveryOptionService from '#services/delivery_option_service';

export default class OrderService implements OrderServiceBase {
  private orderDataMapper = new OrderDataMapper();
  private paginationDataMapper = new PaginationDataMapper();
  private stockService = new StockService();
  private orderHistoryService = new OrderHistoryService();
  private deliveryOptionService = new DeliveryOptionService();

  async fetchItemsForStockRestoration(
    orderId: string,
    trx: TransactionClientContract
  ): Promise<CanceledOrderStockItem[]> {
    const details = await OrderDetail.query({ client: trx }).where('order_id', orderId);
    if (details.length === 0) {
      throw new DomainRuleException(`Order ${orderId} has no order details`);
    }
    return details.map((detail) => ({
      orderDetailId: detail.id,
      itemId: detail.itemId,
      qty: detail.qty,
    }));
  }

  async fetchUserOrderList(userId: string): Promise<Array<OrderSummaryDto>> {
    const userOrderList = await Order.findManyBy({ userId });
    const userOrderSkus = await Promise.all(
      userOrderList.map(async (order) => {
        await order.load('details');
        return order;
      })
    );
    const userOrderListMapped: Array<OrderSummaryDto> =
      this.orderDataMapper.mapOrderModelToOrderSummaryType(userOrderSkus);
    return userOrderListMapped;
  }

  async fetchUserOrderPage(userId: string, pagination: PaginationQuery) {
    const page = pagination.page ?? paginationConfig.defaultPage;
    const perPage = pagination.perPage ?? paginationConfig.defaultPerPage;
    const [sortField, sortDirection] = (pagination.sort ?? 'createdAt:desc').split(':');
    const sortColumn = orderSortColumns[sortField];
    if (!sortColumn || (sortDirection !== 'asc' && sortDirection !== 'desc')) {
      throw new DomainRuleException('Invalid order pagination sort', [
        { field: 'sort', rule: 'enum', message: 'Invalid sort field or direction' },
      ]);
    }

    const paginator = await Order.query()
      .where('user_id', userId)
      .orderBy(sortColumn, sortDirection)
      .orderBy('id', 'asc')
      .preload('details')
      .paginate(page, perPage);
    const summaries = this.orderDataMapper.mapOrderModelToOrderSummaryType(paginator.all());
    const meta = paginator.getMeta();
    return this.paginationDataMapper.map(summaries, meta.currentPage, meta.perPage, meta.total);
  }

  async createOrder(orderCreate: OrderCreateRequestDto, userId: string): Promise<OrderCreatedDto> {
    logger.info(`Received request to create order for user ${userId}`);
    const firstItem = orderCreate.items[0];
    if (!firstItem) {
      throw new DomainRuleException('Order must contain at least one item', [
        { field: 'items', rule: 'minLength', message: 'Order must contain at least one item' },
      ]);
    }
    const result = await db.transaction(async (trx) => {
      const selected = await this.deliveryOptionService.resolveSelection(
        orderCreate.delivery,
        firstItem.currency,
        trx
      );
      const resolvedOrder = { ...orderCreate, delivery: selected.delivery };
      logger.info('Mapping order create request to order model');
      logger.info(`Order create request: ${JSON.stringify(orderCreate)}`);
      const mappedOrder =
        this.orderDataMapper.mapOrderCreateRequestTypeToOrderWithDetailsModel(resolvedOrder);
      logger.info(`Mapped orderHeadWithDetails for order ${mappedOrder.orderHead.orderId}`);

      await this.stockService.updateStock(orderCreate.items, trx);
      const stocks = await Stock.query({ client: trx })
        .whereIn(
          'itemId',
          orderCreate.items.map((item) => item.itemId)
        )
        .forUpdate();
      const skuByItemId = new Map(stocks.map((stock) => [stock.itemId, stock.sku]));
      const orderDetails = mappedOrder.details.map((detail) => {
        const sku = skuByItemId.get(detail.itemId);
        if (!sku) {
          throw new NotFoundException(`Stock for item ${detail.itemId} not found`);
        }
        return { ...detail, sku };
      });
      const savedOrderHead = await Order.create(
        {
          ...mappedOrder.orderHead,
          userId,
          deliveryOptionId: selected.optionId,
          cheapestDeliveryPrice: selected.cheapestDeliveryPrice,
        },
        { client: trx }
      );
      const savedOrderSku = await savedOrderHead
        .related('details')
        .createMany(orderDetails, { client: trx });

      let savedDeliveryAddress;
      if (selected.delivery.method === DeliveryMethod.HOME_DELIVERY) {
        logger.info(
          `Creating delivery address for order ${savedOrderHead.orderId} and delivery method HOME_DELIVERY`
        );
        const mappedOrderDeliveryAddress =
          this.orderDataMapper.mapOrderCreateRequestTypeToDeliveryAddressModel(
            orderCreate.delivery.address!
          );
        savedDeliveryAddress = await savedOrderHead
          .related('deliveryAddress')
          .create(mappedOrderDeliveryAddress, { client: trx });
      }

      if (
        !savedOrderHead ||
        !savedOrderSku ||
        (selected.delivery.method === DeliveryMethod.HOME_DELIVERY && !savedDeliveryAddress)
      ) {
        throw new InternalServerException(
          `Could not create new order ${mappedOrder.orderHead.orderId}`
        );
      }
      logger.info(`Successfully created order ${savedOrderHead.orderId}`);
      await this.orderHistoryService.recordInitialStatus(
        {
          orderId: savedOrderHead.orderId,
          status: mappedOrder.orderHead.status,
          statusDatetime: DateTime.now(),
          isVisibleToCustomer: true,
        },
        trx
      );
      return { orderId: savedOrderHead.orderId, details: savedOrderSku };
    });

    const order: OrderCreatedDto = { orderId: result.orderId, details: result.details };
    return order;
  }

  async fetchUserSingleOrder(orderId: string, userId: string): Promise<OrderDataDto> {
    const order = await Order.findBy({ orderId, userId });
    if (!order) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }
    await order.load('details');
    if (order.deliveryMethod === DeliveryMethod.HOME_DELIVERY) {
      await order.load('deliveryAddress');
    }
    const orderData: OrderDataDto = this.orderDataMapper.mapOrderModelToOrderDataType(order);
    return orderData;
  }
}
