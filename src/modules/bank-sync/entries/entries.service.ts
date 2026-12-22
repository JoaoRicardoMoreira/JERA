import { Injectable, Logger } from '@nestjs/common';

import { EntriesRepository } from './entries.repository';

@Injectable()
export class EntriesService {
  private readonly logger = new Logger(EntriesService.name);

  constructor(private readonly repository: EntriesRepository) {}

  /** Transforma em lançamentos o que chegou do banco. Não faz nada enquanto a pessoa não ligar. */
  async importEntries(userId: string): Promise<void> {
    const summary = await this.repository.apply(userId);

    if (summary) {
      const { counted, linked, ignored, review } = summary;
      this.logger.log(
        `Lancamentos: ${counted} contados (${linked} ligados ao que ja existia), ${ignored} sem contar, ${review} para revisar.`,
      );
    }
  }
}
