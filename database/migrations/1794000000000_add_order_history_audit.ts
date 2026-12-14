import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  protected tableName = 'order_histories';

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.string('source', 32).notNullable().defaultTo('shopcore');
      table.string('created_by').nullable();
      table.string('updated_by').nullable();
    });
    this.defer(async (db) => {
      await db.from(this.tableName).whereNull('created_by').update({ created_by: 'shopcore' });
      await db.schema.alterTable(this.tableName, (table) => {
        table.string('created_by').notNullable().alter();
        table.check(
          'CHAR_LENGTH(TRIM(created_by)) > 0',
          [],
          `${this.tableName}_created_by_nonempty`
        );
      });
    });
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropChecks(`${this.tableName}_created_by_nonempty`);
      table.dropColumn('updated_by');
      table.dropColumn('created_by');
      table.dropColumn('source');
    });
  }
}
