import vine from '@vinejs/vine';
import { DomainRuleException } from '#exceptions/domain_exception';

const name = vine.string().trim().minLength(1).maxLength(100);
const parentId = vine.number({ strict: true }).positive().withoutDecimals().nullable();

export const createCategoryValidator = vine.create(
  vine.object({ name, parentId: parentId.clone().optional() })
);

export const updateCategoryValidator = vine.create(
  vine.object({ name: name.clone().optional(), parentId: parentId.clone().optional() })
);

export function parseCategoryId(value: unknown): number {
  const id = typeof value === 'string' && /^[1-9]\d*$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new DomainRuleException('Invalid category ID', [
      { field: 'categoryId', rule: 'format', message: 'Expected a positive integer' },
    ]);
  }
  return id;
}
