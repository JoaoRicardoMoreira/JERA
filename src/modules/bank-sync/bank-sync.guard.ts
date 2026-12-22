import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Request } from 'express';

import { RequestUser } from '../../common/interfaces/request-user.interface';
import { BANK_SYNC_SETTINGS, BankSyncSettings } from './bank-sync.settings';

/** Só a conta configurada usa o extrato; para as demais, é como se a rota não existisse. */
@Injectable()
export class BankSyncGuard implements CanActivate {
  constructor(@Inject(BANK_SYNC_SETTINGS) private readonly settings: BankSyncSettings | null) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request & { user?: RequestUser }>();

    if (!this.settings || request.user?.id !== this.settings.userId) {
      throw new NotFoundException(`Cannot ${request.method} ${request.originalUrl}`);
    }

    return true;
  }
}
