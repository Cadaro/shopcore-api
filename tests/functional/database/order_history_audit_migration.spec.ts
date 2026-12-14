import { randomUUID } from 'node:crypto';
import db from '@adonisjs/lucid/services/db';
import { test } from '@japa/runner';
import OrderHistoryAuditMigration from '../../../database/migrations/1794000000000_add_order_history_audit.js';

test.group('Order history audit migration', () => {
  test('backfills historical entries and rolls back without deleting them', async ({ assert }) => {
    const tableName = `history_audit_${randomUUID().slice(0, 8)}`;
    class TestMigration extends OrderHistoryAuditMigration {
      protected tableName = tableName;
    }

    try {
      await db.connection().schema.createTable(tableName, (table) => {
        table.increments('id').primary();
      });

      await db.table(tableName).insert({});
      await new TestMigration(db.connection(), 'history-audit-test').execUp();
      const historical = await db.from(tableName).first();
      assert.equal(historical.source, 'shopcore');
      assert.equal(historical.created_by, 'shopcore');
      assert.isNull(historical.updated_by);
      await assert.rejects(() => db.table(tableName).insert({ source: 'shopcore' }));
      await assert.rejects(() =>
        db.table(tableName).insert({ source: 'shopcore', created_by: '' })
      );
      await db.table(tableName).insert({ source: 'shopcore', created_by: 'shopcore' });
      await new TestMigration(db.connection(), 'history-audit-test').execDown();
      assert.isFalse(await db.connection().schema.hasColumn(tableName, 'source'));
      assert.isFalse(await db.connection().schema.hasColumn(tableName, 'created_by'));
      assert.isFalse(await db.connection().schema.hasColumn(tableName, 'updated_by'));
      assert.lengthOf(await db.from(tableName), 2);
    } finally {
      await db.connection().schema.dropTableIfExists(tableName);
    }
  });
});
