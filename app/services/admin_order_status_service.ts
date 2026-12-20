import OrderStatusBaseService from '#services/order_status_base_service';
import { OrderStatus } from '#types/enum/order_status';
import { DateTime } from 'luxon';
import type { OrderHistoryDto } from '#types/order_status';
import type { OrderHoldReason } from '#types/enum/order_hold_reason';
import { inject } from '@adonisjs/core';
import RefundService from '#services/refund_service';

@inject()
export default class AdminOrderStatusService extends OrderStatusBaseService {
  constructor(private readonly refundService: RefundService) {
    super();
  }

  async fetchAdminOrderStatusHistory(orderId: string): Promise<Array<OrderHistoryDto>> {
    return this.fetchStatusHistory(orderId, { includeNonCustomerVisible: true });
  }

  async cancelOrder(orderId: string, userId: string): Promise<void> {
    await this.updateStatus(
      {
        orderId,
        status: OrderStatus.CANCELED,
        statusDatetime: DateTime.utc(),
        isVisibleToCustomer: true,
      },
      { type: 'user', userId }
    );
    await this.refundService.refundPaidOrderCancellation(orderId, userId);
  }

  async updateOrderStatus(
    orderId: string,
    status: OrderStatus,
    userId: string,
    holdReason?: OrderHoldReason,
    comment?: string
  ): Promise<OrderHistoryDto> {
    return this.updateStatusAndReturnHistory(
      {
        orderId,
        status,
        statusDatetime: DateTime.utc(),
        isVisibleToCustomer: true,
        holdReason,
        comment,
      },
      { type: 'user', userId }
    );
  }
}
