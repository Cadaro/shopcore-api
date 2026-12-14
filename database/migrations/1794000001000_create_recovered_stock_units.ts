import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('recovered_stock_units', (table) => {
      table.bigIncrements('id').unsigned().primary();
      table
        .bigInteger('stock_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('stocks')
        .onDelete('RESTRICT');
      table
        .bigInteger('order_detail_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('order_details')
        .onDelete('RESTRICT');
      table.integer('qty').unsigned().notNullable();
      table.enu('event_type', ['ORDER_CANCELED', 'RETURN']).notNullable();
      table.string('source_reference').notNullable();
      table.integer('reconciled_qty').unsigned().notNullable().defaultTo(0);
      table.string('created_by').notNullable().defaultTo('shopcore');
      table.timestamp('created_at').notNullable();
      table.timestamp('updated_at').notNullable();
      table.unique(['event_type', 'source_reference'], 'recovered_stock_source_unique');
      table.check('qty > 0', [], 'recovered_stock_qty_positive');
      table.check('reconciled_qty <= qty', [], 'recovered_stock_reconciled_qty_check');
    });
  }

  async down() {
    this.schema.dropTable('recovered_stock_units');
  }
}
