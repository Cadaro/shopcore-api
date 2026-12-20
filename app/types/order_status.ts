import { OrderStatus } from '#types/enum/order_status';
import { DateTime } from 'luxon';
import type { OrderHoldReason } from '#types/enum/order_hold_reason';

export type OrderHistoryDto = {
  status: OrderStatus;
  statusDatetime: string;
  holdReason?: OrderHoldReason;
  comment?: string;
};

export type OrderStatusCreateDto = {
  orderId: string;
  status: OrderStatus;
  statusDatetime: DateTime;
  isVisibleToCustomer: boolean;
  holdReason?: OrderHoldReason;
  comment?: string;
};

// Only trusted application code may select the system initiator.
export type OrderStatusInitiator = { type: 'system' } | { type: 'user'; userId: string };

export type OrderHistorySource = 'shopcore';
