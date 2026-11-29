import Category from '#models/category';
import type { TransactionClientContract } from '@adonisjs/lucid/types/database';

export async function lockDefaultCategoryId(trx: TransactionClientContract): Promise<number> {
  // Serialize hierarchy and assignment mutations before locking individual stocks.
  const category = await Category.query({ client: trx })
    .where('is_default', true)
    .forUpdate()
    .firstOrFail();
  return category.id;
}
