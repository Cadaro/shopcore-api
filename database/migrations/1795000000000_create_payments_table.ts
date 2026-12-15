import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('payments', (table) => {
      table.bigIncrements('id').unsigned().primary();
      table
        .string('order_id', 255)
        .notNullable()
        .references('order_id')
        .inTable('orders')
        .onDelete('RESTRICT');
      table.string('provider', 50).notNullable();
      table.string('provider_reference', 255).nullable();
      table.string('idempotency_key', 255).notNullable();
      table.bigInteger('amount').unsigned().notNullable();
      table.string('currency', 3).notNullable();
      table.enu('status', ['pending', 'succeeded', 'declined', 'failed', 'refunded']).notNullable();
      table.timestamp('created_at').notNullable();
      table.timestamp('updated_at').notNullable();
      table.unique(['order_id', 'idempotency_key'], 'payments_order_idempotency_unique');
      table.index(['order_id', 'status'], 'payments_order_status_index');
      table.check('amount > 0', [], 'payments_amount_positive');
      table.unique(['provider', 'provider_reference'], 'payments_provider_reference_unique');
    });

    this.schema.createTable('payment_webhook_events', (table) => {
      table.bigIncrements('id').unsigned().primary();
      table
        .bigInteger('payment_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('payments')
        .onDelete('RESTRICT');
      table.string('provider', 50).notNullable();
      table.string('event_id', 255).notNullable();
      table.timestamp('created_at').notNullable();
      table.unique(['provider', 'event_id'], 'payment_webhook_provider_event_unique');
    });
  }

  async down() {
    this.schema.dropTable('payment_webhook_events');
    this.schema.dropTable('payments');
  }
}
