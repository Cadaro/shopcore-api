import { createHmac, randomUUID } from 'node:crypto';
import { test } from '@japa/runner';
import env from '#start/env';
import Order from '#models/order';
import OrderHistory from '#models/order_history';
import Payment from '#models/payment';
import PaymentWebhookEvent from '#models/payment_webhook_event';
import Stock from '#models/stock';
import OrderService from '#services/order_service';
import TokenService from '#services/token_service';
import { orderCreateWithAvailableStock } from '#tests/data/orders/order_create_with_available_stock';
import { CreateUser } from '#tests/data/users/user';
import { generateRoleUser } from '#tests/data/users/role_user';
import { OrderStatus } from '#types/enum/order_status';
import { PaymentMethod } from '#types/enum/payment_method';
import { PaymentStatus } from '#types/enum/payment_status';

test.group('Payment workflow', () => {
  const tokenService = new TokenService();
  const orderService = new OrderService();

  const createOrder = async (paymentMethod = PaymentMethod.BANK_TRANSFER) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);
    const itemId = randomUUID();
    const sku = itemId.replaceAll('-', '').toUpperCase();
    await Stock.create({
      itemId,
      itemDescription: 'Payment test item',
      name: 'Payment test item',
      sku: `${sku.slice(0, 5)}-NC${sku.slice(5, 7)}-M`,
      size: 'M',
      isVisible: true,
      availableQty: 2,
    });
    const order = await orderService.createOrder(
      {
        ...orderCreateWithAvailableStock,
        paymentMethod,
        items: [
          {
            ...orderCreateWithAvailableStock.items[0],
            itemId,
            qty: 1,
          },
        ],
      },
      user.uuid
    );
    return { ...order, token: token.token };
  };

  test('starts prepaid orders waiting for payment and reuses an idempotent success', async ({
    client,
    assert,
  }) => {
    const { orderId, token } = await createOrder();
    assert.equal(
      (await Order.findByOrFail('orderId', orderId)).status,
      OrderStatus.WAITING_FOR_PAYMENT
    );

    const createPayment = (tokenValue: string) =>
      client
        .post(`/api/orders/${orderId}/payments`)
        .bearerToken(token)
        .header('Idempotency-Key', 'payment-attempt-1')
        .json({ provider: 'emulated', token: tokenValue });
    const first = await createPayment('success');
    first.assertStatus(200);
    assert.equal(first.body().status, PaymentStatus.SUCCEEDED);
    assert.isAbove(first.body().amount, 0);

    const replay = await createPayment('decline');
    replay.assertStatus(200);
    assert.deepEqual(replay.body(), first.body());
    assert.lengthOf(await Payment.query().where('order_id', orderId), 1);
    assert.equal((await Order.findByOrFail('orderId', orderId)).status, OrderStatus.NEW);
    assert.deepEqual(
      (await OrderHistory.query().where('order_id', orderId).orderBy('id')).map(
        (entry) => entry.status
      ),
      [OrderStatus.WAITING_FOR_PAYMENT, OrderStatus.NEW]
    );
    const newAttempt = await client
      .post(`/api/orders/${orderId}/payments`)
      .bearerToken(token)
      .header('Idempotency-Key', 'payment-attempt-2')
      .json({ provider: 'emulated', token: 'success' });
    newAttempt.assertStatus(409);
  });

  test('allows a new idempotency key after a decline and rejects COD payments', async ({
    client,
    assert,
  }) => {
    const prepaid = await createOrder();
    const unsupportedProvider = await client
      .post(`/api/orders/${prepaid.orderId}/payments`)
      .bearerToken(prepaid.token)
      .header('Idempotency-Key', 'unsupported-provider')
      .json({ provider: 'unconfigured', token: 'success' });
    unsupportedProvider.assertStatus(422);

    const createPayment = (key: string, tokenValue: string) =>
      client
        .post(`/api/orders/${prepaid.orderId}/payments`)
        .bearerToken(prepaid.token)
        .header('Idempotency-Key', key)
        .json({ provider: 'emulated', token: tokenValue });
    const declined = await createPayment('payment-attempt-declined', 'decline');
    declined.assertStatus(200);
    assert.equal(declined.body().status, PaymentStatus.DECLINED);
    assert.equal(
      (await Order.findByOrFail('orderId', prepaid.orderId)).status,
      OrderStatus.WAITING_FOR_PAYMENT
    );
    const lateSuccessPayload = {
      eventId: randomUUID(),
      providerReference: declined.body().providerReference,
      status: PaymentStatus.SUCCEEDED,
    };
    const lateSuccessSignature = createHmac('sha256', env.get('PAYMENT_EMULATED_WEBHOOK_SECRET'))
      .update(JSON.stringify(lateSuccessPayload))
      .digest('hex');
    const lateSuccess = await client
      .post('/api/payments/emulated/webhook')
      .header('content-type', 'application/json')
      .header('x-payment-signature', lateSuccessSignature)
      .json(lateSuccessPayload);
    lateSuccess.assertStatus(200);
    assert.equal(
      (
        await Payment.query()
          .where('order_id', prepaid.orderId)
          .where('status', PaymentStatus.DECLINED)
          .firstOrFail()
      ).status,
      PaymentStatus.DECLINED
    );
    const retry = await createPayment('payment-attempt-retry', 'success');
    retry.assertStatus(200);
    assert.equal(retry.body().status, PaymentStatus.SUCCEEDED);
    assert.lengthOf(await Payment.query().where('order_id', prepaid.orderId), 2);

    const cod = await createOrder(PaymentMethod.CASH_ON_DELIVERY);
    assert.equal((await Order.findByOrFail('orderId', cod.orderId)).status, OrderStatus.NEW);
    const response = await client
      .post(`/api/orders/${cod.orderId}/payments`)
      .bearerToken(cod.token)
      .header('Idempotency-Key', 'cod-attempt')
      .json({ provider: 'emulated', token: 'success' });
    response.assertStatus(409);
  });

  test('verifies webhook signatures and processes each provider event once', async ({
    client,
    assert,
  }) => {
    const { orderId } = await createOrder();
    const payment = await Payment.create({
      orderId,
      provider: 'emulated',
      providerReference: `webhook_${randomUUID()}`,
      idempotencyKey: 'webhook-payment',
      amount: 1234,
      currency: orderCreateWithAvailableStock.items[0].currency,
      status: PaymentStatus.PENDING,
    });
    const payload = {
      eventId: randomUUID(),
      providerReference: payment.providerReference,
      status: PaymentStatus.SUCCEEDED,
    };
    const signature = createHmac('sha256', env.get('PAYMENT_EMULATED_WEBHOOK_SECRET'))
      .update(JSON.stringify(payload))
      .digest('hex');
    const sendWebhook = (providedSignature: string) =>
      client
        .post('/api/payments/emulated/webhook')
        .header('content-type', 'application/json')
        .header('x-payment-signature', providedSignature)
        .json(payload);

    (await sendWebhook('invalid')).assertStatus(401);
    (await sendWebhook(signature)).assertStatus(200);
    (await sendWebhook(signature)).assertStatus(200);
    assert.equal((await Payment.findByOrFail('id', payment.id)).status, PaymentStatus.SUCCEEDED);
    assert.equal((await Order.findByOrFail('orderId', orderId)).status, OrderStatus.NEW);
    assert.lengthOf(
      await PaymentWebhookEvent.query()
        .where('provider', 'emulated')
        .where('event_id', payload.eventId),
      1
    );
  });
});
