import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  protected categoriesTable = 'categories';
  protected stocksTable = 'stocks';
  protected assignmentsTable = 'stock_categories';

  async up() {
    this.schema.createTable(this.categoriesTable, (table) => {
      table.bigIncrements('id').primary();
      table.string('name', 100).notNullable();
      table
        .bigInteger('parent_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable(this.categoriesTable)
        .onDelete('RESTRICT');
      table.boolean('is_default').nullable().unique();
      table.index('parent_id');
      table.timestamp('created_at').notNullable();
      table.timestamp('updated_at').notNullable();
    });
    this.schema.createTable(this.assignmentsTable, (table) => {
      table
        .bigInteger('stock_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable(this.stocksTable)
        .onDelete('CASCADE');
      table
        .bigInteger('category_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable(this.categoriesTable)
        .onDelete('RESTRICT');
      table.primary(['stock_id', 'category_id']);
      table.index('category_id');
    });
    this.defer(async (db) => {
      const [id] = await db.table(this.categoriesTable).insert({
        name: 'uncategorized',
        parent_id: null,
        is_default: true,
        created_at: db.raw('CURRENT_TIMESTAMP'),
        updated_at: db.raw('CURRENT_TIMESTAMP'),
      });
      await db.rawQuery('INSERT INTO ?? (stock_id, category_id) SELECT id, ? FROM ??', [
        this.assignmentsTable,
        id,
        this.stocksTable,
      ]);
    });
  }

  async down() {
    this.schema.dropTable(this.assignmentsTable);
    this.schema.dropTable(this.categoriesTable);
  }
}
