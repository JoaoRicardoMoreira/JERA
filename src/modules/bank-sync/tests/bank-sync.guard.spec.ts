import { ExecutionContext, NotFoundException } from '@nestjs/common';

import { BankSyncController } from '../bank-sync.controller';
import { BankSyncGuard } from '../bank-sync.guard';
import { BankSyncSettings } from '../bank-sync.settings';
import { EntriesController } from '../entries/entries.controller';

const settings = { userId: 'owner' } as BankSyncSettings;
const contextFor = (userId?: string) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({
        method: 'GET',
        originalUrl: '/api/v1/bank/status',
        user: userId ? { id: userId } : undefined,
      }),
    }),
  }) as unknown as ExecutionContext;

describe('BankSyncGuard', () => {
  it.each([BankSyncController, EntriesController])('protects every route of %p', (controller) => {
    expect(Reflect.getMetadata('__guards__', controller)).toEqual([BankSyncGuard]);
  });

  it('lets the configured user in', () => {
    expect(new BankSyncGuard(settings).canActivate(contextFor('owner'))).toBe(true);
  });

  it.each([
    ['another user', settings, 'someone'],
    ['nobody', settings, undefined],
    ['anyone when the feature is off', null, 'owner'],
  ])('answers %s like a route that does not exist', (_name, current, userId) => {
    const attempt = () => new BankSyncGuard(current).canActivate(contextFor(userId));

    expect(attempt).toThrow(NotFoundException);
    expect(attempt).toThrow('Cannot GET /api/v1/bank/status');
  });
});
