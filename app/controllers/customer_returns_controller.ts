import { inject } from '@adonisjs/core';
import type { HttpContext } from '@adonisjs/core/http';
import { PreconditionRequiredException } from '#exceptions/domain_exception';
import ReturnsService from '#services/returns_service';
import { createReturnValidator } from '#validators/returns';

@inject()
export default class CustomerReturnsController {
  constructor(private readonly returnsService: ReturnsService) {}

  async index({ auth, params, response }: HttpContext) {
    const returns = await this.returnsService.fetchCustomerReturns(params.orderId, auth.user!.uuid);
    return response.ok(returns);
  }

  async store({ auth, params, request, response }: HttpContext) {
    const idempotencyKey = request.header('idempotency-key');
    if (!idempotencyKey) {
      throw new PreconditionRequiredException('Idempotency-Key header is required');
    }
    const payload = await request.validateUsing(createReturnValidator);
    const orderReturn = await this.returnsService.createCustomerReturn(
      params.orderId,
      auth.user!.uuid,
      idempotencyKey,
      payload.items
    );
    return response.created(orderReturn);
  }
}
