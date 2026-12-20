import { inject } from '@adonisjs/core';
import type { HttpContext } from '@adonisjs/core/http';
import { PreconditionRequiredException } from '#exceptions/domain_exception';
import ReturnsService from '#services/returns_service';
import RefundService from '#services/refund_service';
import {
  adminRefundValidator,
  confirmManualRefundValidator,
  inspectReturnValidator,
  recordCodPaymentValidator,
} from '#validators/returns';

@inject()
export default class AdminReturnsController {
  constructor(
    private readonly returnsService: ReturnsService,
    private readonly refundService: RefundService
  ) {}

  async index({ params, response }: HttpContext) {
    const returns = await this.returnsService.fetchAdminReturns(params.orderId);
    return response.ok(returns);
  }

  async inspect({ auth, params, request, response }: HttpContext) {
    const payload = await request.validateUsing(inspectReturnValidator);
    const orderReturn = await this.returnsService.inspectReturn(
      params.orderId,
      params.returnId,
      auth.user!.uuid,
      payload.items
    );
    return response.ok(orderReturn);
  }

  async refunds({ params, response }: HttpContext) {
    const refunds = await this.refundService.fetchOrderRefunds(params.orderId);
    return response.ok(refunds);
  }

  async recordCodPayment({ auth, params, request, response }: HttpContext) {
    const payload = await request.validateUsing(recordCodPaymentValidator);
    await this.returnsService.recordCashOnDeliveryPayment(
      params.orderId,
      auth.user!.uuid,
      payload.amount
    );
    return response.noContent();
  }

  async createRefund({ auth, params, request, response }: HttpContext) {
    const idempotencyKey = request.header('idempotency-key');
    if (!idempotencyKey) {
      throw new PreconditionRequiredException('Idempotency-Key header is required');
    }
    const payload = await request.validateUsing(adminRefundValidator);
    const refund = await this.refundService.createAdminRefund(
      params.orderId,
      auth.user!.uuid,
      idempotencyKey,
      payload
    );
    if (!refund) {
      return response.ok({ status: 'manual_review_required' });
    }
    return response.ok(refund);
  }

  async confirmManualRefund({ auth, params, request, response }: HttpContext) {
    await request.validateUsing(confirmManualRefundValidator);
    const refund = await this.refundService.confirmManualRefund(params.refundId, auth.user!.uuid);
    return response.ok(refund);
  }
}
