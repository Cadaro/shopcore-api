import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { UnauthorizedException, DomainRuleException } from '#exceptions/domain_exception';
import type {
  PaymentWebhookEvent,
  ProviderPaymentResult,
  ProviderRefundResult,
} from '#types/payment';
import { PaymentProvider } from '#types/contracts/payment_provider';
import type { Currency } from '#types/enum/currency_code';
import { PaymentStatus } from '#types/enum/payment_status';

function isPaymentWebhookEvent(payload: unknown): payload is PaymentWebhookEvent {
  if (!payload || typeof payload !== 'object') {
    return false;
  }
  if (!('eventId' in payload) || !('providerReference' in payload) || !('status' in payload)) {
    return false;
  }

  const { eventId, providerReference, status } = payload;
  const hasValidEventId =
    typeof eventId === 'string' && eventId.length > 0 && eventId.length <= 255;
  const hasValidProviderReference =
    typeof providerReference === 'string' &&
    providerReference.length > 0 &&
    providerReference.length <= 255;
  const hasValidStatus =
    status === PaymentStatus.SUCCEEDED ||
    status === PaymentStatus.DECLINED ||
    status === PaymentStatus.FAILED;

  return hasValidEventId && hasValidProviderReference && hasValidStatus;
}

export default class EmulatedProvider extends PaymentProvider {
  readonly name = 'emulated';

  constructor(private readonly webhookSecret: string) {
    super();
  }

  async createPayment(input: {
    amount: number;
    currency: Currency;
    idempotencyKey: string;
    paymentMethodData: Record<string, unknown>;
  }): Promise<ProviderPaymentResult> {
    const reference = `emulated_${createHash('sha256')
      .update(input.idempotencyKey)
      .digest('hex')
      .slice(0, 32)}`;
    return {
      reference,
      status:
        input.paymentMethodData.token === 'success'
          ? PaymentStatus.SUCCEEDED
          : PaymentStatus.DECLINED,
    };
  }

  async capture(reference: string, _amount: number): Promise<ProviderPaymentResult> {
    return { reference, status: PaymentStatus.SUCCEEDED };
  }

  async refund(reference: string, _amount: number): Promise<ProviderRefundResult> {
    return { reference, status: PaymentStatus.REFUNDED };
  }

  async handleWebhook(rawBody: string, signature: string): Promise<PaymentWebhookEvent> {
    const suppliedSignature = signature.startsWith('sha256=')
      ? signature.slice('sha256='.length)
      : signature;
    const expectedSignature = createHmac('sha256', this.webhookSecret)
      .update(rawBody)
      .digest('hex');
    const supplied = Buffer.from(suppliedSignature, 'hex');
    const expected = Buffer.from(expectedSignature, 'hex');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
      throw new UnauthorizedException('Invalid payment webhook signature');
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      throw new DomainRuleException('Invalid payment webhook payload');
    }
    if (!isPaymentWebhookEvent(payload)) {
      throw new DomainRuleException('Invalid payment webhook payload');
    }
    return payload;
  }
}
