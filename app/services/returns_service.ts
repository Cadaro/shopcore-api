import { randomUUID } from 'node:crypto';
import { inject } from '@adonisjs/core';
import db from '@adonisjs/lucid/services/db';
import { DateTime } from 'luxon';
import {
  ConflictException,
  DomainRuleException,
  NotFoundException,
} from '#exceptions/domain_exception';
import Order from '#models/order';
import OrderDetail from '#models/order_detail';
import OrderReturn from '#models/order_return';
import OrderReturnItem from '#models/order_return_item';
import PaymentService from '#services/payment_service';
import RefundService from '#services/refund_service';
import { OrderStatus } from '#types/enum/order_status';
import { ReturnStatus } from '#types/enum/return_status';
import type { ReturnDto, ReturnInspectionInput, ReturnItemInput } from '#types/returns';

@inject()
export default class ReturnsService {
  constructor(
    private readonly paymentService: PaymentService,
    private readonly refundService: RefundService
  ) {}

  async createCustomerReturn(
    orderId: string,
    customerId: string,
    idempotencyKey: string,
    items: ReturnItemInput[]
  ): Promise<ReturnDto> {
    this.validateIdempotencyKey(idempotencyKey);
    const orderReturn = await db.transaction(async (trx) => {
      const order = await Order.query({ client: trx })
        .where('orderId', orderId)
        .where('userId', customerId)
        .forUpdate()
        .first();
      if (!order) {
        throw new NotFoundException(`Order ${orderId} not found`);
      }
      if (order.status !== OrderStatus.DELIVERED) {
        throw new DomainRuleException('Returns can only be requested for delivered orders');
      }

      const existing = await OrderReturn.query({ client: trx })
        .where('orderId', orderId)
        .where('idempotencyKey', idempotencyKey)
        .first();
      if (existing) {
        await existing.load('items', (query) => query.useTransaction(trx));
        const existingItems = existing.items
          .map((item) => `${item.sku}:${item.submittedQty}`)
          .sort();
        const requestedItems = items.map((item) => `${item.sku}:${item.quantity}`).sort();
        if (
          existing.createdBy !== customerId ||
          JSON.stringify(existingItems) !== JSON.stringify(requestedItems)
        ) {
          throw new ConflictException('Idempotency-Key was already used for a different return');
        }
        return existing;
      }

      const details = await OrderDetail.query({ client: trx }).where('orderId', orderId);
      const detailBySku = new Map(details.map((detail) => [detail.sku, detail]));
      for (const item of items) {
        const detail = detailBySku.get(item.sku);
        if (!detail) {
          throw new DomainRuleException(`SKU ${item.sku} is not part of order ${orderId}`);
        }
        const previousRequests = await OrderReturnItem.query({ client: trx }).where(
          'orderDetailId',
          detail.id
        );
        const submittedBefore = previousRequests.reduce(
          (total, previous) => total + previous.submittedQty,
          0
        );
        if (submittedBefore + item.quantity > detail.qty) {
          throw new DomainRuleException(
            `Submitted return quantity for SKU ${item.sku} exceeds the purchased quantity`
          );
        }
      }

      const created = await OrderReturn.create(
        {
          returnId: randomUUID(),
          orderId,
          idempotencyKey,
          createdBy: customerId,
          updatedBy: null,
          status: ReturnStatus.REQUESTED,
          processedAt: null,
        },
        { client: trx }
      );
      await OrderReturnItem.createMany(
        items.map((item) => {
          const detail = detailBySku.get(item.sku)!;
          return {
            returnId: created.returnId,
            orderId,
            orderDetailId: detail.id,
            itemId: detail.itemId,
            sku: detail.sku,
            submittedQty: item.quantity,
            acceptedQty: 0,
            rejectedQty: 0,
          };
        }),
        { client: trx }
      );
      await created.load('items', (query) => query.useTransaction(trx));
      return created;
    });

    return this.toReturnDto(orderReturn);
  }

  async fetchCustomerReturns(orderId: string, customerId: string): Promise<ReturnDto[]> {
    const order = await Order.query().where('orderId', orderId).where('userId', customerId).first();
    if (!order) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }
    const returns = await OrderReturn.query()
      .where('orderId', orderId)
      .orderBy('createdAt', 'desc');
    return Promise.all(
      returns.map(async (orderReturn) => {
        await orderReturn.load('items');
        return this.toReturnDto(orderReturn);
      })
    );
  }

  async fetchAdminReturns(orderId: string): Promise<ReturnDto[]> {
    if (!(await Order.findBy('orderId', orderId))) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }
    const returns = await OrderReturn.query()
      .where('orderId', orderId)
      .orderBy('createdAt', 'desc');
    return Promise.all(
      returns.map(async (orderReturn) => {
        await orderReturn.load('items');
        return this.toReturnDto(orderReturn);
      })
    );
  }

  async inspectReturn(
    orderId: string,
    returnId: string,
    staffId: string,
    decisions: ReturnInspectionInput[]
  ): Promise<ReturnDto> {
    let refundId: string | null = null;
    const orderReturn = await db.transaction(async (trx) => {
      const order = await Order.query({ client: trx })
        .where('orderId', orderId)
        .forUpdate()
        .first();
      if (!order) {
        throw new NotFoundException(`Order ${orderId} not found`);
      }
      const requestedReturn = await OrderReturn.query({ client: trx })
        .where('returnId', returnId)
        .where('orderId', orderId)
        .forUpdate()
        .first();
      if (!requestedReturn) {
        throw new NotFoundException(`Return ${returnId} not found`);
      }
      if (requestedReturn.status !== ReturnStatus.REQUESTED) {
        throw new ConflictException('Return has already been inspected');
      }

      const returnItems = await OrderReturnItem.query({ client: trx })
        .where('returnId', returnId)
        .forUpdate();
      if (returnItems.length !== decisions.length) {
        throw new DomainRuleException('Inspection must include every requested item');
      }
      const decisionBySku = new Map(decisions.map((decision) => [decision.sku, decision]));
      let acceptedCount = 0;
      for (const item of returnItems) {
        const decision = decisionBySku.get(item.sku);
        if (!decision) {
          throw new DomainRuleException(`Inspection is missing SKU ${item.sku}`);
        }
        if (
          decision.acceptedQuantity + decision.rejectedQuantity !== item.submittedQty ||
          decision.acceptedQuantity < 0 ||
          decision.rejectedQuantity < 0
        ) {
          throw new DomainRuleException(
            `Accepted and rejected quantities must account for all submitted units of ${item.sku}`
          );
        }
        item.acceptedQty = decision.acceptedQuantity;
        item.rejectedQty = decision.rejectedQuantity;
        acceptedCount += decision.acceptedQuantity;
        await item.save();
      }
      requestedReturn.updatedBy = staffId;
      requestedReturn.processedAt = DateTime.utc();
      requestedReturn.status = acceptedCount > 0 ? ReturnStatus.APPROVED : ReturnStatus.REJECTED;
      await requestedReturn.save();

      if (acceptedCount > 0) {
        const refund = await this.refundService.createReturnRefund(
          order,
          requestedReturn,
          returnItems,
          staffId,
          trx
        );
        refundId = refund?.refundId ?? null;
      }
      await requestedReturn.load('items', (query) => query.useTransaction(trx));
      return requestedReturn;
    });

    if (refundId) {
      await this.refundService.processProviderRefund(refundId);
    }
    return this.toReturnDto(orderReturn);
  }

  async recordCashOnDeliveryPayment(
    orderId: string,
    staffId: string,
    amount: number
  ): Promise<void> {
    await this.paymentService.recordCashOnDeliveryPayment(orderId, staffId, amount);
    await this.refundService.createApprovedReturnRefunds(orderId, staffId);
  }

  private toReturnDto(orderReturn: OrderReturn): ReturnDto {
    return {
      returnId: orderReturn.returnId,
      orderId: orderReturn.orderId,
      status: orderReturn.status,
      items: orderReturn.items.map((item) => ({
        sku: item.sku,
        itemId: item.itemId,
        submittedQuantity: item.submittedQty,
        acceptedQuantity: item.acceptedQty,
        rejectedQuantity: item.rejectedQty,
      })),
      createdAt: orderReturn.createdAt.toISO()!,
      processedAt: orderReturn.processedAt?.toISO() ?? null,
    };
  }

  private validateIdempotencyKey(idempotencyKey: string): void {
    if (!idempotencyKey.trim() || idempotencyKey.length > 255) {
      throw new DomainRuleException('Idempotency-Key must contain 1 to 255 characters');
    }
  }
}
