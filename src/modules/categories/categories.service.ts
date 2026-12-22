import { Inject, Injectable } from '@nestjs/common';

import { normalizeText } from '../../common/utils/text.util';
import { CategoryResponseDto } from './dto/category-response.dto';
import { CategoryUsageDto } from './dto/category-usage.dto';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { CategoryEntity } from './entities/category.entity';
import {
  CATEGORIES_REPOSITORY,
  CategoryRepository,
} from './interfaces/category-repository.interface';
import { CategoryService } from './interfaces/category-service.interface';
import { CategoryMapper } from './mapper/category.mapper';
import { CategoryValidator } from './validators/category.validator';

@Injectable()
export class CategoriesService implements CategoryService {
  constructor(
    @Inject(CATEGORIES_REPOSITORY)
    private readonly categoriesRepository: CategoryRepository,
    private readonly categoryValidator: CategoryValidator,
  ) {}

  async listByUser(userId: string): Promise<CategoryResponseDto[]> {
    const categories = await this.categoriesRepository.findManyByUserId(userId);

    return categories.map(CategoryMapper.toResponse);
  }

  async create(userId: string, dto: CreateCategoryDto): Promise<CategoryResponseDto> {
    const name = normalizeText(dto.name);
    const sameName = (
      await this.categoriesRepository.findByTypeIncludingDeleted(userId, dto.type)
    ).filter((category) => normalizeText(category.name) === name);

    this.categoryValidator.ensureNameAvailable(sameName.some((category) => !category.deletedAt));

    // Só restam excluídas; a de nome idêntico ocupa o índice único e tem prioridade.
    const deleted = sameName.find((category) => category.name === dto.name) ?? sameName[0];
    const category = deleted
      ? await this.categoriesRepository.restore(deleted, dto.name)
      : await this.categoriesRepository.create({ userId, name: dto.name, type: dto.type });

    return CategoryMapper.toResponse(category);
  }

  async rename(
    userId: string,
    categoryId: string,
    dto: UpdateCategoryDto,
  ): Promise<CategoryResponseDto> {
    const category = await this.findCategory(userId, categoryId);
    const name = normalizeText(dto.name);
    const sameType = await this.categoriesRepository.findByTypeIncludingDeleted(
      userId,
      category.type,
    );

    this.categoryValidator.ensureNameAvailable(
      sameType.some(
        (other) =>
          other.id !== category.id && !other.deletedAt && normalizeText(other.name) === name,
      ),
    );

    return CategoryMapper.toResponse(await this.categoriesRepository.rename(category, dto.name));
  }

  async getUsage(userId: string, categoryId: string): Promise<CategoryUsageDto> {
    await this.findCategory(userId, categoryId);

    return this.categoriesRepository.countUsage(userId, categoryId);
  }

  async remove(userId: string, categoryId: string, replacementId?: string): Promise<void> {
    const category = await this.findCategory(userId, categoryId);

    if (replacementId) {
      this.categoryValidator.ensureValidReplacement(
        category,
        await this.categoriesRepository.findActiveById(userId, replacementId),
      );
    } else {
      this.categoryValidator.ensureNotInUse(
        await this.categoriesRepository.countUsage(userId, categoryId),
      );
    }

    await this.categoriesRepository.remove(userId, categoryId, replacementId);
  }

  private async findCategory(userId: string, categoryId: string): Promise<CategoryEntity> {
    return this.categoryValidator.ensureCategoryFound(
      await this.categoriesRepository.findActiveById(userId, categoryId),
    );
  }
}
