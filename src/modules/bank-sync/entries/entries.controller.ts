import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { BankStatementService } from '../bank-statement.service';
import { BankSyncGuard } from '../bank-sync.guard';
import { BANK_SYNC_SETTINGS, BankSyncSettings } from '../bank-sync.settings';
import { ActivateBankEntriesDto, BankActivationDto, BankBillDto } from '../dto/bank-activation.dto';
import { BankDecisionDto } from '../dto/bank-decision.dto';
import { BankPendingMovementDto } from '../dto/bank-movement.dto';
import { ActivationRepository } from './activation.repository';
import { DecisionsRepository } from './decisions.repository';

@ApiTags('Bank')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'JWT ausente ou invalido.' })
@ApiNotFoundResponse({ description: 'Funcao desligada ou indisponivel para este usuario.' })
@UseGuards(BankSyncGuard)
@Controller('bank')
export class EntriesController {
  constructor(
    private readonly activation: ActivationRepository,
    private readonly decisions: DecisionsRepository,
    private readonly statement: BankStatementService,
    // O guard só deixa passar quando a configuração existe.
    @Inject(BANK_SYNC_SETTINGS) private readonly settings: BankSyncSettings,
  ) {}

  @Get('activation')
  @ApiOperation({ summary: 'Contas que podem ser a fatura de um cartao conectado.' })
  @ApiOkResponse({ type: BankActivationDto })
  async getActivation(): Promise<BankActivationDto> {
    return {
      startDate: this.settings.startDate,
      bills: await this.activation.findBills(this.settings),
    };
  }

  @Post('activation')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Liga os lancamentos automaticos.' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'Ja estavam ligados.' })
  activate(@Body() dto: ActivateBankEntriesDto): Promise<void> {
    return this.activation.activate(this.settings, dto);
  }

  @Get('pending')
  @ApiOperation({ summary: 'Movimentos que esperam uma resposta, do mais antigo ao mais novo.' })
  @ApiOkResponse({ type: BankPendingMovementDto, isArray: true })
  getPending(): Promise<BankPendingMovementDto[]> {
    return this.statement.getPending(this.settings);
  }

  @Get('movements/:id/bills')
  @ApiOperation({ summary: 'Contas e recorrencias proximas que podem ser este movimento.' })
  @ApiOkResponse({ type: BankBillDto, isArray: true })
  getBills(@Param('id', ParseUUIDPipe) id: string): Promise<BankBillDto[]> {
    return this.decisions.findBills(this.settings, id);
  }

  @Patch('movements/:id/decision')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Registra o que a pessoa decidiu sobre um movimento.' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ description: 'Categoria, conta ou movimento que nao pode ser usado.' })
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: BankDecisionDto): Promise<void> {
    return this.decisions.decide(this.settings, id, dto);
  }
}
