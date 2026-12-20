import { OrderCreatedDto } from '#types/order';
import { test } from '@japa/runner';
import { orderCreateWithAvailableStock } from '#tests/data/orders/order_create_with_available_stock';
import { orderCreateWithUnavailableStock } from '#tests/data/orders/order_create_with_unavailable_stock';
import TokenService from '#services/token_service';
import { CreateUser } from '#tests/data/users/user';
import { generateRoleUser } from '#tests/data/users/role_user';
import Order from '#models/order';
import Stock from '#models/stock';
import OrderService from '#services/order_service';
import { randomUUID } from 'crypto';
import { DateTime } from 'luxon';
import db from '@adonisjs/lucid/services/db';

test.group('Orders create for stock update', () => {
  const tokenService = new TokenService();

  const createOrderRequest = (itemId: string) => ({
    ...orderCreateWithAvailableStock,
    items: [{ ...orderCreateWithAvailableStock.items[0], itemId, qty: 1 }],
  });

  const createStock = async (
    itemId: string,
    availableQty: number,
    overrides: Partial<Pick<Stock, 'isVisible' | 'deletedAt'>> = {}
  ) => {
    const stock = await Stock.create({
      itemId,
      itemDescription: 'Test item',
      name: 'Test item',
      sku: `TS${itemId.slice(0, 3).toUpperCase()}-NC${itemId.slice(3, 5).toUpperCase()}-M`,
      size: 'M',
      isVisible: true,
      availableQty,
      ...overrides,
    });
    await stock.refresh();
    return stock;
  };

  test('should create order with available stock', async ({ client, assert }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);
    const itemId = randomUUID();
    const before = await createStock(itemId, 2);

    const response = await client
      .post('/api/orders')
      .bearerToken(token.token)
      .header('content-type', 'application/json')
      .json(createOrderRequest(itemId));
    const orderCreated: OrderCreatedDto = response.body();

    response.assertStatus(201);
    assert.onlyProperties(orderCreated, ['orderId', 'details']);
    assert.onlyProperties(orderCreated.details[0], [
      'itemId',
      'sku',
      'qty',
      'itemPrice',
      'currency',
      'itemName',
      'vatAmount',
      'vatRate',
    ]);
    assert.equal(orderCreated.details[0].sku, before.sku);
    const after = await Stock.findByOrFail('itemId', itemId);
    assert.equal(after.availableQty, 1);
    assert.equal(after.version, before.version + 1);
  });

  test('rejects orders without items before opening a transaction', async ({ assert }) => {
    const request = { ...orderCreateWithAvailableStock, items: [] };
    await assert.rejects(async () => {
      await new OrderService().createOrder(request, 'missing-user');
    }, /Order must contain at least one item/);
  });

  test('should roll back the order when stock is insufficient', async ({ client, assert }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);
    const orderCountBefore = (await Order.findManyBy({ userId: user.uuid })).length;
    const stockBefore = await Stock.findBy({ itemId: 'test-stock-item' });
    assert.isNotNull(stockBefore);

    const response = await client
      .post('/api/orders')
      .bearerToken(token.token)
      .header('content-type', 'application/json')
      .json(orderCreateWithUnavailableStock);

    response.assertStatus(409);
    assert.equal(response.body().code, 'INSUFFICIENT_STOCK');
    assert.equal((await Order.findManyBy({ userId: user.uuid })).length, orderCountBefore);
    const stockAfter = await Stock.findBy({ itemId: 'test-stock-item' });
    assert.equal(stockAfter?.availableQty, stockBefore!.availableQty);
    assert.equal(stockAfter?.version, stockBefore!.version);
  });

  test('rejects orders for hidden, deleted, or depleted stock with insufficient stock error', async ({
    client,
    assert,
  }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);
    const orderCountBefore = (await Order.findManyBy({ userId: user.uuid })).length;

    const ineligibleStocks = [
      { availableQty: 1, overrides: { isVisible: false } },
      { availableQty: 1, overrides: { deletedAt: DateTime.utc() } },
      { availableQty: 0, overrides: {} },
    ];

    for (const { availableQty, overrides } of ineligibleStocks) {
      const itemId = randomUUID();
      const stock = await createStock(itemId, availableQty, overrides);
      const response = await client
        .post('/api/orders')
        .bearerToken(token.token)
        .header('content-type', 'application/json')
        .json(createOrderRequest(itemId));

      response.assertStatus(409);
      assert.equal(response.body().code, 'INSUFFICIENT_STOCK');
      assert.equal((await Order.findManyBy({ userId: user.uuid })).length, orderCountBefore);
      const after = await Stock.findByOrFail('itemId', itemId);
      assert.equal(after.availableQty, stock.availableQty);
      assert.equal(after.version, stock.version);
    }
  });

  test('should roll back the stock decrement when order persistence fails', async ({ assert }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const itemId = randomUUID();
    const before = await createStock(itemId, 1);
    const orderCountBefore = (await Order.findManyBy({ userId: user.uuid })).length;
    const orderRequest = {
      ...createOrderRequest(itemId),
      email: 'a'.repeat(256),
    };

    await assert.rejects(() => new OrderService().createOrder(orderRequest, user.uuid));

    const savedStock = await Stock.findBy({ itemId });
    assert.equal(savedStock?.availableQty, 1);
    assert.equal(savedStock?.version, before.version);
    assert.equal((await Order.findManyBy({ userId: user.uuid })).length, orderCountBefore);
  });

  test('rolls back earlier reservations when a later item is unavailable', async ({
    client,
    assert,
  }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);
    const [availableId, unavailableId] = [randomUUID(), randomUUID()].sort();
    const available = await createStock(availableId, 2);
    const unavailable = await createStock(unavailableId, 0);
    const item = orderCreateWithAvailableStock.items[0];
    const updatedIds: string[] = [];
    const knexClient = db.connection().getWriteClient().client;
    const onQuery = (query: { sql: string; bindings?: unknown[] }) => {
      if (/^update\s+`stocks`/i.test(query.sql)) {
        const id = [availableId, unavailableId].find((itemId) => query.bindings?.includes(itemId));
        if (id) updatedIds.push(id);
      }
    };
    knexClient.on('query', onQuery);
    try {
      const response = await client
        .post('/api/orders')
        .bearerToken(token.token)
        .json({
          ...createOrderRequest(availableId),
          items: [
            { ...item, itemId: unavailableId, qty: 1 },
            { ...item, itemId: availableId, qty: 1 },
          ],
        });
      response.assertStatus(409);
      assert.equal(response.body().code, 'INSUFFICIENT_STOCK');
    } finally {
      knexClient.off('query', onQuery);
    }
    assert.deepEqual(updatedIds, [availableId, unavailableId]);
    for (const before of [available, unavailable]) {
      const after = await Stock.findByOrFail('itemId', before.itemId);
      assert.equal(after.availableQty, before.availableQty);
      assert.equal(after.version, before.version);
    }
    assert.lengthOf(await Order.findManyBy({ userId: user.uuid }), 0);
  });

  test('allows only one concurrent order for the last unit', async ({ client, assert }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);
    const itemId = randomUUID();
    const before = await createStock(itemId, 1);

    const createOrder = () =>
      client
        .post('/api/orders')
        .bearerToken(token.token)
        .header('content-type', 'application/json')
        .json(createOrderRequest(itemId));
    const responses = await Promise.all([createOrder(), createOrder()]);

    assert.deepEqual(responses.map((response) => response.status()).sort(), [201, 409]);
    const failedResponse = responses.find((response) => response.status() === 409)!;
    assert.equal(failedResponse.body().code, 'INSUFFICIENT_STOCK');
    const savedStock = await Stock.findBy({ itemId });
    assert.equal(savedStock?.availableQty, 0);
    assert.equal(savedStock?.version, before.version + 1);
    assert.equal((await Order.findManyBy({ userId: user.uuid })).length, 1);
  });

  test('reserves multiple items in a consistent order regardless of request order', async ({
    client,
    assert,
  }) => {
    const user = await new CreateUser(generateRoleUser()).create();
    const token = await tokenService.createToken(user);
    const ids = [randomUUID(), randomUUID()].sort();
    const stocks = await Promise.all(ids.map((itemId) => createStock(itemId, 2)));
    const item = orderCreateWithAvailableStock.items[0];
    const createOrder = (itemIds: string[]) =>
      client
        .post('/api/orders')
        .bearerToken(token.token)
        .json({
          ...createOrderRequest(itemIds[0]),
          items: itemIds.map((itemId) => ({ ...item, itemId, qty: 1 })),
        });
    const [first, second] = await Promise.all([createOrder(ids), createOrder([...ids].reverse())]);
    first.assertStatus(201);
    second.assertStatus(201);
    assert.deepEqual(
      second.body().details.map((detail: { itemId: string }) => detail.itemId),
      [...ids].reverse()
    );
    for (const before of stocks) {
      const after = await Stock.findByOrFail('itemId', before.itemId);
      assert.equal(after.availableQty, 0);
      assert.equal(after.version, before.version + 2);
    }
    assert.lengthOf(await Order.findManyBy({ userId: user.uuid }), 2);
  });
});
