import type { DateTime } from 'luxon';

export type CategoryDto = {
  id: number;
  name: string;
  parentId: number | null;
};

export type CategoryDetailDto = CategoryDto & {
  createdAt: DateTime;
  updatedAt: DateTime;
};

export type CategoryCreateDto = {
  name: string;
  parentId?: number | null;
};

export type CategoryUpdateDto = Partial<CategoryCreateDto>;

export type CategoryDeletedDto = {
  id: number;
};
