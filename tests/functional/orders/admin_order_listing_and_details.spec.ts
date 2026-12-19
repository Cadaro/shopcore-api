import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import { test } from '@japa/runner';
import db from '@adonisjs/lucid/services/db';
import OrderService from '#services/order_service';
import OrderStatusService from '#services/order_status_service';
import TokenService from '#services/token_service';
import { orderCreatePickupPointCOD } from '#tests/data/orders/order_create_pickup_point_cod';
import { generateRoleUser } from '#tests/data/users/role_user';
import { CreateUser } from '#tests/data/users/user';
import { OrderStatus } from '#types/enum/order_status';
import { Role } from '#types/enum/role';

test.group('Admin order listing and details', () => {
  const orderService = new OrderService();
  const statusService = new OrderStatusService();
  const tokenService = new TokenService();
  const createUser = (role: Role) => new CreateUser({ ...generateRoleUser(), role }).create();

  const createOrder = async (email: string, userId: string) => {
    const { orderId } = await orderService.createOrder(
      { ...orderCreatePickupPointCOD, email },
      userId
    );
    return orderId;
  };

  const createToken = async (role: Role) => {
    const user = await createUser(role);
    return { user, token: (await tokenService.createToken(user)).token };
  };

  test('filters by status, exact case-insensitive email and inclusive creation-date range', async ({
    assert,
    client,
  }) => {
    const owner = await createUser(Role.CUSTOMER);
    const operator = await createToken(Role.STAFF);
    const matchingIds = [
      await createOrder('Admin@example.com', owner.uuid),
      await createOrder('ADMIN@example.com', owner.uuid),
    ].sort();
    const nonMatchingId = await createOrder('admin+other@example.com', owner.uuid);

    await db
      .from('orders')
      .whereIn('order_id', [matchingIds[0], matchingIds[1]])
      .update({ created_at: '2025-01-10 00:00:00' });
    await db
      .from('orders')
      .where('order_id', nonMatchingId)
      .update({ created_at: '2025-01-11 00:00:00' });

    const response = await client
      .get(
        '/api/admin/orders?status=NEW&customerEmail=admin%40example.com&createdAtFrom=2025-01-10&createdAtTo=2025-01-10&perPage=1&sort=orderId:asc'
      )
      .bearerToken(operator.token);
    response.assertStatus(200);
    assert.deepEqual(
      response.body().data.map((order: { orderId: string }) => order.orderId),
      [matchingIds[0]]
    );
    assert.deepEqual(response.body().meta, {
      page: 1,
      perPage: 1,
      total: 2,
      lastPage: 2,
    });

    const secondPage = await client
      .get(
        '/api/admin/orders?status=NEW&customerEmail=admin%40example.com&createdAtFrom=2025-01-10&createdAtTo=2025-01-10&perPage=1&page=2&sort=orderId:asc'
      )
      .bearerToken(operator.token);
    secondPage.assertStatus(200);
    assert.deepEqual(
      secondPage.body().data.map((order: { orderId: string }) => order.orderId),
      [matchingIds[1]]
    );

    const invalidDate = await client
      .get('/api/admin/orders?createdAtFrom=2025-02-30')
      .bearerToken(operator.token);
    invalidDate.assertStatus(422);

    const invalidRange = await client
      .get('/api/admin/orders?createdAtFrom=2025-01-11&createdAtTo=2025-01-10')
      .bearerToken(operator.token);
    invalidRange.assertStatus(422);
  });

  test('staff and admins can read any order and its complete status history', async ({
    assert,
    client,
  }) => {
    const owner = await createUser(Role.CUSTOMER);
    const otherCustomer = await createUser(Role.CUSTOMER);
    const staff = await createToken(Role.STAFF);
    const admin = await createToken(Role.ADMIN);
    const customerToken = (await tokenService.createToken(owner)).token;
    const orderId = await createOrder('owner@example.com', owner.uuid);
    const otherOrderId = await createOrder('other@example.com', otherCustomer.uuid);

    await statusService.updateStatus(
      {
        orderId,
        status: OrderStatus.PROCESSING,
        statusDatetime: DateTime.utc(),
        isVisibleToCustomer: false,
      },
      { type: 'user', userId: staff.user.uuid }
    );

    for (const token of [staff.token, admin.token]) {
      const list = await client.get('/api/admin/orders').bearerToken(token);
      list.assertStatus(200);

      const details = await client.get(`/api/admin/orders/${orderId}`).bearerToken(token);
      details.assertStatus(200);
      assert.equal(details.body().orderId, orderId);
      assert.equal(details.body().email, 'owner@example.com');

      const history = await client
        .get(`/api/admin/orders/${orderId}/status-history`)
        .bearerToken(token);
      history.assertStatus(200);
      assert.deepEqual(
        history.body().map((entry: { status: OrderStatus }) => entry.status),
        [OrderStatus.NEW, OrderStatus.PROCESSING]
      );
    }

    const customerList = await client.get('/api/orders').bearerToken(customerToken);
    customerList.assertStatus(200);
    assert.deepEqual(
      customerList.body().data.map((order: { orderId: string }) => order.orderId),
      [orderId]
    );
    const customerHistory = await client
      .get(`/api/orders/${orderId}/status-history`)
      .bearerToken(customerToken);
    customerHistory.assertStatus(200);
    assert.deepEqual(
      customerHistory.body().map((entry: { status: OrderStatus }) => entry.status),
      [OrderStatus.NEW]
    );
    (await client.get(`/api/orders/${otherOrderId}`).bearerToken(customerToken)).assertStatus(404);
    (
      await client.get(`/api/orders/${otherOrderId}/status-history`).bearerToken(customerToken)
    ).assertStatus(404);
  });

  test('rejects anonymous and customer access to admin endpoints', async ({ client }) => {
    const customer = await createToken(Role.CUSTOMER);
    const owner = await createUser(Role.CUSTOMER);
    const orderId = await createOrder('owner@example.com', owner.uuid);
    const paths = [
      '/api/admin/orders',
      `/api/admin/orders/${orderId}`,
      `/api/admin/orders/${orderId}/status-history`,
    ];

    for (const path of paths) {
      (await client.get(path)).assertStatus(401);
      (await client.get(path).bearerToken(customer.token)).assertStatus(403);
    }
  });

  test('returns not found for missing admin order details and history', async ({ client }) => {
    const operator = await createToken(Role.STAFF);
    const missingOrderId = randomUUID();

    (
      await client.get(`/api/admin/orders/${missingOrderId}`).bearerToken(operator.token)
    ).assertStatus(404);
    (
      await client
        .get(`/api/admin/orders/${missingOrderId}/status-history`)
        .bearerToken(operator.token)
    ).assertStatus(404);
  });
});
