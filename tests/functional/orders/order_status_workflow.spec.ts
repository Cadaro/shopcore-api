import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import { test } from '@japa/runner';
import db from '@adonisjs/lucid/services/db';
import Order from '#models/order';
import OrderDetail from '#models/order_detail';
import OrderHistory from '#models/order_history';
import RecoveredStockUnit from '#models/recovered_stock_unit';
import Stock from '#models/stock';
import OrderService from '#services/order_service';
import OrderStatusService from '#services/order_status_service';
import AdminStockService from '#services/admin_stock_service';
import { orderCreateWithAvailableStock } from '#tests/data/orders/order_create_with_available_stock';
import { orderCreatePickupPointCOD } from '#tests/data/orders/order_create_pickup_point_cod';
import { generateRoleUser } from '#tests/data/users/role_user';
import { CreateUser } from '#tests/data/users/user';
import { OrderStatus } from '#types/enum/order_status';
import { PaymentMethod } from '#types/enum/payment_method';
import { Role } from '#types/enum/role';
import { OrderHoldReason } from '#types/enum/order_hold_reason';

test.group('Order status workflow', () => {
  const orders = new OrderService();
  const statuses = new OrderStatusService();

  const createUser = (role: Role) => new CreateUser({ ...generateRoleUser(), role }).create();
  const createStock = async (itemId: string) =>
    Stock.create({
      itemId,
      itemDescription: 'Test item',
      name: 'Test item',
      sku: `S${itemId.replaceAll('-', '').slice(0, 15)}`,
      size: 'M',
      isVisible: true,
      availableQty: 3,
    });
  const request = (orderId: string, status: OrderStatus) => ({
    orderId,
    status,
    statusDatetime: DateTime.utc(),
    isVisibleToCustomer: true,
  });
  const createOrder = async (
    userId: string,
    itemIds: string[],
    paymentMethod = PaymentMethod.BANK_TRANSFER
  ) => {
    for (const id of itemIds) await createStock(id);
    return orders.createOrder(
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

  test('restores visible and hidden stock and records deleted stock once under concurrent cancellation', async ({
    assert,
  }) => {
    const owner = await createUser(Role.CUSTOMER);
    const staff = await createUser(Role.STAFF);
    const ids = [randomUUID(), randomUUID(), randomUUID()].sort();
    const { orderId } = await createOrder(owner.uuid, ids);
    await Stock.query().where('item_id', ids[1]).update({ isVisible: false });
    const deleted = await Stock.findByOrFail('itemId', ids[2]);
    deleted.deletedAt = DateTime.utc();
    await deleted.save();
    const before = await Promise.all(ids.map((id) => Stock.findByOrFail('itemId', id)));

    const cancel = () =>
      statuses.updateStatus(request(orderId, OrderStatus.CANCELED), {
        type: 'user',
        userId: staff.uuid,
      });
    const results = await Promise.allSettled([cancel(), cancel()]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
    const after = await Promise.all(ids.map((id) => Stock.findByOrFail('itemId', id)));
    assert.equal(after[0].availableQty, 3);
    assert.equal(after[1].availableQty, 3);
    assert.isFalse(Boolean(after[1].isVisible));
    assert.equal(after[2].availableQty, 2);
    assert.equal(after[0].version, before[0].version + 1);
    assert.equal(after[1].version, before[1].version + 1);
    assert.equal(after[2].version, before[2].version);
    const detail = await OrderDetail.query()
      .where('order_id', orderId)
      .where('item_id', ids[2])
      .firstOrFail();
    const recovered = await RecoveredStockUnit.query().where('order_detail_id', detail.id);
    assert.lengthOf(recovered, 1);
    assert.equal(recovered[0].stockId, after[2].id);
    assert.equal(recovered[0].qty, 1);
    assert.equal(recovered[0].eventType, 'ORDER_CANCELED');
    assert.equal(recovered[0].createdBy, 'shopcore');
    assert.equal(recovered[0].reconciledQty, 0);
    const history = await OrderHistory.query().where('order_id', orderId).orderBy('id');
    assert.deepEqual(
      history.map((entry) => entry.status),
      [OrderStatus.WAITING_FOR_PAYMENT, OrderStatus.CANCELED]
    );
    assert.equal(history[1].source, 'shopcore');
    assert.equal(history[1].createdBy, staff.uuid);
    assert.isNull(history[1].updatedBy);
  });

  test('rolls back earlier restorations when a later order line is invalid', async ({ assert }) => {
    const owner = await createUser(Role.CUSTOMER);
    const admin = await createUser(Role.ADMIN);
    const ids = [randomUUID(), randomUUID(), randomUUID()].sort();
    const { orderId } = await createOrder(owner.uuid, ids);
    const deleted = await Stock.findByOrFail('itemId', ids[1]);
    deleted.deletedAt = DateTime.utc();
    await deleted.save();
    await OrderDetail.query()
      .where('order_id', orderId)
      .where('item_id', ids[2])
      .update({ qty: 0 });
    await assert.rejects(() =>
      statuses.updateStatus(request(orderId, OrderStatus.CANCELED), {
        type: 'user',
        userId: admin.uuid,
      })
    );
    assert.equal((await Stock.findByOrFail('itemId', ids[0])).availableQty, 2);
    assert.equal(
      (await Order.findByOrFail('orderId', orderId)).status,
      OrderStatus.WAITING_FOR_PAYMENT
    );
    assert.lengthOf(await OrderHistory.query().where('order_id', orderId), 1);
    const details = await OrderDetail.query().where('order_id', orderId);
    assert.lengthOf(
      await RecoveredStockUnit.query().whereIn(
        'order_detail_id',
        details.map((detail) => detail.id)
      ),
      0
    );
  });

  test('attributes system cancellation recovered stock to shopcore', async ({ assert }) => {
    const owner = await createUser(Role.CUSTOMER);
    const ids = [randomUUID(), randomUUID()];
    const { orderId } = await createOrder(owner.uuid, ids);
    await Order.query()
      .where('order_id', orderId)
      .update({ status: OrderStatus.WAITING_FOR_PAYMENT });
    const deleted = await Stock.findByOrFail('itemId', ids[1]);
    deleted.deletedAt = DateTime.utc();
    await deleted.save();

    await statuses.updateStatus(request(orderId, OrderStatus.CANCELED));
    const detail = await OrderDetail.query()
      .where('order_id', orderId)
      .where('item_id', ids[1])
      .firstOrFail();
    const recovered = await RecoveredStockUnit.findByOrFail('orderDetailId', detail.id);
    assert.equal(recovered.createdBy, 'shopcore');
  });

  test('coordinates cancellation with concurrent stock deletion', async ({ assert }) => {
    const owner = await createUser(Role.CUSTOMER);
    const admin = await createUser(Role.ADMIN);
    const itemId = randomUUID();
    const { orderId } = await createOrder(owner.uuid, [itemId]);
    await Stock.query().where('item_id', itemId).update({ availableQty: 0 });

    const results = await Promise.allSettled([
      statuses.updateStatus(request(orderId, OrderStatus.CANCELED), {
        type: 'user',
        userId: admin.uuid,
      }),
      new AdminStockService().deleteSingleItemStock(itemId),
    ]);
    assert.equal(results[0].status, 'fulfilled');
    const history = await OrderHistory.query()
      .where('order_id', orderId)
      .orderBy('id', 'desc')
      .firstOrFail();
    assert.equal(history.source, 'shopcore');
    assert.equal(history.createdBy, admin.uuid);
    const stock = await Stock.findByOrFail('itemId', itemId);
    const detail = await OrderDetail.query().where('order_id', orderId).firstOrFail();
    const recovered = await RecoveredStockUnit.query().where('order_detail_id', detail.id);
    if (stock.deletedAt) {
      assert.equal(results[1].status, 'fulfilled');
      assert.equal(stock.availableQty, 0);
      assert.equal(recovered[0]?.qty, 1);
    } else {
      assert.equal(results[1].status, 'rejected');
      assert.equal(stock.availableQty, 1);
      assert.lengthOf(recovered, 0);
    }
  });

  test('restores shared stocks when orders with opposite item orders are canceled concurrently', async ({
    assert,
  }) => {
    const owner = await createUser(Role.CUSTOMER);
    const staff = await createUser(Role.STAFF);
    const ids = [randomUUID(), randomUUID()].sort();
    for (const id of ids) await createStock(id);
    const createOrderWithItems = (itemIds: string[]) =>
      orders.createOrder(
        {
          ...orderCreateWithAvailableStock,
          items: itemIds.map((itemId) => ({
            ...orderCreateWithAvailableStock.items[0],
            itemId,
            qty: 1,
          })),
        },
        owner.uuid
      );
    const first = await createOrderWithItems(ids);
    const second = await createOrderWithItems([...ids].reverse());
    await Promise.all(
      [first.orderId, second.orderId].map((orderId) =>
        statuses.updateStatus(request(orderId, OrderStatus.CANCELED), {
          type: 'user',
          userId: staff.uuid,
        })
      )
    );
    for (const id of ids) {
      assert.equal((await Stock.findByOrFail('itemId', id)).availableQty, 3);
    }
  });

  test('does not cancel an order without details', async ({ assert }) => {
    const owner = await createUser(Role.CUSTOMER);
    const staff = await createUser(Role.STAFF);
    const { orderId } = await createOrder(owner.uuid, [randomUUID()]);
    await OrderDetail.query().where('order_id', orderId).delete();
    await assert.rejects(
      () =>
        statuses.updateStatus(request(orderId, OrderStatus.CANCELED), {
          type: 'user',
          userId: staff.uuid,
        }),
      /has no order details/
    );
    assert.equal(
      (await Order.findByOrFail('orderId', orderId)).status,
      OrderStatus.WAITING_FOR_PAYMENT
    );
    assert.lengthOf(await OrderHistory.query().where('order_id', orderId), 1);
  });

  test('rolls back cancellation and inventory when history cannot be saved', async ({ assert }) => {
    const owner = await createUser(Role.CUSTOMER);
    const staff = await createUser(Role.STAFF);
    const ids = [randomUUID(), randomUUID()].sort();
    const { orderId } = await createOrder(owner.uuid, ids);
    const deleted = await Stock.findByOrFail('itemId', ids[1]);
    deleted.deletedAt = DateTime.utc();
    await deleted.save();

    await assert.rejects(() =>
      statuses.updateStatus(
        { ...request(orderId, OrderStatus.CANCELED), statusDatetime: DateTime.utc(1800) },
        { type: 'user', userId: staff.uuid }
      )
    );
    assert.equal(
      (await Order.findByOrFail('orderId', orderId)).status,
      OrderStatus.WAITING_FOR_PAYMENT
    );
    assert.equal((await Stock.findByOrFail('itemId', ids[0])).availableQty, 2);
    assert.lengthOf(await OrderHistory.query().where('order_id', orderId), 1);
    const deletedDetail = await OrderDetail.query()
      .where('order_id', orderId)
      .where('item_id', ids[1])
      .firstOrFail();
    assert.lengthOf(await RecoveredStockUnit.query().where('order_detail_id', deletedDetail.id), 0);
  });

  test('enforces user, ownership, staff and system transition permissions', async ({ assert }) => {
    const owner = await createUser(Role.CUSTOMER);
    const other = await createUser(Role.CUSTOMER);
    const staff = await createUser(Role.STAFF);
    const { orderId } = await createOrder(
      owner.uuid,
      [randomUUID()],
      PaymentMethod.CASH_ON_DELIVERY
    );
    const change = (status: OrderStatus, userId: string) =>
      statuses.updateStatus(request(orderId, status), { type: 'user', userId });
    await assert.rejects(() => change(OrderStatus.CANCELED, owner.uuid), /not authorized/);
    await assert.rejects(() => change(OrderStatus.PROCESSING, owner.uuid), /not authorized/);
    await assert.rejects(() => change(OrderStatus.PROCESSING, other.uuid), /not authorized/);
    await assert.rejects(
      () => statuses.updateStatus(request(orderId, OrderStatus.PROCESSING), { type: 'system' }),
      /not authorized/
    );
    await change(OrderStatus.PROCESSING, staff.uuid);
    await statuses.updateStatus(
      {
        ...request(orderId, OrderStatus.ON_HOLD),
        holdReason: OrderHoldReason.LABEL_ISSUE,
        comment: 'Shipping label needs correction',
      },
      { type: 'user', userId: staff.uuid }
    );
    await assert.rejects(() => change(OrderStatus.COMPLETED, staff.uuid));
    await change(OrderStatus.PROCESSING, staff.uuid);
    await change(OrderStatus.COMPLETED, staff.uuid);
    await change(OrderStatus.SENT, staff.uuid);
    await assert.rejects(() => change(OrderStatus.ON_THE_WAY, staff.uuid), /not authorized/);
    await statuses.updateStatus(request(orderId, OrderStatus.ON_THE_WAY));
    await statuses.updateStatus(request(orderId, OrderStatus.DELIVERED));
    const finalHistory = await OrderHistory.query()
      .where('order_id', orderId)
      .orderBy('id', 'desc')
      .firstOrFail();
    assert.equal(finalHistory.source, 'shopcore');
    assert.equal(finalHistory.createdBy, 'shopcore');
    assert.isNull(finalHistory.updatedBy);
  });

  test('allows only the owner to cancel a waiting order as a customer', async ({ assert }) => {
    const owner = await createUser(Role.CUSTOMER);
    const other = await createUser(Role.CUSTOMER);
    const { orderId } = await createOrder(owner.uuid, [randomUUID()]);
    await Order.query()
      .where('order_id', orderId)
      .update({ status: OrderStatus.WAITING_FOR_PAYMENT });
    await assert.rejects(
      () =>
        statuses.updateStatus(request(orderId, OrderStatus.CANCELED), {
          type: 'user',
          userId: other.uuid,
        }),
      /not authorized/
    );
    await statuses.updateStatus(request(orderId, OrderStatus.CANCELED), {
      type: 'user',
      userId: owner.uuid,
    });
    const history = await OrderHistory.query()
      .where('order_id', orderId)
      .orderBy('id', 'desc')
      .firstOrFail();
    assert.equal(history.source, 'shopcore');
    assert.equal(history.createdBy, owner.uuid);
    assert.isNull(history.updatedBy);
  });

  test('starts prepaid orders waiting and COD orders at NEW with system history', async ({
    assert,
  }) => {
    const owner = await createUser(Role.CUSTOMER);
    const itemId = randomUUID();
    await createStock(itemId);
    for (const fixture of [orderCreateWithAvailableStock, orderCreatePickupPointCOD]) {
      const { orderId } = await orders.createOrder(
        {
          ...fixture,
          items: [{ ...fixture.items[0], itemId }],
        },
        owner.uuid
      );
      assert.equal(
        (await Order.findByOrFail('orderId', orderId)).status,
        fixture.paymentMethod === PaymentMethod.CASH_ON_DELIVERY
          ? OrderStatus.NEW
          : OrderStatus.WAITING_FOR_PAYMENT
      );
      const history = await OrderHistory.findByOrFail('orderId', orderId);
      assert.equal(history.source, 'shopcore');
      assert.equal(history.createdBy, 'shopcore');
    }
  });

  test('defaults the source of a system history entry to shopcore', async ({ assert }) => {
    const owner = await createUser(Role.CUSTOMER);
    const { orderId } = await createOrder(owner.uuid, [randomUUID()]);
    await db.table('order_histories').insert({
      order_id: orderId,
      status: OrderStatus.NEW,
      created_by: 'shopcore',
      is_visible_to_customer: true,
      status_datetime: new Date(),
      created_at: new Date(),
      updated_at: new Date(),
    });
    const history = await OrderHistory.query()
      .where('order_id', orderId)
      .orderBy('id', 'desc')
      .firstOrFail();
    assert.equal(history.source, 'shopcore');
    assert.equal(history.createdBy, 'shopcore');
    assert.isNull(history.updatedBy);
  });
});
