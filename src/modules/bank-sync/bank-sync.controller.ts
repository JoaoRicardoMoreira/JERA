import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { PaginatedResult } from '../../common/interfaces/pagination.interface';
import { BankStatementService } from './bank-statement.service';
import { BankSyncGuard } from './bank-sync.guard';
import { BankSyncService } from './bank-sync.service';
import { BANK_SYNC_SETTINGS, BankSyncSettings } from './bank-sync.settings';
import { BankCommitmentsDto } from './dto/bank-commitments.dto';
import { BankMovementQueryDto } from './dto/bank-movement-query.dto';
import { BankMovementDto } from './dto/bank-movement.dto';
import { BankStatusDto, BankSyncStartedDto } from './dto/bank-status.dto';

@ApiTags('Bank')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'JWT ausente ou invalido.' })
@ApiNotFoundResponse({ description: 'Funcao desligada ou indisponivel para este usuario.' })
@UseGuards(BankSyncGuard)
@Controller('bank')
export class BankSyncController {
  constructor(
    private readonly bankSyncService: BankSyncService,
    private readonly bankStatementService: BankStatementService,
    // O guard só deixa passar quando a configuração existe.
    @Inject(BANK_SYNC_SETTINGS) private readonly settings: BankSyncSettings,
  ) {}

  @Get('status')
  @ApiOperation({ summary: 'Situacao da conexao bancaria, com contas e avisos.' })
  @ApiOkResponse({ type: BankStatusDto })
  getStatus(): Promise<BankStatusDto> {
    return this.bankStatementService.getStatus(this.settings);
  }

  @Post('sync')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Inicia a busca dos dados bancarios.',
    description: 'Responde logo; o andamento aparece em `GET /bank/status`.',
  })
  @ApiAcceptedResponse({ type: BankSyncStartedDto })
  sync(): Promise<BankSyncStartedDto> {
    return this.bankSyncService.start(this.settings);
  }

  @Get('commitments')
  @ApiOperation({ summary: 'Parcelas que ainda vao vencer, por mes.' })
  @ApiOkResponse({ type: BankCommitmentsDto })
  getCommitments(): Promise<BankCommitmentsDto> {
    return this.bankStatementService.getCommitments(this.settings);
  }

  @Get('movements')
  @ApiOperation({ summary: 'Movimentos de uma conta no mes, do mais recente ao mais antigo.' })
  @ApiOkResponse({ type: BankMovementDto, isArray: true })
  getMovements(@Query() query: BankMovementQueryDto): Promise<PaginatedResult<BankMovementDto>> {
    return this.bankStatementService.getMovements(this.settings, query);
  }
}
