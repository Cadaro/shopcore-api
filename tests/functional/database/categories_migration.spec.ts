import { randomUUID } from 'node:crypto';
import db from '@adonisjs/lucid/services/db';
import { test } from '@japa/runner';
import CategoriesMigration from '../../../database/migrations/1794755737003_create_categories.js';

test.group('Categories migration', () => {
  test('backfills existing stocks and rolls back', async ({ assert }) => {
    const suffix = randomUUID().slice(0, 8);
    const stocks = `category_test_stocks_${suffix}`;
    const categories = `category_test_categories_${suffix}`;
    const assignments = `category_test_assignments_${suffix}`;
    class TestMigration extends CategoriesMigration {
      protected categoriesTable = categories;
      protected stocksTable = stocks;
      protected assignmentsTable = assignments;
    }

    try {
      await db.connection().schema.createTable(stocks, (table) => {
        table.bigIncrements('id').primary();
        table.timestamp('deleted_at').nullable();
      });
      await db.table(stocks).insert([{}, { deleted_at: new Date() }]);
      await new TestMigration(db.connection(), 'categories-test').execUp();
      const defaultCategory = await db.from(categories).where('is_default', true).first();
      assert.equal(defaultCategory.name, 'uncategorized');
      assert.isNull(defaultCategory.parent_id);
      const rows = await db.from(assignments).orderBy('stock_id');
      assert.lengthOf(rows, 2);
      assert.deepEqual(
        rows.map((row) => row.category_id),
        [defaultCategory.id, defaultCategory.id]
      );
      await assert.rejects(() => db.table(assignments).insert(rows[0]));
      await new TestMigration(db.connection(), 'categories-test').execDown();
      assert.isFalse(await db.connection().schema.hasTable(assignments));
      assert.isFalse(await db.connection().schema.hasTable(categories));
      assert.lengthOf(await db.from(stocks), 2);
    } finally {
      await db.connection().schema.dropTableIfExists(assignments);
      await db.connection().schema.dropTableIfExists(categories);
      await db.connection().schema.dropTableIfExists(stocks);
    }
  });
});
