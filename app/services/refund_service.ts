import { createHash, randomUUID } from 'node:crypto';
import { inject } from '@adonisjs/core';
import db from '@adonisjs/lucid/services/db';
import type { TransactionClientContract } from '@adonisjs/lucid/types/database';
import { DateTime } from 'luxon';
import { fromMinor, toMinor } from '#common/money';
import {
  ConflictException,
  DomainRuleException,
  NotFoundException,
} from '#exceptions/domain_exception';
import Order from '#models/order';
import OrderDetail from '#models/order_detail';
import OrderReturn from '#models/order_return';
import Payment from '#models/payment';
import Refund from '#models/refund';
import OrderReturnItem from '#models/order_return_item';
import PaymentProviderRegistry from '#services/payment_providers/payment_provider_registry';
import { OrderStatus } from '#types/enum/order_status';
import { PaymentStatus } from '#types/enum/payment_status';
import { RefundReason } from '#types/enum/refund_reason';
import { RefundStatus } from '#types/enum/refund_status';
import { ReturnStatus } from '#types/enum/return_status';
import type { AdminRefundRequestDto, RefundDto } from '#types/returns';

type RefundDraft = {
  orderId: string;
  payment: Payment;
  returnId: string | null;
  idempotencyKey: string;
  reason: RefundReason;
  amountMinor: bigint;
  itemAmountMinor: bigint;
  deliveryAmountMinor: bigint;
  staffId: string;
};

@inject()
export default class RefundService {
  constructor(private readonly providers: PaymentProviderRegistry) {}

  async refundPaidOrderCancellation(orderId: string, staffId: string): Promise<void> {
    const refundId = await db.transaction(async (trx) => {
      const order = await Order.query({ client: trx })
        .where('orderId', orderId)
        .forUpdate()
        .first();
      if (!order || order.status !== OrderStatus.CANCELED) {
        return null;
      }

      const payment = await Payment.query({ client: trx })
        .where('orderId', orderId)
        .whereIn('status', [PaymentStatus.SUCCEEDED, PaymentStatus.REFUNDED])
        .forUpdate()
        .first();
      if (!payment || payment.provider === 'cash_on_delivery') {
        return null;
      }

      const idempotencyKey = `order-cancellation:${orderId}`;
      const existing = await Refund.query({ client: trx })
        .where('orderId', orderId)
        .where('idempotencyKey', idempotencyKey)
        .first();
      if (existing) {
        return existing.refundId;
      }

      const amountMinor = await this.availableAmount(payment.id, payment.amount, trx);
      if (amountMinor <= 0n) {
        return null;
      }
      const deliveryAmountMinor =
        toMinor(order.deliveryPrice) < amountMinor ? toMinor(order.deliveryPrice) : amountMinor;
      const refund = await this.createRefundRecord(trx, {
        orderId,
        payment,
        returnId: null,
        idempotencyKey,
        reason: RefundReason.ORDER_CANCELLATION,
        amountMinor,
        itemAmountMinor: amountMinor - deliveryAmountMinor,
        deliveryAmountMinor,
        staffId,
      });
      return refund.refundId;
    });

    if (refundId) {
      await this.processProviderRefund(refundId);
    }
  }

  async createAdminRefund(
    orderId: string,
    staffId: string,
    clientIdempotencyKey: string,
    input: AdminRefundRequestDto
  ): Promise<RefundDto | null> {
    this.validateIdempotencyKey(clientIdempotencyKey);
    const refund = await db.transaction(async (trx) => {
      const order = await Order.query({ client: trx })
        .where('orderId', orderId)
        .forUpdate()
        .first();
      if (!order) {
        throw new NotFoundException(`Order ${orderId} not found`);
      }
      if (order.status !== OrderStatus.RETURN_TO_SENDER) {
        throw new DomainRuleException(
          'Staff refunds are only supported for RETURN_TO_SENDER orders'
        );
      }

      const manualAmount = input.amount;
      if (input.reason === RefundReason.RETURN_TO_SENDER) {
        if (input.customerWithdrew === undefined || input.amount !== undefined) {
          throw new DomainRuleException(
            'Return-to-sender refunds require customerWithdrew and do not accept an amount'
          );
        }
      } else if (
        input.reason !== RefundReason.MANUAL_REVIEW ||
        input.amount === undefined ||
        input.customerWithdrew !== undefined
      ) {
        throw new DomainRuleException(
          'Staff refunds require RETURN_TO_SENDER with customerWithdrew or MANUAL_REVIEW with an amount'
        );
      }

      const idempotencyKey =
        input.reason === RefundReason.RETURN_TO_SENDER
          ? `return-to-sender:${orderId}`
          : `manual:${createHash('sha256').update(clientIdempotencyKey).digest('hex')}`;
      const existing = await Refund.query({ client: trx })
        .where('orderId', orderId)
        .where('idempotencyKey', idempotencyKey)
        .first();
      if (existing) {
        if (
          input.reason === RefundReason.MANUAL_REVIEW &&
          (manualAmount === undefined ||
            BigInt(existing.amount) !== this.toRefundAmountMinor(manualAmount))
        ) {
          throw new ConflictException('Idempotency-Key was already used for a different refund');
        }
        return existing;
      }

      const payment = await Payment.query({ client: trx })
        .where('orderId', orderId)
        .whereIn('status', [PaymentStatus.SUCCEEDED, PaymentStatus.REFUNDED])
        .forUpdate()
        .first();
      if (!payment) {
        throw new DomainRuleException(
          'Only an order with a recorded successful payment is refundable'
        );
      }

      if (input.reason === RefundReason.RETURN_TO_SENDER && !input.customerWithdrew) {
        return null;
      }

      if (input.reason === RefundReason.MANUAL_REVIEW) {
        if (manualAmount === undefined) {
          throw new DomainRuleException('Manual-review refunds require an amount');
        }
        const amountMinor = this.toRefundAmountMinor(manualAmount);
        return this.createRefundRecord(trx, {
          orderId,
          payment,
          returnId: null,
          idempotencyKey,
          reason: input.reason,
          amountMinor,
          itemAmountMinor: amountMinor,
          deliveryAmountMinor: 0n,
          staffId,
        });
      }

      const details = await OrderDetail.query({ client: trx }).where('orderId', orderId);
      const itemAmountMinor = details.reduce(
        (sum, detail) => sum + toMinor(detail.itemPrice) * BigInt(detail.qty),
        0n
      );
      const existingRefunds = await this.activeRefunds(payment.id, trx);
      const availableAmount = BigInt(payment.amount) - this.sumRefundAmounts(existingRefunds);
      const hasDeliveryRefund = existingRefunds.some(
        (existingRefund) => BigInt(existingRefund.deliveryAmount) > 0n
      );
      const intendedDeliveryAmount = hasDeliveryRefund ? 0n : toMinor(order.cheapestDeliveryPrice);
      const intendedAmount = itemAmountMinor + intendedDeliveryAmount;
      const amountMinor = intendedAmount < availableAmount ? intendedAmount : availableAmount;
      if (amountMinor <= 0n) {
        throw new DomainRuleException('No paid amount remains available to refund');
      }
      const deliveryAmountMinor =
        intendedDeliveryAmount < amountMinor ? intendedDeliveryAmount : amountMinor;

      return this.createRefundRecord(trx, {
        orderId,
        payment,
        returnId: null,
        idempotencyKey,
        reason: RefundReason.RETURN_TO_SENDER,
        amountMinor,
        itemAmountMinor: amountMinor - deliveryAmountMinor,
        deliveryAmountMinor,
        staffId,
      });
    });

    if (!refund) {
      return null;
    }
    if (refund.status === RefundStatus.PENDING) {
      await this.processProviderRefund(refund.refundId);
    }
    const reloadedRefund = await Refund.findBy('refundId', refund.refundId);
    return this.toDto(reloadedRefund ?? refund);
  }

  async createReturnRefund(
    order: Order,
    orderReturn: OrderReturn,
    returnItems: OrderReturnItem[],
    staffId: string,
    trx: TransactionClientContract
  ): Promise<Refund | null> {
    const idempotencyKey = `return:${orderReturn.returnId}`;
    const existing = await Refund.query({ client: trx })
      .where('orderId', order.orderId)
      .where('idempotencyKey', idempotencyKey)
      .first();
    if (existing) {
      return existing;
    }

    const payment = await Payment.query({ client: trx })
      .where('orderId', order.orderId)
      .whereIn('status', [PaymentStatus.SUCCEEDED, PaymentStatus.REFUNDED])
      .forUpdate()
      .first();
    if (!payment) {
      return null;
    }

    const details = await OrderDetail.query({ client: trx }).where('orderId', order.orderId);
    const detailById = new Map(details.map((detail) => [detail.id, detail]));
    const itemAmountMinor = returnItems.reduce((sum, item) => {
      const detail = detailById.get(item.orderDetailId);
      if (!detail) {
        throw new NotFoundException(`Order detail ${item.orderDetailId} not found`);
      }
      return sum + toMinor(detail.itemPrice) * BigInt(item.acceptedQty);
    }, 0n);
    const allReturnItems = await OrderReturnItem.query({ client: trx }).where(
      'orderId',
      order.orderId
    );
    const acceptedTotal = allReturnItems.reduce((sum, item) => sum + item.acceptedQty, 0);
    const purchasedTotal = details.reduce((sum, detail) => sum + detail.qty, 0);
    const existingRefunds = await this.activeRefunds(payment.id, trx);
    const availableAmount = BigInt(payment.amount) - this.sumRefundAmounts(existingRefunds);
    const hasDeliveryRefund = existingRefunds.some((refund) => BigInt(refund.deliveryAmount) > 0n);
    let deliveryAmountMinor =
      acceptedTotal === purchasedTotal && !hasDeliveryRefund
        ? toMinor(order.cheapestDeliveryPrice)
        : 0n;
    if (itemAmountMinor + deliveryAmountMinor > availableAmount) {
      deliveryAmountMinor = 0n;
    }
    const amountMinor = itemAmountMinor + deliveryAmountMinor;
    if (amountMinor <= 0n || amountMinor > availableAmount) {
      return null;
    }

    return this.createRefundRecord(trx, {
      orderId: order.orderId,
      payment,
      returnId: orderReturn.returnId,
      idempotencyKey,
      reason: RefundReason.CUSTOMER_RETURN,
      amountMinor,
      itemAmountMinor,
      deliveryAmountMinor,
      staffId,
    });
  }

  async createApprovedReturnRefunds(orderId: string, staffId: string): Promise<void> {
    const refundIds = await db.transaction(async (trx) => {
      const order = await Order.query({ client: trx })
        .where('orderId', orderId)
        .forUpdate()
        .first();
      if (!order) {
        throw new NotFoundException(`Order ${orderId} not found`);
      }
      const approvedReturns = await OrderReturn.query({ client: trx })
        .where('orderId', orderId)
        .where('status', ReturnStatus.APPROVED)
        .forUpdate();
      const pendingRefundIds: string[] = [];
      for (const orderReturn of approvedReturns) {
        const returnItems = await OrderReturnItem.query({ client: trx })
          .where('returnId', orderReturn.returnId)
          .forUpdate();
        const refund = await this.createReturnRefund(order, orderReturn, returnItems, staffId, trx);
        if (refund?.status === RefundStatus.PENDING) {
          pendingRefundIds.push(refund.refundId);
        }
      }
      return pendingRefundIds;
    });

    for (const refundId of refundIds) {
      await this.processProviderRefund(refundId);
    }
  }

  async processProviderRefund(refundId: string): Promise<void> {
    const reservation = await db.transaction(async (trx) => {
      const refund = await Refund.query({ client: trx })
        .where('refundId', refundId)
        .forUpdate()
        .firstOrFail();
      if (refund.status !== RefundStatus.PENDING || refund.paymentId === null) {
        return null;
      }
      const payment = await Payment.query({ client: trx })
        .where('id', refund.paymentId)
        .forUpdate()
        .firstOrFail();
      refund.status = RefundStatus.PROCESSING;
      await refund.save();
      return { refund, payment };
    });

    if (!reservation) {
      return;
    }

    try {
      if (!reservation.payment.providerReference) {
        throw new DomainRuleException('Payment has no provider reference and cannot be refunded');
      }
      const result = await this.providers
        .get(reservation.payment.provider)
        .refund(reservation.payment.providerReference, Number(reservation.refund.amount));
      await db.transaction(async (trx) => {
        const refund = await Refund.query({ client: trx })
          .where('refundId', refundId)
          .forUpdate()
          .firstOrFail();
        refund.providerReference = result.reference;
        refund.status =
          result.status === PaymentStatus.FAILED
            ? RefundStatus.FAILED
            : refund.provider === 'emulated'
              ? RefundStatus.SIMULATED
              : RefundStatus.SUCCEEDED;
        await refund.save();

        if (refund.status === RefundStatus.SUCCEEDED) {
          await this.updateFullyRefundedPayment(reservation.payment.id, trx);
          await this.markReturnRefunded(refund, trx);
        }
      });
    } catch (error) {
      await db.transaction(async (trx) => {
        const refund = await Refund.query({ client: trx })
          .where('refundId', refundId)
          .forUpdate()
          .firstOrFail();
        refund.status = RefundStatus.UNKNOWN;
        await refund.save();
      });
      throw error;
    }
  }

  async confirmManualRefund(refundId: string, staffId: string): Promise<RefundDto> {
    const refund = await db.transaction(async (trx) => {
      const currentRefund = await Refund.query({ client: trx })
        .where('refundId', refundId)
        .forUpdate()
        .first();
      if (!currentRefund) {
        throw new NotFoundException(`Refund ${refundId} not found`);
      }
      if (currentRefund.status !== RefundStatus.MANUAL_PENDING) {
        throw new ConflictException('Refund is not awaiting manual payment confirmation');
      }
      currentRefund.status = RefundStatus.MANUAL_SUCCEEDED;
      currentRefund.customerContactRequired = false;
      currentRefund.updatedBy = staffId;
      currentRefund.confirmedAt = DateTime.utc();
      await currentRefund.save();
      if (currentRefund.paymentId) {
        await this.updateFullyRefundedPayment(currentRefund.paymentId, trx);
      }
      await this.markReturnRefunded(currentRefund, trx);
      return currentRefund;
    });
    return this.toDto(refund);
  }

  async fetchOrderRefunds(orderId: string): Promise<RefundDto[]> {
    if (!(await Order.findBy('orderId', orderId))) {
      throw new NotFoundException(`Order ${orderId} not found`);
    }
    const refunds = await Refund.query().where('orderId', orderId).orderBy('createdAt', 'desc');
    return refunds.map((refund) => this.toDto(refund));
  }

  private async createRefundRecord(
    trx: TransactionClientContract,
    draft: RefundDraft
  ): Promise<Refund> {
    const existing = await Refund.query({ client: trx })
      .where('orderId', draft.orderId)
      .where('idempotencyKey', draft.idempotencyKey)
      .first();
    if (existing) {
      if (
        existing.returnId !== draft.returnId ||
        existing.reason !== draft.reason ||
        BigInt(existing.amount) !== draft.amountMinor ||
        BigInt(existing.itemAmount) !== draft.itemAmountMinor ||
        BigInt(existing.deliveryAmount) !== draft.deliveryAmountMinor
      ) {
        throw new ConflictException('Idempotency-Key was already used for a different refund');
      }
      return existing;
    }

    const availableAmount = await this.availableAmount(draft.payment.id, draft.payment.amount, trx);
    if (
      draft.amountMinor <= 0n ||
      draft.amountMinor > BigInt(Number.MAX_SAFE_INTEGER) ||
      draft.amountMinor > availableAmount
    ) {
      throw new DomainRuleException('Refund amount exceeds the amount actually paid');
    }

    const isManual = draft.payment.provider === 'cash_on_delivery';
    return Refund.create(
      {
        refundId: randomUUID(),
        orderId: draft.orderId,
        paymentId: draft.payment.id,
        returnId: draft.returnId,
        idempotencyKey: draft.idempotencyKey,
        provider: draft.payment.provider,
        providerReference: null,
        reason: draft.reason,
        amount: Number(draft.amountMinor),
        itemAmount: Number(draft.itemAmountMinor),
        deliveryAmount: Number(draft.deliveryAmountMinor),
        currency: draft.payment.currency,
        status: isManual ? RefundStatus.MANUAL_PENDING : RefundStatus.PENDING,
        customerContactRequired: isManual,
        createdBy: draft.staffId,
        updatedBy: null,
        confirmedAt: null,
      },
      { client: trx }
    );
  }

  private async activeRefunds(
    paymentId: number,
    trx: TransactionClientContract
  ): Promise<Refund[]> {
    return Refund.query({ client: trx })
      .where('paymentId', paymentId)
      .whereNotIn('status', [RefundStatus.FAILED]);
  }

  private async availableAmount(
    paymentId: number,
    paidAmount: number,
    trx: TransactionClientContract
  ): Promise<bigint> {
    const refunds = await this.activeRefunds(paymentId, trx);
    return BigInt(paidAmount) - this.sumRefundAmounts(refunds);
  }

  private sumRefundAmounts(refunds: Refund[]): bigint {
    return refunds.reduce((total, refund) => total + BigInt(refund.amount), 0n);
  }

  private async updateFullyRefundedPayment(
    paymentId: number,
    trx: TransactionClientContract
  ): Promise<void> {
    const payment = await Payment.query({ client: trx }).where('id', paymentId).forUpdate().first();
    if (!payment || payment.status === PaymentStatus.REFUNDED) {
      return;
    }
    const refunds = await Refund.query({ client: trx })
      .where('paymentId', paymentId)
      .whereIn('status', [RefundStatus.SUCCEEDED, RefundStatus.MANUAL_SUCCEEDED]);
    const refundedAmount = this.sumRefundAmounts(refunds);
    if (refundedAmount >= BigInt(payment.amount)) {
      payment.status = PaymentStatus.REFUNDED;
      await payment.save();
    }
  }

  private async markReturnRefunded(refund: Refund, trx: TransactionClientContract): Promise<void> {
    if (!refund.returnId) {
      return;
    }
    const orderReturn = await OrderReturn.query({ client: trx })
      .where('returnId', refund.returnId)
      .forUpdate()
      .firstOrFail();
    orderReturn.status = ReturnStatus.REFUNDED;
    await orderReturn.save();
  }

  private toDto(refund: Refund): RefundDto {
    return {
      refundId: refund.refundId,
      orderId: refund.orderId,
      returnId: refund.returnId,
      amount: fromMinor(refund.amount),
      itemAmount: fromMinor(refund.itemAmount),
      deliveryAmount: fromMinor(refund.deliveryAmount),
      currency: refund.currency,
      status: refund.status,
      customerContactRequired: Boolean(refund.customerContactRequired),
      provider: refund.provider,
      reason: refund.reason,
      createdAt: refund.createdAt.toISO()!,
    };
  }

  private validateIdempotencyKey(idempotencyKey: string): void {
    if (!idempotencyKey.trim() || idempotencyKey.length > 255) {
      throw new DomainRuleException('Idempotency-Key must contain 1 to 255 characters');
    }
  }

  private toRefundAmountMinor(amount: number): bigint {
    try {
      return toMinor(amount);
    } catch (error) {
      if (error instanceof RangeError) {
        throw new DomainRuleException('Refund amount is outside the supported range');
      }
      throw error;
    }
  }
}
