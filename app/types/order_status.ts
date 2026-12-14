import { OrderStatus } from '#types/enum/order_status';
import { DateTime } from 'luxon';

export type OrderHistoryDto = {
  status: OrderStatus;
  statusDatetime: string;
};

export type OrderStatusCreateDto = {
  orderId: string;
  status: OrderStatus;
  statusDatetime: DateTime;
  isVisibleToCustomer: boolean;
};

// Only trusted application code may select the system initiator.
export type OrderStatusInitiator = { type: 'system' } | { type: 'user'; userId: string };

export type OrderHistorySource = 'shopcore';
