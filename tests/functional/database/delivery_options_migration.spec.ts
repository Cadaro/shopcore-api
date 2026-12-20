import { randomUUID } from 'node:crypto';
import db from '@adonisjs/lucid/services/db';
import { test } from '@japa/runner';
import DeliveryOptionsMigration from '../../../database/migrations/1794999999999_create_delivery_options_catalog.js';

test.group('Delivery options migration', () => {
  test('backfills legacy option IDs and delivery prices and rolls back', async ({ assert }) => {
    const suffix = randomUUID().slice(0, 8);
    const orders = `delivery_orders_${suffix}`;
    const options = `delivery_options_${suffix}`;
    class TestMigration extends DeliveryOptionsMigration {
      protected ordersTable = orders;
      protected optionsTable = options;
    }
    try {
      await db.connection().schema.createTable(orders, (table) => {
        table.increments('id');
        table.decimal('delivery_price', 14, 0).notNullable();
      });
      await db.table(orders).insert([{ delivery_price: 599 }, { delivery_price: 0 }]);
      await new TestMigration(db.connection(), 'delivery-options-test').execUp();
      const rows = await db.from(orders).orderBy('id');
      assert.deepEqual(
        rows.map((row) => Number(row.cheapest_delivery_price)),
        [599, 0]
      );
      assert.deepEqual(
        rows.map((row) => row.delivery_option_id),
        [0, 0]
      );
      await assert.rejects(() =>
        db.table(orders).insert({ delivery_price: 100, delivery_option_id: null })
      );
      await assert.rejects(() => db.table(orders).insert({ delivery_price: 100 }));
      await assert.rejects(() =>
        db.from(orders).where('id', rows[0].id).update({ delivery_option_id: null })
      );
      await db.table(options).insert({
        courier: 'Test courier',
        method: 'HOME_DELIVERY',
        country_code: 'DE',
        price: 599,
        currency: 'EUR',
        vat_rate: 0.19,
      });
      const option = await db.from(options).first();
      assert.isNull(option.created_by);
      assert.isNull(option.updated_by);
      assert.isNumber(option.vat_rate);
      assert.equal(option.vat_rate, 0.19);
      const base = {
        courier: 'Unique courier',
        method: 'HOME_DELIVERY',
        country_code: 'DE',
        price: 599,
        currency: 'EUR',
        vat_rate: 0.19,
      };
      await db.table(options).insert(base);
      await assert.rejects(() =>
        db.table(options).insert({ ...base, price: 999, currency: 'CHF' })
      );
      await db.table(options).insert([
        { ...base, is_available: false },
        { ...base, is_available: false },
        { ...base, country_code: 'FR', is_available: true },
        { ...base, method: 'PICKUP_POINT', is_available: true },
      ]);
      await assert.rejects(() =>
        db.from(options).where({ courier: base.courier, is_available: false }).update({
          is_available: true,
        })
      );
      await assert.rejects(() => db.table(options).insert({ ...base, country_code: 'ZZ' }));
      const concurrent = await Promise.allSettled([
        db.table(options).insert({ ...base, courier: 'Concurrent courier' }),
        db.table(options).insert({ ...base, courier: 'Concurrent courier' }),
      ]);
      assert.equal(concurrent.filter((result) => result.status === 'fulfilled').length, 1);
      assert.equal(concurrent.filter((result) => result.status === 'rejected').length, 1);
      await new TestMigration(db.connection(), 'delivery-options-test').execDown();
      assert.isFalse(await db.connection().schema.hasTable(options));
      assert.isFalse(await db.connection().schema.hasColumn(orders, 'cheapest_delivery_price'));
      assert.isFalse(await db.connection().schema.hasColumn(orders, 'delivery_option_id'));
    } finally {
      await db.connection().schema.dropTableIfExists(options);
      await db.connection().schema.dropTableIfExists(orders);
    }
  });
});
