import { randomUUID } from 'node:crypto';
import { test } from '@japa/runner';
import Order from '#models/order';
import OrderHistory from '#models/order_history';
import OrderService from '#services/order_service';
import OrderStatusService from '#services/order_status_service';
import Stock from '#models/stock';
import TokenService from '#services/token_service';
import { orderCreateWithAvailableStock } from '#tests/data/orders/order_create_with_available_stock';
import { generateRoleUser } from '#tests/data/users/role_user';
import { CreateUser } from '#tests/data/users/user';
import { OrderStatus } from '#types/enum/order_status';
import { PaymentMethod } from '#types/enum/payment_method';
import { Role } from '#types/enum/role';
import { DateTime } from 'luxon';

test.group('Admin order cancellation', () => {
  const orderService = new OrderService();
  const statusService = new OrderStatusService();
  const tokenService = new TokenService();
  const createUser = (role: Role) => new CreateUser({ ...generateRoleUser(), role }).create();

  const createOrder = async (paymentMethod: PaymentMethod) => {
    const owner = await createUser(Role.CUSTOMER);
    const itemId = randomUUID();
    await Stock.create({
      itemId,
      itemDescription: 'Test item',
      name: 'Test item',
      sku: `S${itemId.replaceAll('-', '').slice(0, 15)}`,
      size: 'M',
      isVisible: true,
      availableQty: 3,
    });
    const { orderId } = await orderService.createOrder(
      {
        ...orderCreateWithAvailableStock,
        paymentMethod,
        items: [{ ...orderCreateWithAvailableStock.items[0], itemId }],
      },
      owner.uuid
    );
    return { orderId, itemId };
  };

  test('allows staff and admins to cancel waiting or new orders and records the actor', async ({
    assert,
    client,
  }) => {
    for (const role of [Role.STAFF, Role.ADMIN]) {
      const operator = await createUser(role);
      const token = (await tokenService.createToken(operator)).token;
      for (const [paymentMethod, expectedStatus] of [
        [PaymentMethod.BANK_TRANSFER, OrderStatus.WAITING_FOR_PAYMENT],
        [PaymentMethod.CASH_ON_DELIVERY, OrderStatus.NEW],
      ] as const) {
        const { orderId, itemId } = await createOrder(paymentMethod);
        assert.equal((await Order.findByOrFail('orderId', orderId)).status, expectedStatus);

        const response = await client
          .post(`/api/admin/orders/${orderId}/cancel`)
          .bearerToken(token);
        response.assertStatus(204);

        const order = await Order.findByOrFail('orderId', orderId);
        assert.equal(order.status, OrderStatus.CANCELED);
        assert.equal((await Stock.findByOrFail('itemId', itemId)).availableQty, 3);
        const cancellation = await OrderHistory.query()
          .where('order_id', orderId)
          .where('status', OrderStatus.CANCELED)
          .firstOrFail();
        assert.equal(cancellation.createdBy, operator.uuid);
        assert.equal(cancellation.source, 'shopcore');

        const repeated = await client
          .post(`/api/admin/orders/${orderId}/cancel`)
          .bearerToken(token);
        repeated.assertStatus(403);
        assert.equal((await Stock.findByOrFail('itemId', itemId)).availableQty, 3);
        assert.lengthOf(
          await OrderHistory.query()
            .where('order_id', orderId)
            .where('status', OrderStatus.CANCELED),
          1
        );
      }
    }
  });

  test('rejects anonymous and customer callers', async ({ assert, client }) => {
    const customer = await createUser(Role.CUSTOMER);
    const token = (await tokenService.createToken(customer)).token;
    const { orderId } = await createOrder(PaymentMethod.BANK_TRANSFER);
    const path = `/api/admin/orders/${orderId}/cancel`;

    (await client.post(path)).assertStatus(401);
    (await client.post(path).bearerToken(token)).assertStatus(403);
    assert.equal(
      (await Order.findByOrFail('orderId', orderId)).status,
      OrderStatus.WAITING_FOR_PAYMENT
    );
  });

  test('rejects cancellation after the order enters fulfillment', async ({ client, assert }) => {
    const operator = await createUser(Role.STAFF);
    const token = (await tokenService.createToken(operator)).token;
    const { orderId, itemId } = await createOrder(PaymentMethod.CASH_ON_DELIVERY);
    await statusService.updateStatus(
      {
        orderId,
        status: OrderStatus.PROCESSING,
        statusDatetime: DateTime.utc(),
        isVisibleToCustomer: true,
      },
      { type: 'user', userId: operator.uuid }
    );

    const response = await client.post(`/api/admin/orders/${orderId}/cancel`).bearerToken(token);
    response.assertStatus(403);
    assert.equal((await Order.findByOrFail('orderId', orderId)).status, OrderStatus.PROCESSING);
    assert.equal((await Stock.findByOrFail('itemId', itemId)).availableQty, 2);
    assert.lengthOf(
      await OrderHistory.query().where('order_id', orderId).where('status', OrderStatus.CANCELED),
      0
    );
  });
});
