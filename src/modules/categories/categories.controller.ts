import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestUser } from '../../common/interfaces/request-user.interface';
import { CategoriesService } from './categories.service';
import { CategoryResponseDto } from './dto/category-response.dto';
import { CategoryUsageDto } from './dto/category-usage.dto';
import { CreateCategoryDto } from './dto/create-category.dto';
import { DeleteCategoryQueryDto } from './dto/delete-category-query.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { CategoryValidator } from './validators/category.validator';

@ApiTags('Categories')
@Controller('categories')
export class CategoriesController {
  constructor(
    private readonly categoriesService: CategoriesService,
    private readonly categoryValidator: CategoryValidator,
  ) {}

  @Get()
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Lista categorias financeiras do usuario autenticado.',
    description:
      'Endpoint protegido por JWT. Retorna apenas categorias ativas pertencentes ao usuario autenticado.',
  })
  @ApiOkResponse({ type: CategoryResponseDto, isArray: true })
  @ApiUnauthorizedResponse({ description: 'JWT ausente, invalido ou usuario sem contexto.' })
  async listCategories(@CurrentUser() user?: RequestUser): Promise<CategoryResponseDto[]> {
    const userId = this.categoryValidator.ensureAuthenticatedUserId(user?.id);

    return this.categoriesService.listByUser(userId);
  }

  @Post()
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Cria uma categoria para o usuario autenticado.',
    description: 'Se houver uma categoria excluida com o mesmo nome e tipo, ela e restaurada.',
  })
  @ApiCreatedResponse({ type: CategoryResponseDto })
  @ApiBadRequestResponse({ description: 'Payload invalido ou fora das regras de validacao.' })
  @ApiUnauthorizedResponse({ description: 'JWT ausente, invalido ou usuario sem contexto.' })
  @ApiConflictResponse({ description: 'Ja existe uma categoria ativa com nome equivalente.' })
  async createCategory(
    @CurrentUser() user: RequestUser | undefined,
    @Body() dto: CreateCategoryDto,
  ): Promise<CategoryResponseDto> {
    const userId = this.categoryValidator.ensureAuthenticatedUserId(user?.id);

    return this.categoriesService.create(userId, dto);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Renomeia uma categoria do usuario autenticado.' })
  @ApiOkResponse({ type: CategoryResponseDto })
  @ApiBadRequestResponse({ description: 'Payload ou parametro `id` invalido.' })
  @ApiUnauthorizedResponse({ description: 'JWT ausente, invalido ou usuario sem contexto.' })
  @ApiNotFoundResponse({ description: 'Categoria nao encontrada no escopo do usuario.' })
  @ApiConflictResponse({ description: 'Ja existe uma categoria ativa com nome equivalente.' })
  async renameCategory(
    @CurrentUser() user: RequestUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ): Promise<CategoryResponseDto> {
    const userId = this.categoryValidator.ensureAuthenticatedUserId(user?.id);

    return this.categoriesService.rename(userId, id, dto);
  }

  @Get(':id/usage')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Conta os registros ativos que usam a categoria.' })
  @ApiOkResponse({ type: CategoryUsageDto })
  @ApiBadRequestResponse({ description: 'Parametro `id` invalido; esperado UUID.' })
  @ApiUnauthorizedResponse({ description: 'JWT ausente, invalido ou usuario sem contexto.' })
  @ApiNotFoundResponse({ description: 'Categoria nao encontrada no escopo do usuario.' })
  async getCategoryUsage(
    @CurrentUser() user: RequestUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CategoryUsageDto> {
    const userId = this.categoryValidator.ensureAuthenticatedUserId(user?.id);

    return this.categoriesService.getUsage(userId, id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Exclui uma categoria via soft delete.',
    description:
      'Move lancamentos, recorrencias e contas a pagar para a substituta e remove os orcamentos.',
  })
  @ApiNoContentResponse({ description: 'Categoria excluida com sucesso.' })
  @ApiBadRequestResponse({ description: 'Parametro `id` ou `replacementId` invalido.' })
  @ApiUnauthorizedResponse({ description: 'JWT ausente, invalido ou usuario sem contexto.' })
  @ApiNotFoundResponse({ description: 'Categoria nao encontrada no escopo do usuario.' })
  @ApiConflictResponse({ description: 'Categoria em uso e sem substituta informada.' })
  @ApiUnprocessableEntityResponse({ description: 'Substituta inexistente ou de outro tipo.' })
  async deleteCategory(
    @CurrentUser() user: RequestUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: DeleteCategoryQueryDto,
  ): Promise<void> {
    const userId = this.categoryValidator.ensureAuthenticatedUserId(user?.id);

    await this.categoriesService.remove(userId, id, query.replacementId);
  }
}
