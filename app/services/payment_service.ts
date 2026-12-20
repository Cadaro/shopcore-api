import { createHash, randomUUID } from 'node:crypto';
import { inject } from '@adonisjs/core';
import db from '@adonisjs/lucid/services/db';
import type { TransactionClientContract } from '@adonisjs/lucid/types/database';
import { toMinor } from '#common/money';
import {
  ConflictException,
  DomainRuleException,
  NotFoundException,
} from '#exceptions/domain_exception';
import Order from '#models/order';
import OrderDetail from '#models/order_detail';
import Payment from '#models/payment';
import PaymentWebhookEvent from '#models/payment_webhook_event';
import OrderHistoryService from '#services/order_history_service';
import PaymentProviderRegistry from '#services/payment_providers/payment_provider_registry';
import { PaymentMethod } from '#types/enum/payment_method';
import { OrderStatus } from '#types/enum/order_status';
import { PaymentStatus } from '#types/enum/payment_status';
import type { PaymentDto } from '#types/payment';
import { DateTime } from 'luxon';

@inject()
export default class PaymentService {
  private readonly orderHistoryService = new OrderHistoryService();

  constructor(private readonly providers: PaymentProviderRegistry) {}

  async createPayment(
    orderId: string,
    userId: string,
    idempotencyKey: string,
    providerName: string,
    token: 'success' | 'decline'
  ): Promise<PaymentDto> {
    if (!idempotencyKey.trim() || idempotencyKey.length > 255) {
      throw new DomainRuleException('Idempotency-Key must contain 1 to 255 characters');
    }

    const reservation = await db.transaction(async (trx) => {
      const order = await Order.query({ client: trx })
        .where('orderId', orderId)
        .where('userId', userId)
        .forUpdate()
        .first();
      if (!order) {
        throw new NotFoundException(`Order ${orderId} not found`);
      }

      const existing = await Payment.query({ client: trx })
        .where('orderId', orderId)
        .where('idempotencyKey', idempotencyKey)
        .first();
      if (existing) {
        return { payment: existing, isReplay: true as const };
      }

      if (order.paymentMethod === PaymentMethod.CASH_ON_DELIVERY) {
        throw new ConflictException('Cash-on-delivery orders do not require a payment');
      }
      if (order.status !== OrderStatus.WAITING_FOR_PAYMENT) {
        throw new ConflictException('Order is not waiting for payment');
      }

      const activePayment = await Payment.query({ client: trx })
        .where('orderId', orderId)
        .whereIn('status', [PaymentStatus.PENDING, PaymentStatus.SUCCEEDED])
        .first();
      if (activePayment) {
        throw new ConflictException(
          'An active or successful payment already exists for this order'
        );
      }

      const provider = this.providers.get(providerName);
      const details = await OrderDetail.query({ client: trx }).where('orderId', orderId);
      if (details.length === 0) {
        throw new DomainRuleException(`Order ${orderId} has no order details`);
      }
      const itemsAmount = details.reduce(
        (sum, detail) => sum + toMinor(detail.itemPrice) * BigInt(detail.qty),
        0n
      );
      const totalAmount = Number(itemsAmount + toMinor(order.deliveryPrice));
      if (!Number.isSafeInteger(totalAmount) || totalAmount <= 0) {
        throw new DomainRuleException('Payment amount is outside the supported range');
      }

      const payment = await Payment.create(
        {
          orderId,
          provider: provider.name,
          providerReference: null,
          idempotencyKey,
          createdBy: userId,
          updatedBy: null,
          amount: totalAmount,
          currency: order.deliveryCurrency,
          status: PaymentStatus.PENDING,
        },
        { client: trx }
      );
      return { payment, isReplay: false as const, provider };
    });

    if (reservation.isReplay || reservation.payment.status !== 'pending') {
      return this.toDto(reservation.payment);
    }

    let result;
    try {
      result = await reservation.provider.createPayment({
        amount: reservation.payment.amount,
        currency: reservation.payment.currency,
        idempotencyKey: createHash('sha256').update(`${orderId}:${idempotencyKey}`).digest('hex'),
        paymentMethodData: { token },
      });
    } catch (error) {
      await db.transaction(async (trx) => {
        const payment = await Payment.query({ client: trx })
          .where('id', reservation.payment.id)
          .forUpdate()
          .firstOrFail();
        payment.status = PaymentStatus.FAILED;
        await payment.save();
      });
      throw error;
    }

    const payment = await db.transaction(async (trx) => {
      const lockedPayment = await Payment.query({ client: trx })
        .where('id', reservation.payment.id)
        .forUpdate()
        .firstOrFail();
      lockedPayment.providerReference = result.reference;
      lockedPayment.status = result.status;
      await lockedPayment.save();

      if (result.status === PaymentStatus.SUCCEEDED) {
        await this.markOrderPaid(lockedPayment.orderId, trx);
      }
      return lockedPayment;
    });
    return this.toDto(payment);
  }

  async handleWebhook(providerName: string, rawBody: string, signature: string): Promise<void> {
    const provider = this.providers.get(providerName);
    const event = await provider.handleWebhook(rawBody, signature);
    await db.transaction(async (trx) => {
      const payment = await Payment.query({ client: trx })
        .where('provider', provider.name)
        .where('providerReference', event.providerReference)
        .forUpdate()
        .first();
      if (!payment) {
        throw new NotFoundException('Payment for webhook event was not found');
      }
      const duplicatedEvent = await PaymentWebhookEvent.query({ client: trx })
        .where('provider', provider.name)
        .where('eventId', event.eventId)
        .forUpdate()
        .first();
      if (duplicatedEvent) {
        return;
      }

      if (payment.status === PaymentStatus.PENDING) {
        payment.status = event.status;
        await payment.save();
        if (event.status === PaymentStatus.SUCCEEDED) {
          await this.markOrderPaid(payment.orderId, trx);
        }
      }

      await PaymentWebhookEvent.create(
        { provider: provider.name, eventId: event.eventId, paymentId: payment.id },
        { client: trx }
      );
    });
  }

  async recordCashOnDeliveryPayment(
    orderId: string,
    staffId: string,
    amount: number
  ): Promise<void> {
    await db.transaction(async (trx) => {
      const order = await Order.query({ client: trx })
        .where('orderId', orderId)
        .forUpdate()
        .first();
      if (!order) {
        throw new NotFoundException(`Order ${orderId} not found`);
      }
      if (
        order.paymentMethod !== PaymentMethod.CASH_ON_DELIVERY ||
        order.status !== OrderStatus.DELIVERED
      ) {
        throw new DomainRuleException(
          'Cash-on-delivery payment can only be recorded for delivered COD orders'
        );
      }

      let amountMinor: bigint;
      try {
        amountMinor = toMinor(amount);
      } catch (error) {
        if (error instanceof RangeError) {
          throw new DomainRuleException('Recorded COD payment is outside the supported range');
        }
        throw error;
      }
      const amountMinorNumber = Number(amountMinor);
      const details = await OrderDetail.query({ client: trx }).where('orderId', orderId);
      const dueMinor = Number(
        details.reduce((sum, item) => sum + toMinor(item.itemPrice) * BigInt(item.qty), 0n) +
          toMinor(order.deliveryPrice)
      );
      if (
        !Number.isSafeInteger(amountMinorNumber) ||
        amountMinorNumber <= 0 ||
        amountMinorNumber > dueMinor
      ) {
        throw new DomainRuleException(
          'Recorded COD payment must be positive and no greater than the order total'
        );
      }

      const existing = await Payment.query({ client: trx })
        .where('orderId', orderId)
        .where('provider', 'cash_on_delivery')
        .forUpdate()
        .first();
      if (existing) {
        if (Number(existing.amount) !== amountMinorNumber) {
          throw new ConflictException('Cash-on-delivery payment has already been recorded');
        }
      } else {
        await Payment.create(
          {
            orderId,
            provider: 'cash_on_delivery',
            providerReference: `cod_${randomUUID()}`,
            idempotencyKey: `cod-payment:${orderId}`,
            createdBy: staffId,
            updatedBy: null,
            amount: amountMinorNumber,
            currency: order.deliveryCurrency,
            status: PaymentStatus.SUCCEEDED,
          },
          { client: trx }
        );
      }
    });
  }

  private async markOrderPaid(orderId: string, trx: TransactionClientContract): Promise<void> {
    const order = await Order.query({ client: trx }).where('orderId', orderId).forUpdate().first();
    if (!order || order.status !== OrderStatus.WAITING_FOR_PAYMENT) {
      return;
    }

    order.status = OrderStatus.NEW;
    await order.save();
    await this.orderHistoryService.recordStatus(
      {
        orderId,
        status: OrderStatus.NEW,
        statusDatetime: DateTime.utc(),
        isVisibleToCustomer: true,
      },
      trx
    );
  }

  private toDto(payment: Payment): PaymentDto {
    return {
      orderId: payment.orderId,
      provider: payment.provider,
      providerReference: payment.providerReference,
      amount: Number(payment.amount),
      currency: payment.currency,
      status: payment.status,
    };
  }
}
