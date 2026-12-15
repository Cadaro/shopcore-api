import type { Currency } from '#types/enum/currency_code';
import type { PaymentStatus } from '#types/enum/payment_status';

export type PaymentDto = {
  orderId: string;
  provider: string;
  providerReference: string | null;
  amount: number;
  currency: Currency;
  status: PaymentStatus;
};

export type ProviderPaymentResult = {
  reference: string;
  status: Exclude<PaymentStatus, PaymentStatus.REFUNDED>;
};

export type ProviderRefundResult = {
  reference: string;
  status: PaymentStatus.REFUNDED | PaymentStatus.FAILED;
};

export type PaymentWebhookEvent = {
  eventId: string;
  providerReference: string;
  status: Exclude<PaymentStatus, PaymentStatus.PENDING | PaymentStatus.REFUNDED>;
};
