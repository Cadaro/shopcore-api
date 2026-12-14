import { OrderHistoryDto, OrderStatusInitiator, OrderStatusCreateDto } from '#types/order_status';

export interface OrderStatusBase {
  updateStatus(
    orderStatusCreate: OrderStatusCreateDto,
    initiator?: OrderStatusInitiator
  ): Promise<void>;
  fetchUserOrderStatusHistory(orderId: string, userId: string): Promise<Array<OrderHistoryDto>>;
}
