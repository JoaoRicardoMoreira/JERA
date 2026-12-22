import { CategoryResponseDto } from '../dto/category-response.dto';
import { CategoryUsageDto } from '../dto/category-usage.dto';
import { CreateCategoryDto } from '../dto/create-category.dto';
import { UpdateCategoryDto } from '../dto/update-category.dto';

export const CATEGORIES_SERVICE = Symbol('CATEGORIES_SERVICE');

export interface CategoryService {
  listByUser(userId: string): Promise<CategoryResponseDto[]>;
  create(userId: string, dto: CreateCategoryDto): Promise<CategoryResponseDto>;
  rename(userId: string, categoryId: string, dto: UpdateCategoryDto): Promise<CategoryResponseDto>;
  getUsage(userId: string, categoryId: string): Promise<CategoryUsageDto>;
  remove(userId: string, categoryId: string, replacementId?: string): Promise<void>;
}
