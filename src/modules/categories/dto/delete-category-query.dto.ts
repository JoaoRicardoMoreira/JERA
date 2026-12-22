import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class DeleteCategoryQueryDto {
  @ApiPropertyOptional({
    description: 'Categoria do mesmo tipo que recebe os registros da excluida.',
    example: '6d7f1e72-6b30-49d2-bbb0-5e2dbf0e5b67',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  replacementId?: string;
}
