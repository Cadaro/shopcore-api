import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  protected ordersTable = 'orders';

  async up() {
    this.defer(async (db) => {
      await db
        .from(this.ordersTable)
        .whereNull('cheapest_delivery_price')
        .update({ cheapest_delivery_price: 0 });
      await db.schema.alterTable(this.ordersTable, (table) => {
        table.decimal('cheapest_delivery_price', 14, 0).notNullable().alter();
      });
    });
  }

  async down() {
    this.schema.alterTable(this.ordersTable, (table) => {
      table.decimal('cheapest_delivery_price', 14, 0).nullable().alter();
    });
  }
}
