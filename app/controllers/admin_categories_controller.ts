import AdminCategoryService from '#services/admin_category_service';
import {
  createCategoryValidator,
  parseCategoryId,
  updateCategoryValidator,
} from '#validators/category';
import { inject } from '@adonisjs/core';
import type { HttpContext } from '@adonisjs/core/http';

@inject()
export default class AdminCategoriesController {
  constructor(private categories: AdminCategoryService) {}

  async index({ response }: HttpContext) {
    const categories = await this.categories.list();
    return response.ok(categories);
  }

  async show({ params, response }: HttpContext) {
    const categoryId = parseCategoryId(params.categoryId);
    const category = await this.categories.show(categoryId);
    return response.ok(category);
  }

  async store({ request, response }: HttpContext) {
    const input = await request.validateUsing(createCategoryValidator);
    const category = await this.categories.create(input);
    return response.created(category);
  }

  async update({ params, request, response }: HttpContext) {
    const categoryId = parseCategoryId(params.categoryId);
    const input = await request.validateUsing(updateCategoryValidator);
    const updatedCategory = await this.categories.update(categoryId, input);
    return response.ok(updatedCategory);
  }

  async destroy({ params, response }: HttpContext) {
    const categoryId = parseCategoryId(params.categoryId);
    const deletedCategory = await this.categories.delete(categoryId);
    return response.ok(deletedCategory);
  }
}
