import { HttpContext } from '@adonisjs/core/http';
import { inject } from '@adonisjs/core';
import { PreconditionRequiredException } from '#exceptions/domain_exception';
import PaymentService from '#services/payment_service';
import { createPaymentValidator } from '#validators/payments';

@inject()
export default class PaymentsController {
  constructor(private readonly paymentService: PaymentService) {}

  async store({ auth, params, request, response }: HttpContext) {
    const idempotencyKey = request.header('idempotency-key');
    if (!idempotencyKey) {
      throw new PreconditionRequiredException('Idempotency-Key header is required');
    }
    const payload = await request.validateUsing(createPaymentValidator);
    const payment = await this.paymentService.createPayment(
      params.orderId,
      auth.user!.uuid,
      idempotencyKey,
      payload.provider,
      payload.token
    );
    return response.ok(payment);
  }

  async webhook({ params, request, response }: HttpContext) {
    const rawBody = request.raw();
    const signature = request.header('x-payment-signature') ?? '';
    if (!rawBody) {
      throw new PreconditionRequiredException('Payment webhook body is required');
    }
    await this.paymentService.handleWebhook(params.provider, rawBody, signature);
    return response.ok({ received: true });
  }
}
