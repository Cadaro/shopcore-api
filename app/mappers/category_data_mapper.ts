import type Category from '#models/category';
import type { CategoryDeletedDto, CategoryDetailDto, CategoryDto } from '#types/category';

export default class CategoryDataMapper {
  mapCategoryModelToDto(category: Category): CategoryDto {
    return { id: category.id, name: category.name, parentId: category.parentId };
  }

  mapCategoryModelToDetailDto(category: Category): CategoryDetailDto {
    return {
      ...this.mapCategoryModelToDto(category),
      createdAt: category.createdAt,
      updatedAt: category.updatedAt,
    };
  }

  mapCategoryModelToDeletedDto(category: Category): CategoryDeletedDto {
    return { id: category.id };
  }
}
