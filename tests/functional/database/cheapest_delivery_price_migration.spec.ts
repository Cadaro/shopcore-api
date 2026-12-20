import { randomUUID } from 'node:crypto';
import db from '@adonisjs/lucid/services/db';
import { test } from '@japa/runner';
import CheapestDeliveryPriceMigration from '../../../database/migrations/1795000000003_enforce_cheapest_delivery_price.js';

test.group('Cheapest delivery price migration', () => {
  test('backfills null snapshots and makes the column required', async ({ assert }) => {
    const orders = `cheapest_delivery_${randomUUID().slice(0, 8)}`;
    class TestMigration extends CheapestDeliveryPriceMigration {
      protected ordersTable = orders;
    }

    try {
      await db.connection().schema.createTable(orders, (table) => {
        table.increments('id');
        table.decimal('cheapest_delivery_price', 14, 0).nullable();
      });
      await db
        .table(orders)
        .insert([{ cheapest_delivery_price: null }, { cheapest_delivery_price: 599 }]);

      await new TestMigration(db.connection(), 'cheapest-delivery-price-test').execUp();

      const rows = await db.from(orders).orderBy('id');
      assert.deepEqual(
        rows.map((row) => Number(row.cheapest_delivery_price)),
        [0, 599]
      );
      await assert.rejects(() => db.table(orders).insert({ cheapest_delivery_price: null }));
      await assert.rejects(() => db.table(orders).insert({}));

      await new TestMigration(db.connection(), 'cheapest-delivery-price-test').execDown();
    } finally {
      await db.connection().schema.dropTableIfExists(orders);
    }
  });
});
