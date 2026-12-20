import { randomUUID } from 'node:crypto';
import { test } from '@japa/runner';
import Order from '#models/order';
import OrderService from '#services/order_service';
import TokenService from '#services/token_service';
import Stock from '#models/stock';
import Payment from '#models/payment';
import Refund from '#models/refund';
import { orderCreateWithAvailableStock } from '#tests/data/orders/order_create_with_available_stock';
import { CreateUser } from '#tests/data/users/user';
import { generateRoleUser } from '#tests/data/users/role_user';
import { OrderStatus } from '#types/enum/order_status';
import { PaymentMethod } from '#types/enum/payment_method';
import { PaymentStatus } from '#types/enum/payment_status';
import { RefundReason } from '#types/enum/refund_reason';
import { RefundStatus } from '#types/enum/refund_status';
import { ReturnStatus } from '#types/enum/return_status';
import { Role } from '#types/enum/role';

test.group('Order returns and refunds', () => {
  const orders = new OrderService();
  const tokenService = new TokenService();
  const createUser = (role: Role) => new CreateUser({ ...generateRoleUser(), role }).create();

  const createOrder = async (
    paymentMethod: PaymentMethod,
    itemQuantity: number,
    itemPrice = 7.99
  ) => {
    const customer = await createUser(Role.CUSTOMER);
    const staff = await createUser(Role.STAFF);
    const itemId = randomUUID();
    const sku = `R${itemId.replaceAll('-', '').slice(0, 15)}`;
    const customerToken = (await tokenService.createToken(customer)).token;
    const staffToken = (await tokenService.createToken(staff)).token;
    await Stock.create({
      itemId,
      itemDescription: 'Return test item',
      name: 'Return test item',
      sku,
      size: 'M',
      isVisible: true,
      availableQty: 10,
    });
    const created = await orders.createOrder(
      {
        ...orderCreateWithAvailableStock,
        paymentMethod,
        delivery: orderCreateWithAvailableStock.delivery,
        items: [
          {
            ...orderCreateWithAvailableStock.items[0],
            itemId,
            qty: itemQuantity,
            itemPrice,
          },
        ],
      },
      customer.uuid
    );

    return {
      orderId: created.orderId,
      itemId,
      sku,
      customerToken,
      staffToken,
      staffId: staff.uuid,
    };
  };

  const markDelivered = async (orderId: string) => {
    await Order.query().where('orderId', orderId).update({ status: OrderStatus.DELIVERED });
  };

  const markReturnToSender = async (orderId: string) => {
    await Order.query().where('orderId', orderId).update({ status: OrderStatus.RETURN_TO_SENDER });
  };

  test('limits all submitted units and keeps simulated refunds distinct from completed refunds', async ({
    assert,
    client,
  }) => {
    const delivered = await createOrder(PaymentMethod.BANK_TRANSFER, 3);
    const payment = await client
      .post(`/api/orders/${delivered.orderId}/payments`)
      .bearerToken(delivered.customerToken)
      .header('Idempotency-Key', `return-test-${randomUUID()}`)
      .json({ provider: 'emulated', token: 'success' });
    payment.assertStatus(200);
    const ownerOrder = await Order.findByOrFail('orderId', delivered.orderId);
    assert.equal(ownerOrder.status, OrderStatus.NEW);
    await markDelivered(delivered.orderId);

    const staffToken = delivered.staffToken;

    const otherCustomer = await createUser(Role.CUSTOMER);
    const otherToken = (await tokenService.createToken(otherCustomer)).token;
    (
      await client
        .post(`/api/orders/${delivered.orderId}/returns`)
        .bearerToken(otherToken)
        .header('Idempotency-Key', `other-customer-${randomUUID()}`)
        .json({ items: [{ sku: delivered.sku, quantity: 1 }] })
    ).assertStatus(404);

    const returnKey = `return-${randomUUID()}`;
    const requested = await client
      .post(`/api/orders/${delivered.orderId}/returns`)
      .bearerToken(delivered.customerToken)
      .header('Idempotency-Key', returnKey)
      .json({ items: [{ sku: delivered.sku, quantity: 3 }] });
    requested.assertStatus(201);
    assert.equal(requested.body().status, ReturnStatus.REQUESTED);
    assert.equal(requested.body().items[0].sku, delivered.sku);
    assert.equal(requested.body().items[0].itemId, delivered.itemId);
    const replay = await client
      .post(`/api/orders/${delivered.orderId}/returns`)
      .bearerToken(delivered.customerToken)
      .header('Idempotency-Key', returnKey)
      .json({ items: [{ sku: delivered.sku, quantity: 3 }] });
    replay.assertStatus(201);
    assert.equal(replay.body().returnId, requested.body().returnId);
    const changedReplay = await client
      .post(`/api/orders/${delivered.orderId}/returns`)
      .bearerToken(delivered.customerToken)
      .header('Idempotency-Key', returnKey)
      .json({ items: [{ sku: delivered.sku, quantity: 2 }] });
    changedReplay.assertStatus(409);

    const inspection = await client
      .post(`/api/admin/orders/${delivered.orderId}/returns/${requested.body().returnId}/inspect`)
      .bearerToken(staffToken)
      .json({
        items: [{ sku: delivered.sku, acceptedQuantity: 1, rejectedQuantity: 2 }],
      });
    inspection.assertStatus(200);
    assert.equal(inspection.body().status, ReturnStatus.APPROVED);
    assert.equal(
      (await Order.findByOrFail('orderId', delivered.orderId)).status,
      OrderStatus.DELIVERED
    );

    const exhausted = await client
      .post(`/api/orders/${delivered.orderId}/returns`)
      .bearerToken(delivered.customerToken)
      .header('Idempotency-Key', `exhausted-return-${randomUUID()}`)
      .json({ items: [{ sku: delivered.sku, quantity: 1 }] });
    exhausted.assertStatus(422);

    const refunds = await client
      .get(`/api/admin/orders/${delivered.orderId}/refunds`)
      .bearerToken(staffToken);
    refunds.assertStatus(200);
    assert.lengthOf(refunds.body(), 1);
    assert.equal(refunds.body()[0].amount, 7.99);
    assert.equal(refunds.body()[0].deliveryAmount, 0);
    assert.equal(refunds.body()[0].status, RefundStatus.SIMULATED);
    assert.equal(
      (await Refund.findByOrFail('refundId', refunds.body()[0].refundId)).status,
      RefundStatus.SIMULATED
    );
    assert.equal(
      (await Payment.query().where('order_id', delivered.orderId).firstOrFail()).status,
      PaymentStatus.SUCCEEDED
    );
  });

  test('refunds the cheapest non-personal delivery option once after every unit is accepted', async ({
    assert,
    client,
  }) => {
    const delivered = await createOrder(PaymentMethod.BANK_TRANSFER, 3);
    const payment = await client
      .post(`/api/orders/${delivered.orderId}/payments`)
      .bearerToken(delivered.customerToken)
      .header('Idempotency-Key', `return-test-${randomUUID()}`)
      .json({ provider: 'emulated', token: 'success' });
    payment.assertStatus(200);
    await markDelivered(delivered.orderId);
    const savedOrder = await Order.findByOrFail('orderId', delivered.orderId);
    assert.equal(savedOrder.cheapestDeliveryPrice, 5.99);
    const staffToken = delivered.staffToken;

    const refundAmounts: number[] = [];
    for (let index = 0; index < 3; index += 1) {
      const request = await client
        .post(`/api/orders/${delivered.orderId}/returns`)
        .bearerToken(delivered.customerToken)
        .header('Idempotency-Key', `partial-return-${index}-${randomUUID()}`)
        .json({ items: [{ sku: delivered.sku, quantity: 1 }] });
      request.assertStatus(201);
      const inspection = await client
        .post(`/api/admin/orders/${delivered.orderId}/returns/${request.body().returnId}/inspect`)
        .bearerToken(staffToken)
        .json({
          items: [{ sku: delivered.sku, acceptedQuantity: 1, rejectedQuantity: 0 }],
        });
      inspection.assertStatus(200);
      const refunds = await client
        .get(`/api/admin/orders/${delivered.orderId}/refunds`)
        .bearerToken(staffToken);
      refundAmounts.push(
        refunds
          .body()
          .find((refund: { returnId: string }) => refund.returnId === request.body().returnId)
          .deliveryAmount
      );
    }

    assert.deepEqual(refundAmounts, [0, 0, 5.99]);
    assert.equal(
      (await Order.findByOrFail('orderId', delivered.orderId)).status,
      OrderStatus.DELIVERED
    );
  });

  test('records COD inspection before payment and defers the manual refund until payment is recorded', async ({
    assert,
    client,
  }) => {
    const delivered = await createOrder(PaymentMethod.CASH_ON_DELIVERY, 2);
    const staffToken = delivered.staffToken;
    await markDelivered(delivered.orderId);

    const returns = await Promise.all(
      Array.from({ length: 2 }, async () => {
        const request = await client
          .post(`/api/orders/${delivered.orderId}/returns`)
          .bearerToken(delivered.customerToken)
          .header('Idempotency-Key', `cod-return-${randomUUID()}`)
          .json({ items: [{ sku: delivered.sku, quantity: 1 }] });
        request.assertStatus(201);
        return request.body().returnId;
      })
    );
    const inspectionPayload = {
      items: [{ sku: delivered.sku, acceptedQuantity: 1, rejectedQuantity: 0 }],
    };
    for (const returnId of returns) {
      const inspectionWithoutPayment = await client
        .post(`/api/admin/orders/${delivered.orderId}/returns/${returnId}/inspect`)
        .bearerToken(staffToken)
        .json(inspectionPayload);
      inspectionWithoutPayment.assertStatus(200);
      assert.equal(inspectionWithoutPayment.body().status, ReturnStatus.APPROVED);
    }
    const pendingReturns = await client
      .get(`/api/orders/${delivered.orderId}/returns`)
      .bearerToken(delivered.customerToken);
    assert.equal(pendingReturns.body()[0].status, ReturnStatus.APPROVED);
    const excessiveCodPayment = await client
      .post(`/api/admin/orders/${delivered.orderId}/cod-payment`)
      .bearerToken(staffToken)
      .json({ amount: 1_000_000_000_000 });
    excessiveCodPayment.assertStatus(422);
    const refundsBeforePayment = await client
      .get(`/api/admin/orders/${delivered.orderId}/refunds`)
      .bearerToken(staffToken);
    assert.lengthOf(refundsBeforePayment.body(), 0);

    const codPayment = await client
      .post(`/api/admin/orders/${delivered.orderId}/cod-payment`)
      .bearerToken(staffToken)
      .json({ amount: 21.97 });
    codPayment.assertStatus(204);
    const refunds = await client
      .get(`/api/admin/orders/${delivered.orderId}/refunds`)
      .bearerToken(staffToken);
    assert.lengthOf(refunds.body(), 2);
    assert.deepEqual(
      refunds.body().map((refund: { status: RefundStatus }) => refund.status),
      [RefundStatus.MANUAL_PENDING, RefundStatus.MANUAL_PENDING]
    );
    assert.isTrue(
      refunds
        .body()
        .every((refund: { customerContactRequired: boolean }) => refund.customerContactRequired)
    );
    assert.equal(
      refunds
        .body()
        .reduce(
          (sum: number, refund: { deliveryAmount: number }) => sum + refund.deliveryAmount,
          0
        ),
      5.99
    );

    for (const refund of refunds.body()) {
      const confirm = await client
        .post(`/api/admin/refunds/${refund.refundId}/confirm`)
        .bearerToken(staffToken)
        .json({ moneyReturned: true, bankAccountProvided: true });
      confirm.assertStatus(200);
      assert.equal(confirm.body().status, RefundStatus.MANUAL_SUCCEEDED);
      assert.isFalse(confirm.body().customerContactRequired);
    }
    assert.equal(
      (await Payment.query().where('order_id', delivered.orderId).firstOrFail()).status,
      PaymentStatus.REFUNDED
    );
  });

  test('serializes competing requests for the last available unit', async ({ assert, client }) => {
    const delivered = await createOrder(PaymentMethod.CASH_ON_DELIVERY, 1);
    await markDelivered(delivered.orderId);
    const createReturn = () =>
      client
        .post(`/api/orders/${delivered.orderId}/returns`)
        .bearerToken(delivered.customerToken)
        .header('Idempotency-Key', `race-return-${randomUUID()}`)
        .json({ items: [{ sku: delivered.sku, quantity: 1 }] });
    const responses = await Promise.all([createReturn(), createReturn()]);
    assert.deepEqual(responses.map((response) => response.status()).sort(), [201, 422]);
  });

  test('replays manual refunds by idempotency key and rejects changed refund details', async ({
    assert,
    client,
  }) => {
    const returnToSender = await createOrder(PaymentMethod.BANK_TRANSFER, 1);
    const payment = await client
      .post(`/api/orders/${returnToSender.orderId}/payments`)
      .bearerToken(returnToSender.customerToken)
      .header('Idempotency-Key', `manual-refund-payment-${randomUUID()}`)
      .json({ provider: 'emulated', token: 'success' });
    payment.assertStatus(200);
    await markReturnToSender(returnToSender.orderId);

    const missingAmount = await client
      .post(`/api/admin/orders/${returnToSender.orderId}/refunds`)
      .bearerToken(returnToSender.staffToken)
      .header('Idempotency-Key', `manual-refund-invalid-${randomUUID()}`)
      .json({ reason: RefundReason.MANUAL_REVIEW });
    missingAmount.assertStatus(422);
    const excessiveAmount = await client
      .post(`/api/admin/orders/${returnToSender.orderId}/refunds`)
      .bearerToken(returnToSender.staffToken)
      .header('Idempotency-Key', `manual-refund-large-${randomUUID()}`)
      .json({ amount: 1_000_000_000_000, reason: RefundReason.MANUAL_REVIEW });
    excessiveAmount.assertStatus(422);

    const idempotencyKey = `manual-refund-${randomUUID()}`;
    const createRefund = (amount: number) =>
      client
        .post(`/api/admin/orders/${returnToSender.orderId}/refunds`)
        .bearerToken(returnToSender.staffToken)
        .header('Idempotency-Key', idempotencyKey)
        .json({ amount, reason: RefundReason.MANUAL_REVIEW });
    const first = await createRefund(5.25);
    first.assertStatus(200);
    const replay = await createRefund(5.25);
    replay.assertStatus(200);
    assert.equal(replay.body().refundId, first.body().refundId);
    const changedReplay = await createRefund(6.25);
    changedReplay.assertStatus(409);
  });

  test('keeps an unknown provider refund outcome unresolved', async ({ assert, client }) => {
    const delivered = await createOrder(PaymentMethod.BANK_TRANSFER, 1);
    const paymentResponse = await client
      .post(`/api/orders/${delivered.orderId}/payments`)
      .bearerToken(delivered.customerToken)
      .header('Idempotency-Key', `unknown-refund-payment-${randomUUID()}`)
      .json({ provider: 'emulated', token: 'success' });
    paymentResponse.assertStatus(200);
    const payment = await Payment.query().where('orderId', delivered.orderId).firstOrFail();
    const unknownRefund = await Refund.create({
      refundId: randomUUID(),
      orderId: delivered.orderId,
      paymentId: payment.id,
      returnId: null,
      idempotencyKey: `unknown-refund-${randomUUID()}`,
      provider: payment.provider,
      providerReference: null,
      reason: RefundReason.MANUAL_REVIEW,
      amount: Number(payment.amount),
      itemAmount: Number(payment.amount),
      deliveryAmount: 0,
      currency: payment.currency,
      status: RefundStatus.UNKNOWN,
      customerContactRequired: false,
      createdBy: delivered.staffId,
      updatedBy: null,
      confirmedAt: null,
    });

    const refunds = await client
      .get(`/api/admin/orders/${delivered.orderId}/refunds`)
      .bearerToken(delivered.staffToken);
    refunds.assertStatus(200);
    assert.equal(
      refunds
        .body()
        .find((refund: { refundId: string }) => refund.refundId === unknownRefund.refundId).status,
      RefundStatus.UNKNOWN
    );
    assert.equal((await Payment.findByOrFail('id', payment.id)).status, PaymentStatus.SUCCEEDED);
  });

  test('refunds a paid cancellation in full and does not infer a return-to-sender withdrawal', async ({
    assert,
    client,
  }) => {
    const canceled = await createOrder(PaymentMethod.BANK_TRANSFER, 1);
    const payment = await client
      .post(`/api/orders/${canceled.orderId}/payments`)
      .bearerToken(canceled.customerToken)
      .header('Idempotency-Key', `cancel-test-${randomUUID()}`)
      .json({ provider: 'emulated', token: 'success' });
    payment.assertStatus(200);
    const cancellation = await client
      .post(`/api/admin/orders/${canceled.orderId}/cancel`)
      .bearerToken(canceled.staffToken);
    cancellation.assertStatus(204);
    const cancellationRefunds = await client
      .get(`/api/admin/orders/${canceled.orderId}/refunds`)
      .bearerToken(canceled.staffToken);
    cancellationRefunds.assertStatus(200);
    assert.lengthOf(cancellationRefunds.body(), 1);
    assert.equal(cancellationRefunds.body()[0].amount, payment.body().amount / 100);
    assert.equal(cancellationRefunds.body()[0].deliveryAmount, 5.99);
    assert.equal(cancellationRefunds.body()[0].status, RefundStatus.SIMULATED);

    const unpaidReturnToSender = await createOrder(PaymentMethod.BANK_TRANSFER, 1);
    await markReturnToSender(unpaidReturnToSender.orderId);
    const unrecordedPaymentRefund = await client
      .post(`/api/admin/orders/${unpaidReturnToSender.orderId}/refunds`)
      .bearerToken(unpaidReturnToSender.staffToken)
      .header('Idempotency-Key', `unpaid-rts-${randomUUID()}`)
      .json({ reason: RefundReason.RETURN_TO_SENDER, customerWithdrew: false });
    unrecordedPaymentRefund.assertStatus(422);

    const returnToSender = await createOrder(PaymentMethod.BANK_TRANSFER, 1);
    const paid = await client
      .post(`/api/orders/${returnToSender.orderId}/payments`)
      .bearerToken(returnToSender.customerToken)
      .header('Idempotency-Key', `rts-test-${randomUUID()}`)
      .json({ provider: 'emulated', token: 'success' });
    paid.assertStatus(200);
    await markReturnToSender(returnToSender.orderId);
    const refundKey = `return-to-sender-${randomUUID()}`;
    const noWithdrawal = await client
      .post(`/api/admin/orders/${returnToSender.orderId}/refunds`)
      .bearerToken(returnToSender.staffToken)
      .header('Idempotency-Key', refundKey)
      .json({ reason: RefundReason.RETURN_TO_SENDER, customerWithdrew: false });
    noWithdrawal.assertStatus(200);
    assert.equal(noWithdrawal.body().status, 'manual_review_required');
    assert.lengthOf(await Refund.query().where('order_id', returnToSender.orderId), 0);

    const withdrawal = await client
      .post(`/api/admin/orders/${returnToSender.orderId}/refunds`)
      .bearerToken(returnToSender.staffToken)
      .header('Idempotency-Key', refundKey)
      .json({ reason: RefundReason.RETURN_TO_SENDER, customerWithdrew: true });
    withdrawal.assertStatus(200);
    assert.equal(withdrawal.body().amount, 13.98);
    assert.equal(withdrawal.body().deliveryAmount, 5.99);
    assert.equal(withdrawal.body().status, RefundStatus.SIMULATED);
    const replayAfterRefund = await client
      .post(`/api/admin/orders/${returnToSender.orderId}/refunds`)
      .bearerToken(returnToSender.staffToken)
      .header('Idempotency-Key', refundKey)
      .json({ reason: RefundReason.RETURN_TO_SENDER, customerWithdrew: false });
    replayAfterRefund.assertStatus(200);
    assert.equal(replayAfterRefund.body().refundId, withdrawal.body().refundId);
  });
});
