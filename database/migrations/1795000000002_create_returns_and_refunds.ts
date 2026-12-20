import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('order_details', (table) => {
      table.string('sku', 20).nullable();
    });
    this.defer(async (db) => {
      await db.rawQuery(
        'UPDATE order_details od INNER JOIN stocks s ON s.item_id = od.item_id SET od.sku = s.sku WHERE od.sku IS NULL'
      );
      if (await db.from('order_details').whereNull('sku').first()) {
        throw new Error(
          'Cannot create return SKU snapshots for order details without a matching stock SKU'
        );
      }
      await db.schema.alterTable('order_details', (table) => {
        table.string('sku', 20).notNullable().alter();
      });
    });
    this.schema.alterTable('payments', (table) => {
      table.string('created_by', 255).nullable().references('uuid').inTable('users');
      table.string('updated_by', 255).nullable().references('uuid').inTable('users');
    });

    this.schema.createTable('returns', (table) => {
      table.string('return_id', 36).primary();
      table.string('order_id', 255).notNullable().references('order_id').inTable('orders');
      table.string('idempotency_key', 255).notNullable();
      table.string('created_by', 255).notNullable().references('uuid').inTable('users');
      table.string('updated_by', 255).nullable().references('uuid').inTable('users');
      table
        .enu('status', ['REQUESTED', 'APPROVED', 'REJECTED', 'REFUNDED'])
        .notNullable()
        .defaultTo('REQUESTED');
      table.timestamp('processed_at').nullable();
      table.timestamp('created_at').notNullable();
      table.timestamp('updated_at').notNullable();
      table.index(['order_id', 'status'], 'returns_order_status_index');
      table.index(['created_by', 'created_at'], 'returns_customer_created_index');
      table.unique(['order_id', 'idempotency_key'], 'returns_order_idempotency_unique');
    });

    this.schema.createTable('return_items', (table) => {
      table.bigIncrements('id').unsigned().primary();
      table.string('return_id', 36).notNullable().references('return_id').inTable('returns');
      table.string('order_id', 255).notNullable().references('order_id').inTable('orders');
      table
        .bigInteger('order_detail_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('order_details');
      table.string('item_id', 255).notNullable();
      table.string('sku', 20).notNullable();
      table.integer('submitted_qty').unsigned().notNullable();
      table.integer('accepted_qty').unsigned().notNullable().defaultTo(0);
      table.integer('rejected_qty').unsigned().notNullable().defaultTo(0);
      table.unique(['return_id', 'order_detail_id'], 'return_items_request_detail_unique');
      table.index(['order_detail_id'], 'return_items_detail_index');
      table.check('submitted_qty > 0', [], 'return_items_submitted_positive');
      table.check(
        'accepted_qty + rejected_qty <= submitted_qty',
        [],
        'return_items_inspected_within_submitted'
      );
    });

    this.schema.createTable('refunds', (table) => {
      table.bigIncrements('id').unsigned().primary();
      table.string('refund_id', 36).notNullable().unique();
      table.string('order_id', 255).notNullable().references('order_id').inTable('orders');
      table.bigInteger('payment_id').unsigned().nullable().references('id').inTable('payments');
      table.string('return_id', 36).nullable().references('return_id').inTable('returns');
      table.string('idempotency_key', 255).notNullable();
      table.string('provider', 50).notNullable();
      table.string('provider_reference', 255).nullable();
      table.string('reason', 50).notNullable();
      table.bigInteger('amount').unsigned().notNullable();
      table.bigInteger('item_amount').unsigned().notNullable().defaultTo(0);
      table.bigInteger('delivery_amount').unsigned().notNullable().defaultTo(0);
      table.string('currency', 3).notNullable();
      table
        .enu('status', [
          'PENDING',
          'PROCESSING',
          'SUCCEEDED',
          'FAILED',
          'SIMULATED',
          'MANUAL_PENDING',
          'MANUAL_SUCCEEDED',
          'UNKNOWN',
        ])
        .notNullable();
      table.boolean('customer_contact_required').notNullable().defaultTo(false);
      table.string('created_by', 255).notNullable().references('uuid').inTable('users');
      table.string('updated_by', 255).nullable().references('uuid').inTable('users');
      table.timestamp('confirmed_at').nullable();
      table.timestamp('created_at').notNullable();
      table.timestamp('updated_at').notNullable();
      table.unique(['order_id', 'idempotency_key'], 'refunds_order_idempotency_unique');
      table.index(['order_id', 'status'], 'refunds_order_status_index');
      table.check('amount > 0', [], 'refunds_amount_positive');
      table.check('item_amount + delivery_amount = amount', [], 'refunds_amount_components');
    });
  }

  async down() {
    this.schema.dropTable('refunds');
    this.schema.dropTable('return_items');
    this.schema.dropTable('returns');
    this.schema.alterTable('payments', (table) => {
      table.dropForeign('created_by');
      table.dropForeign('updated_by');
      table.dropColumns('created_by', 'updated_by');
    });
    this.schema.alterTable('order_details', (table) => {
      table.dropColumn('sku');
    });
  }
}
