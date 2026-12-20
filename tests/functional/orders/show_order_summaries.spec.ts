import OrderService from '#services/order_service';
import TokenService from '#services/token_service';
import { OrderSummaryDto } from '#types/order';
import { test } from '@japa/runner';
import { orderCreatePickupPointCOD } from '#tests/data/orders/order_create_pickup_point_cod';
import { generateRoleUser } from '#tests/data/users/role_user';
import { CreateUser } from '#tests/data/users/user';
import db from '@adonisjs/lucid/services/db';
import DeliveryOption from '#models/delivery_option';

test.group('Show Order Summaries', () => {
  const tokenService = new TokenService();
  const orderService = new OrderService();

  test("should return summaries of user's orders ", async ({ client, assert }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);

    await orderService.createOrder(orderCreatePickupPointCOD, user.uuid);

    const response = await client
      .get('/api/orders')
      .bearerToken(token.token)
      .header('content-type', 'application/json');
    response.assertStatus(200);

    const orderSummaries: Array<OrderSummaryDto> = response.body().data;
    assert.isArray(orderSummaries);
    assert.deepEqual(Object.keys(response.body().meta).sort(), [
      'lastPage',
      'page',
      'perPage',
      'total',
    ]);
    assert.equal(response.body().meta.page, 1);
    assert.equal(response.body().meta.perPage, 20);

    assert.onlyProperties(orderSummaries[0], [
      'orderId',
      'status',
      'itemsCount',
      'totalAmount',
      'courier',
      'paymentMethod',
      'deliveryMethod',
      'currency',
      'createdAt',
      'updatedAt',
    ]);
  });

  test('stores minor units and returns exact item totals in major units', async ({
    client,
    assert,
  }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);
    const option = await DeliveryOption.findOrFail(2);
    const minorUnitOption = await DeliveryOption.create({
      courier: `${option.courier} minor units`,
      method: option.method,
      countryCode: option.countryCode,
      currency: option.currency,
      price: 0.29,
      vatRate: option.vatRate,
      isAvailable: true,
    });
    try {
      const request = {
        ...orderCreatePickupPointCOD,
        delivery: { ...orderCreatePickupPointCOD.delivery, optionId: minorUnitOption.id },
        items: [{ ...orderCreatePickupPointCOD.items[0], itemPrice: 0.1, vatAmount: 0.02, qty: 3 }],
      };
      const created = await orderService.createOrder(request, user.uuid);
      assert.equal(created.details[0].itemPrice, 0.1);
      const storedOrder = await db.from('orders').where('order_id', created.orderId).first();
      const storedItem = await db.from('order_details').where('order_id', created.orderId).first();
      assert.equal(Number(storedOrder.delivery_price), 29);
      assert.equal(Number(storedItem.item_price), 10);
      assert.equal(Number(storedItem.vat_amount), 2);

      const response = await client.get('/api/orders').bearerToken(token.token);
      response.assertStatus(200);
      assert.equal(response.body().data[0].totalAmount, 0.3);
      const details = await client.get(`/api/orders/${created.orderId}`).bearerToken(token.token);
      details.assertStatus(200);
      assert.equal(details.body().delivery.deliveryPrice, 0.29);
      assert.equal(details.body().details[0].itemPrice, 0.1);
    } finally {
      await minorUnitOption.delete();
    }
  });

  test('ignores a client-supplied delivery price', async ({ client, assert }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);
    const response = await client
      .post('/api/orders')
      .bearerToken(token.token)
      .json({
        ...orderCreatePickupPointCOD,
        delivery: { ...orderCreatePickupPointCOD.delivery, deliveryPrice: 0.001 },
      });
    response.assertStatus(201);
    const storedOrder = await db.from('orders').where('order_id', response.body().orderId).first();
    assert.equal(Number(storedOrder.delivery_price), 599);
  });

  test('paginates, sorts, and validates order list parameters', async ({ assert, client }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);
    const firstOrder = await orderService.createOrder(orderCreatePickupPointCOD, user.uuid);
    const secondOrder = await orderService.createOrder(orderCreatePickupPointCOD, user.uuid);
    const sortedIds = [firstOrder.orderId, secondOrder.orderId].sort();

    const firstPage = await client
      .get('/api/orders?page=1&perPage=1&sort=orderId:asc')
      .bearerToken(token.token);
    firstPage.assertStatus(200);
    assert.lengthOf(firstPage.body().data, 1);
    assert.equal(firstPage.body().meta.page, 1);
    assert.equal(firstPage.body().meta.perPage, 1);
    assert.equal(firstPage.body().meta.total, 2);
    assert.equal(firstPage.body().data[0].orderId, sortedIds[0]);

    const secondPage = await client
      .get('/api/orders?page=2&perPage=1&sort=orderId:asc')
      .bearerToken(token.token);
    secondPage.assertStatus(200);
    assert.equal(secondPage.body().data[0].orderId, sortedIds[1]);
    assert.equal(secondPage.body().meta.lastPage, 2);

    for (const query of [
      'page=0',
      'perPage=101',
      'sort=unknown:asc',
      'sort=courier:asc',
      'sort=status:up',
    ]) {
      const invalid = await client.get(`/api/orders?${query}`).bearerToken(token.token);
      invalid.assertStatus(422);
    }

    for (const sort of ['status:asc', 'createdAt:desc', 'updatedAt:asc']) {
      const sorted = await client.get(`/api/orders?sort=${sort}`).bearerToken(token.token);
      sorted.assertStatus(200);
    }
  });
});
