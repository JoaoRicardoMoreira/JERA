import { TransactionType } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { CreateCategoryDto } from '../create-category.dto';

describe('CreateCategoryDto', () => {
  const build = (input: Record<string, unknown>) =>
    plainToInstance(CreateCategoryDto, { type: TransactionType.EXPENSE, ...input });

  it('normalizes spaces in the name', async () => {
    const dto = build({ name: '  Casa   nova ' });

    expect(await validate(dto)).toHaveLength(0);
    expect(dto.name).toBe('Casa nova');
  });

  it.each([
    ['blank name', { name: '   ' }],
    ['name over 80 characters', { name: 'a'.repeat(81) }],
    ['missing name', {}],
    ['unknown type', { name: 'Casa', type: 'X' }],
  ])('rejects %s', async (_case, input) => {
    expect(await validate(build(input))).toHaveLength(1);
  });
});
