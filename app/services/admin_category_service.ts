import Category from '#models/category';
import CategoryDataMapper from '#mappers/category_data_mapper';
import { lockDefaultCategoryId } from '#common/category_lock';
import { ConflictException, NotFoundException } from '#exceptions/domain_exception';
import type {
  CategoryCreateDto,
  CategoryDeletedDto,
  CategoryDetailDto,
  CategoryDto,
  CategoryUpdateDto,
} from '#types/category';
import db from '@adonisjs/lucid/services/db';
import type { TransactionClientContract } from '@adonisjs/lucid/types/database';

export default class AdminCategoryService {
  private categoryDataMapper = new CategoryDataMapper();

  async list(): Promise<CategoryDto[]> {
    const categories = await Category.query().orderBy('id');
    return categories.map((category) => this.categoryDataMapper.mapCategoryModelToDto(category));
  }

  async show(id: number): Promise<CategoryDetailDto> {
    const category = await this.find(id);
    return this.categoryDataMapper.mapCategoryModelToDetailDto(category);
  }

  async create(input: CategoryCreateDto): Promise<CategoryDto> {
    return db.transaction(async (trx) => {
      await lockDefaultCategoryId(trx);
      if (input.parentId !== undefined && input.parentId !== null)
        await this.find(input.parentId, trx);
      const category = await Category.create(
        { name: input.name, parentId: input.parentId ?? null },
        { client: trx }
      );
      return this.categoryDataMapper.mapCategoryModelToDto(category);
    });
  }

  async update(id: number, input: CategoryUpdateDto): Promise<CategoryDto> {
    return db.transaction(async (trx) => {
      const defaultCategoryId = await lockDefaultCategoryId(trx);
      const category = await this.find(id, trx);
      if (id === defaultCategoryId && input.name !== undefined && input.name !== category.name) {
        throw new ConflictException('The default category cannot be renamed');
      }
      if (input.parentId !== undefined) {
        if (id === defaultCategoryId && input.parentId !== null) {
          throw new ConflictException('The default category must remain a root category');
        }
        let parentId = input.parentId;
        while (parentId !== null) {
          if (parentId === id)
            throw new ConflictException('Category hierarchy cannot contain cycles');
          const parent = await this.find(parentId, trx);
          parentId = parent.parentId;
        }
        category.parentId = input.parentId;
      }
      if (input.name !== undefined) category.name = input.name;
      await category.save();
      return this.categoryDataMapper.mapCategoryModelToDto(category);
    });
  }

  async delete(id: number): Promise<CategoryDeletedDto> {
    return db.transaction(async (trx) => {
      const defaultCategoryId = await lockDefaultCategoryId(trx);
      const category = await this.find(id, trx);
      if (category.id === defaultCategoryId) {
        throw new ConflictException('The default category cannot be deleted');
      }
      if (await Category.query({ client: trx }).where('parent_id', id).first()) {
        throw new ConflictException('Category with children cannot be deleted');
      }
      const assignments: Array<{ stock_id: number }> = await trx
        .from('stock_categories')
        .select('stock_id')
        .where('category_id', id)
        .orderBy('stock_id');
      const stockIds = assignments.map((row) => row.stock_id);
      if (stockIds.length) {
        await trx.from('stocks').whereIn('id', stockIds).orderBy('id').forUpdate();
        await trx.from('stock_categories').where('category_id', id).delete();
        const remaining: Array<{ stock_id: number }> = await trx
          .from('stock_categories')
          .select('stock_id')
          .whereIn('stock_id', stockIds);
        const withCategories = new Set(remaining.map((row) => row.stock_id));
        const withoutCategories = stockIds.filter((stockId) => !withCategories.has(stockId));
        if (withoutCategories.length) {
          await trx.table('stock_categories').insert(
            withoutCategories.map((stockId) => ({
              stock_id: stockId,
              category_id: defaultCategoryId,
            }))
          );
        }
        await trx.from('stocks').whereIn('id', stockIds).increment('version', 1);
      }
      const deletedCategory = this.categoryDataMapper.mapCategoryModelToDeletedDto(category);
      await category.delete();
      return deletedCategory;
    });
  }

  private async find(id: number, trx?: TransactionClientContract): Promise<Category> {
    const category = await Category.query(trx ? { client: trx } : {})
      .where('id', id)
      .first();
    if (!category) throw new NotFoundException(`Category ${id} not found`);
    return category;
  }
}
