import type { ReturnStatus } from '#types/enum/return_status';
import type { RefundStatus } from '#types/enum/refund_status';
import type { Currency } from '#types/enum/currency_code';
import type { RefundReason } from '#types/enum/refund_reason';

export type ReturnItemInput = {
  sku: string;
  quantity: number;
};

export type ReturnInspectionInput = {
  sku: string;
  acceptedQuantity: number;
  rejectedQuantity: number;
};

export type ReturnItemDto = {
  sku: string;
  itemId: string;
  submittedQuantity: number;
  acceptedQuantity: number;
  rejectedQuantity: number;
};

export type ReturnDto = {
  returnId: string;
  orderId: string;
  status: ReturnStatus;
  items: ReturnItemDto[];
  createdAt: string;
  processedAt: string | null;
};

export type RefundDto = {
  refundId: string;
  orderId: string;
  returnId: string | null;
  amount: number;
  itemAmount: number;
  deliveryAmount: number;
  currency: Currency;
  status: RefundStatus;
  customerContactRequired: boolean;
  provider: string;
  reason: RefundReason;
  createdAt: string;
};

export type AdminRefundRequestDto = {
  reason: RefundReason;
  amount?: number;
  customerWithdrew?: boolean;
};
