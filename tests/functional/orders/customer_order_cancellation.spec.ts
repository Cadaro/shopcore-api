import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import { test } from '@japa/runner';
import Order from '#models/order';
import OrderDetail from '#models/order_detail';
import OrderHistory from '#models/order_history';
import RecoveredStockUnit from '#models/recovered_stock_unit';
import Stock from '#models/stock';
import OrderService from '#services/order_service';
import OrderStatusService from '#services/order_status_service';
import TokenService from '#services/token_service';
import { orderCreateWithAvailableStock } from '#tests/data/orders/order_create_with_available_stock';
import { generateRoleUser } from '#tests/data/users/role_user';
import { CreateUser } from '#tests/data/users/user';
import { OrderStatus } from '#types/enum/order_status';
import { PaymentMethod } from '#types/enum/payment_method';
import { Role } from '#types/enum/role';

test.group('Customer order cancellation', () => {
  const orderService = new OrderService();
  const statusService = new OrderStatusService();
  const tokenService = new TokenService();
  const createUser = (role: Role) => new CreateUser({ ...generateRoleUser(), role }).create();

  const createOrder = async (
    userId: string,
    itemIds: string[],
    paymentMethod = PaymentMethod.BANK_TRANSFER
  ) => {
    for (const itemId of itemIds) {
      await Stock.create({
        itemId,
        itemDescription: 'Test item',
        name: 'Test item',
        sku: `S${itemId.replaceAll('-', '').slice(0, 15)}`,
        size: 'M',
        isVisible: true,
        availableQty: 3,
      });
    }

    return orderService.createOrder(
      {
        ...orderCreateWithAvailableStock,
        paymentMethod,
        items: itemIds.map((itemId) => ({
          ...orderCreateWithAvailableStock.items[0],
          itemId,
          qty: 1,
        })),
      },
      userId
    );
  };

  test('cancels the owned waiting order and makes repeated concurrent requests idempotent', async ({
    assert,
    client,
  }) => {
    const owner = await createUser(Role.CUSTOMER);
    const token = (await tokenService.createToken(owner)).token;
    const itemIds = [randomUUID(), randomUUID(), randomUUID()].sort();
    const { orderId } = await createOrder(owner.uuid, itemIds);
    await Stock.query().where('item_id', itemIds[1]).update({ isVisible: false });
    const deletedStock = await Stock.findByOrFail('itemId', itemIds[2]);
    deletedStock.deletedAt = DateTime.utc();
    await deletedStock.save();

    assert.equal(
      (await Order.findByOrFail('orderId', orderId)).status,
      OrderStatus.WAITING_FOR_PAYMENT
    );
    const cancel = () => client.post(`/api/orders/${orderId}/cancel`).bearerToken(token);
    const responses = await Promise.all([cancel(), cancel()]);
    responses.forEach((response) => response.assertStatus(204));
    (await cancel()).assertStatus(204);

    assert.equal((await Order.findByOrFail('orderId', orderId)).status, OrderStatus.CANCELED);
    const stocks = await Promise.all(itemIds.map((itemId) => Stock.findByOrFail('itemId', itemId)));
    assert.equal(stocks[0].availableQty, 3);
    assert.equal(stocks[1].availableQty, 3);
    assert.isFalse(Boolean(stocks[1].isVisible));
    assert.equal(stocks[2].availableQty, 2);

    const deletedDetail = await OrderDetail.query()
      .where('order_id', orderId)
      .where('item_id', itemIds[2])
      .firstOrFail();
    const recovered = await RecoveredStockUnit.query().where('order_detail_id', deletedDetail.id);
    assert.lengthOf(recovered, 1);
    assert.equal(recovered[0].qty, 1);
    assert.equal(recovered[0].eventType, 'ORDER_CANCELED');

    const history = await OrderHistory.query().where('order_id', orderId).orderBy('id');
    assert.deepEqual(
      history.map((entry) => entry.status),
      [OrderStatus.WAITING_FOR_PAYMENT, OrderStatus.CANCELED]
    );
    assert.equal(history[1].createdBy, owner.uuid);
    assert.equal(history[1].source, 'shopcore');
  });

  test('requires authentication and ownership and returns a domain error for other statuses', async ({
    assert,
    client,
  }) => {
    const owner = await createUser(Role.CUSTOMER);
    const otherCustomer = await createUser(Role.CUSTOMER);
    const staff = await createUser(Role.STAFF);
    const ownerToken = (await tokenService.createToken(owner)).token;
    const otherToken = (await tokenService.createToken(otherCustomer)).token;
    const staffToken = (await tokenService.createToken(staff)).token;
    const waitingOrder = await createOrder(owner.uuid, [randomUUID()]);
    const newOrder = await createOrder(owner.uuid, [randomUUID()], PaymentMethod.CASH_ON_DELIVERY);
    const processingOrder = await createOrder(
      owner.uuid,
      [randomUUID()],
      PaymentMethod.CASH_ON_DELIVERY
    );
    await statusService.updateStatus(
      {
        orderId: processingOrder.orderId,
        status: OrderStatus.PROCESSING,
        statusDatetime: DateTime.utc(),
        isVisibleToCustomer: true,
      },
      { type: 'user', userId: staff.uuid }
    );

    (await client.post(`/api/orders/${waitingOrder.orderId}/cancel`)).assertStatus(401);
    (
      await client.post(`/api/orders/${waitingOrder.orderId}/cancel`).bearerToken(otherToken)
    ).assertStatus(403);
    (
      await client.post(`/api/orders/${waitingOrder.orderId}/cancel`).bearerToken(staffToken)
    ).assertStatus(403);
    const newOrderResponse = await client
      .post(`/api/orders/${newOrder.orderId}/cancel`)
      .bearerToken(ownerToken);
    newOrderResponse.assertStatus(422);
    newOrderResponse.assertBodyContains({ code: 'DOMAIN_RULE_VIOLATION' });
    const processingOrderResponse = await client
      .post(`/api/orders/${processingOrder.orderId}/cancel`)
      .bearerToken(ownerToken);
    processingOrderResponse.assertStatus(422);
    processingOrderResponse.assertBodyContains({ code: 'DOMAIN_RULE_VIOLATION' });

    assert.equal(
      (await Order.findByOrFail('orderId', waitingOrder.orderId)).status,
      OrderStatus.WAITING_FOR_PAYMENT
    );
    assert.equal((await Order.findByOrFail('orderId', newOrder.orderId)).status, OrderStatus.NEW);
    assert.equal(
      (await Order.findByOrFail('orderId', processingOrder.orderId)).status,
      OrderStatus.PROCESSING
    );
  });
});
