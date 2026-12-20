import { BaseSchema } from '@adonisjs/lucid/schema';
import { CountryCode } from '#types/enum/country_code';

export default class extends BaseSchema {
  protected optionsTable = 'delivery_options';
  protected ordersTable = 'orders';

  async up() {
    this.schema.createTable(this.optionsTable, (table) => {
      table.increments('id').primary();
      table.string('courier', 50).notNullable();
      table.string('method', 20).notNullable();
      table.string('country_code', 2).notNullable();
      table.decimal('price', 14, 0).notNullable();
      table.string('currency', 3).notNullable();
      table.float('vat_rate', 5, 2).notNullable();
      table.boolean('is_available').notNullable().defaultTo(true);
      table.specificType(
        'available_key',
        'TINYINT GENERATED ALWAYS AS (CASE WHEN is_available = 1 THEN 1 ELSE NULL END) STORED'
      );
      table.unique(
        ['courier', 'method', 'country_code', 'available_key'],
        'delivery_options_active_unique'
      );
      table.string('created_by').nullable();
      table.string('updated_by').nullable();
      table.timestamp('created_at');
      table.timestamp('updated_at');
      table.check('price >= 0');
      table.check('vat_rate >= 0');
      table.check("method IN ('HOME_DELIVERY', 'PICKUP_POINT', 'PERSONAL_PICKUP')");
      table.check("currency IN ('EUR', 'CHF', 'DKK', 'GBP', 'NOK', 'PLN', 'SEK')");
      table.check(
        `country_code IN (${Object.values(CountryCode)
          .map((code) => `'${code}'`)
          .join(', ')})`
      );
      table.check('is_available IN (0, 1)');
    });
    this.schema.alterTable(this.ordersTable, (table) => {
      table.integer('delivery_option_id').unsigned().nullable();
      table.decimal('cheapest_delivery_price', 14, 0).nullable();
    });
    this.defer(async (db) => {
      await db.from(this.ordersTable).update({
        delivery_option_id: 0,
        cheapest_delivery_price: db.raw('delivery_price'),
      });
      await db.schema.alterTable(this.ordersTable, (table) => {
        table.integer('delivery_option_id').unsigned().notNullable().alter();
      });
    });
  }

  async down() {
    this.schema.alterTable(this.ordersTable, (table) => {
      table.dropColumns('delivery_option_id', 'cheapest_delivery_price');
    });
    this.schema.dropTable(this.optionsTable);
  }
}
