import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { RequestUser } from '../../common/interfaces/request-user.interface';
import { Permission } from '../auth/entities/permission.enum';
import { DashboardQueryDto } from '../dashboard/dto/dashboard-query.dto';
import { OverviewResponseDto } from './dto/overview-response.dto';
import { OverviewService } from './overview.service';

@ApiTags('Overview')
@ApiBearerAuth()
@Controller('overview')
export class OverviewController {
  constructor(private readonly overviewService: OverviewService) {}

  @Get()
  @Permissions(
    Permission.DASHBOARD_READ,
    Permission.TRANSACTIONS_READ,
    Permission.GOALS_MANAGE,
    Permission.RECURRENCES_MANAGE,
    Permission.FINANCIAL_GOALS_MANAGE,
    Permission.PAYABLES_MANAGE,
    Permission.INVESTMENTS_READ,
  )
  @ApiOperation({
    summary: 'Retorna todos os dados do periodo usados pelo frontend web.',
    description: 'Endpoint BFF que substitui as consultas separadas feitas a cada tela.',
  })
  @ApiOkResponse({ type: OverviewResponseDto })
  @ApiBadRequestResponse({ description: 'Query string invalida ou fora das regras de validacao.' })
  @ApiUnauthorizedResponse({ description: 'JWT ausente, invalido ou usuario sem contexto.' })
  @ApiForbiddenResponse({ description: 'Usuario autenticado sem as permissoes necessarias.' })
  getOverview(
    @CurrentUser() user: RequestUser,
    @Query() query: DashboardQueryDto,
  ): Promise<OverviewResponseDto> {
    return this.overviewService.getOverview(user.id, query);
  }
}
