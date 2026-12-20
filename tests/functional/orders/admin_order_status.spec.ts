import { randomUUID } from 'node:crypto';
import { test } from '@japa/runner';
import Order from '#models/order';
import OrderHistory from '#models/order_history';
import OrderService from '#services/order_service';
import Stock from '#models/stock';
import TokenService from '#services/token_service';
import { orderCreateWithAvailableStock } from '#tests/data/orders/order_create_with_available_stock';
import { generateRoleUser } from '#tests/data/users/role_user';
import { CreateUser } from '#tests/data/users/user';
import { OrderHoldReason } from '#types/enum/order_hold_reason';
import { OrderStatus } from '#types/enum/order_status';
import { PaymentMethod } from '#types/enum/payment_method';
import { Role } from '#types/enum/role';

test.group('Admin order status', () => {
  const orderService = new OrderService();
  const tokenService = new TokenService();
  const createUser = (role: Role) => new CreateUser({ ...generateRoleUser(), role }).create();

  const createOrder = async () => {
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
        paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
        items: [{ ...orderCreateWithAvailableStock.items[0], itemId }],
      },
      owner.uuid
    );
    return orderId;
  };

  test('allows staff and admins to make permitted transitions and records hold metadata', async ({
    assert,
    client,
  }) => {
    for (const role of [Role.STAFF, Role.ADMIN]) {
      const operator = await createUser(role);
      const token = (await tokenService.createToken(operator)).token;
      const orderId = await createOrder();
      const path = `/api/admin/orders/${orderId}/status`;

      const started = await client
        .patch(path)
        .bearerToken(token)
        .json({ status: OrderStatus.PROCESSING });
      started.assertStatus(200);

      const held = await client.patch(path).bearerToken(token).json({
        status: OrderStatus.ON_HOLD,
        holdReason: OrderHoldReason.LABEL_ISSUE,
        comment: 'Shipping label needs correction',
      });
      held.assertStatus(200);
      assert.equal(held.body().status, OrderStatus.ON_HOLD);
      assert.equal(held.body().holdReason, OrderHoldReason.LABEL_ISSUE);
      assert.equal(held.body().comment, 'Shipping label needs correction');

      const resumed = await client
        .patch(path)
        .bearerToken(token)
        .json({ status: OrderStatus.PROCESSING });
      resumed.assertStatus(200);

      const completed = await client
        .patch(path)
        .bearerToken(token)
        .json({ status: OrderStatus.COMPLETED });
      completed.assertStatus(200);

      const sent = await client.patch(path).bearerToken(token).json({ status: OrderStatus.SENT });
      sent.assertStatus(200);

      assert.equal((await Order.findByOrFail('orderId', orderId)).status, OrderStatus.SENT);
      const holdHistory = await OrderHistory.query()
        .where('order_id', orderId)
        .where('status', OrderStatus.ON_HOLD)
        .firstOrFail();
      assert.equal(holdHistory.createdBy, operator.uuid);
      assert.equal(holdHistory.holdReason, OrderHoldReason.LABEL_ISSUE);
      assert.equal(holdHistory.comment, 'Shipping label needs correction');
    }
  });

  test('requires a hold reason and comment', async ({ assert, client }) => {
    const staff = await createUser(Role.STAFF);
    const token = (await tokenService.createToken(staff)).token;
    const orderId = await createOrder();
    const path = `/api/admin/orders/${orderId}/status`;

    (
      await client.patch(path).bearerToken(token).json({ status: OrderStatus.PROCESSING })
    ).assertStatus(200);
    (
      await client.patch(path).bearerToken(token).json({ status: OrderStatus.ON_HOLD })
    ).assertStatus(422);
    (
      await client.patch(path).bearerToken(token).json({
        status: OrderStatus.ON_HOLD,
        holdReason: OrderHoldReason.OTHER,
      })
    ).assertStatus(422);
    assert.equal((await Order.findByOrFail('orderId', orderId)).status, OrderStatus.PROCESSING);
  });

  test('rejects anonymous, customer, courier-only and legacy return statuses', async ({
    assert,
    client,
  }) => {
    const customer = await createUser(Role.CUSTOMER);
    const customerToken = (await tokenService.createToken(customer)).token;
    const staff = await createUser(Role.STAFF);
    const staffToken = (await tokenService.createToken(staff)).token;
    const orderId = await createOrder();
    const path = `/api/admin/orders/${orderId}/status`;

    (await client.patch(path).json({ status: OrderStatus.PROCESSING })).assertStatus(401);
    (
      await client.patch(path).bearerToken(customerToken).json({ status: OrderStatus.PROCESSING })
    ).assertStatus(403);

    for (const status of [
      OrderStatus.ON_THE_WAY,
      OrderStatus.DELIVERED,
      OrderStatus.DELIVERED_PICKUP_POINT,
      OrderStatus.FAILED_DELIVERY,
      OrderStatus.RETURN_TO_SENDER,
      OrderStatus.RETURNED,
    ]) {
      (await client.patch(path).bearerToken(staffToken).json({ status })).assertStatus(403);
    }

    assert.equal((await Order.findByOrFail('orderId', orderId)).status, OrderStatus.NEW);
  });

  test('rejects invalid transitions without duplicating history', async ({ assert, client }) => {
    const staff = await createUser(Role.STAFF);
    const token = (await tokenService.createToken(staff)).token;
    const orderId = await createOrder();
    const path = `/api/admin/orders/${orderId}/status`;

    (
      await client.patch(path).bearerToken(token).json({ status: OrderStatus.COMPLETED })
    ).assertStatus(422);
    assert.equal((await Order.findByOrFail('orderId', orderId)).status, OrderStatus.NEW);
    assert.lengthOf(await OrderHistory.query().where('order_id', orderId), 1);
  });
});
