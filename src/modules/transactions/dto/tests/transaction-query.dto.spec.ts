import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { TransactionQueryDto } from '../transaction-query.dto';

describe('TransactionQueryDto', () => {
  const build = (input: { search?: string; categoryId?: string }) =>
    plainToInstance(TransactionQueryDto, { month: '7', year: '2026', ...input });

  it.each([
    [{}, undefined],
    [{ search: '   ' }, undefined],
    [{ search: ' uber ' }, 'uber'],
  ])('accepts %p', async (input, search) => {
    const dto = build(input);

    expect(await validate(dto)).toHaveLength(0);
    expect(dto.search).toBe(search);
  });

  it.each(['none', '6d7f1e72-6b30-49d2-bbb0-5e2dbf0e5b67'])(
    'accepts category %s',
    async (categoryId) => {
      expect(await validate(build({ categoryId }))).toHaveLength(0);
    },
  );

  it.each([{ categoryId: 'abc' }, { search: 'a'.repeat(101) }])('rejects %p', async (input) => {
    expect(await validate(build(input))).toHaveLength(1);
  });
});
