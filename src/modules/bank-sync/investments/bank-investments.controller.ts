import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { BankSyncGuard } from '../bank-sync.guard';
import { BANK_SYNC_SETTINGS, BankSyncSettings } from '../bank-sync.settings';
import { LinkBankInvestmentDto } from '../dto/bank-investment.dto';
import { BankInvestmentsRepository } from './bank-investments.repository';

@ApiTags('Bank')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'JWT ausente ou invalido.' })
@ApiNotFoundResponse({ description: 'Funcao desligada ou investimento inexistente.' })
@UseGuards(BankSyncGuard)
@Controller('bank/investments')
export class BankInvestmentsController {
  constructor(
    private readonly repository: BankInvestmentsRepository,
    // O guard só deixa passar quando a configuração existe.
    @Inject(BANK_SYNC_SETTINGS) private readonly settings: BankSyncSettings,
  ) {}

  @Patch(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Escolhe se o investimento conta em Investimentos ou em uma meta.' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'Meta que nao pode ser usada.' })
  link(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LinkBankInvestmentDto): Promise<void> {
    return this.repository.linkGoal(this.settings, id, dto.financialGoalId);
  }
}
