import OrderStatusBaseService from '#services/order_status_base_service';
import { OrderStatus } from '#types/enum/order_status';
import { DateTime } from 'luxon';
import type { OrderHistoryDto } from '#types/order_status';
import type { OrderHoldReason } from '#types/enum/order_hold_reason';

export default class AdminOrderStatusService extends OrderStatusBaseService {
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
