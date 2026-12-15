import type { Currency } from '#types/enum/currency_code';
import type {
  PaymentWebhookEvent,
  ProviderPaymentResult,
  ProviderRefundResult,
} from '#types/payment';

export abstract class PaymentProvider {
  abstract readonly name: string;

  abstract createPayment(input: {
    amount: number;
    currency: Currency;
    idempotencyKey: string;
    paymentMethodData: Record<string, unknown>;
  }): Promise<ProviderPaymentResult>;

  abstract capture(reference: string, amount: number): Promise<ProviderPaymentResult>;

  abstract refund(reference: string, amount: number): Promise<ProviderRefundResult>;

  abstract handleWebhook(rawBody: string, signature: string): Promise<PaymentWebhookEvent>;
}
