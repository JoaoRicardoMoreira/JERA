import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { CategoryEntity } from '../entities/category.entity';
import { CategoryUsage } from '../interfaces/category-repository.interface';

@Injectable()
export class CategoryValidator {
  ensureAuthenticatedUserId(userId: string | undefined): string {
    if (!userId) {
      throw new UnauthorizedException({
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Usuario autenticado nao encontrado no contexto da requisicao.',
      });
    }

    return userId;
  }

  ensureCategoryFound(category: CategoryEntity | null): CategoryEntity {
    if (!category) {
      throw new NotFoundException({
        code: 'CATEGORY_NOT_FOUND',
        message: 'Categoria não encontrada.',
      });
    }

    return category;
  }

  ensureNameAvailable(isTaken: boolean): void {
    if (isTaken) {
      throw new ConflictException({
        code: 'CATEGORY_ALREADY_EXISTS',
        message: 'Você já tem uma categoria com esse nome.',
      });
    }
  }

  /** Orçamentos não exigem substituta: são removidos junto com a categoria. */
  ensureNotInUse(usage: CategoryUsage): void {
    if (usage.transactions || usage.recurrences || usage.payables) {
      throw new ConflictException({
        code: 'CATEGORY_IN_USE',
        message: 'Escolha outra categoria para receber os lançamentos.',
      });
    }
  }

  ensureValidReplacement(category: CategoryEntity, replacement: CategoryEntity | null): void {
    if (!replacement || replacement.id === category.id || replacement.type !== category.type) {
      throw new UnprocessableEntityException({
        code: 'CATEGORY_INVALID_REPLACEMENT',
        message: 'Escolha outra categoria do mesmo tipo.',
      });
    }
  }
}
