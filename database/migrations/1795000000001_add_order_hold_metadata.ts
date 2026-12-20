import { BaseSchema } from '@adonisjs/lucid/schema';

export default class extends BaseSchema {
  protected tableName = 'order_histories';

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table
        .enum('hold_reason', [
          'ORDER_ISSUE',
          'LABEL_ISSUE',
          'STOCK_ISSUE',
          'ADDRESS_ISSUE',
          'OTHER',
        ])
        .nullable();
      table.text('comment').nullable();
      table.index(['order_id', 'hold_reason'], 'order_histories_hold_reason_idx');
    });
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropIndex(['order_id', 'hold_reason'], 'order_histories_hold_reason_idx');
      table.dropColumn('comment');
      table.dropColumn('hold_reason');
    });
  }
}
