import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { PayableStatus, RecurrenceStatus, TransactionType } from '@prisma/client';

import { saoPauloDayStart } from '../../../common/utils/sao-paulo-date.util';
import { normalizeText } from '../../../common/utils/text.util';
import { PrismaService } from '../../../database/prisma.service';
import { BankSyncSettings } from '../bank-sync.settings';
import { ActivateBankEntriesDto, BankInvoiceCandidateDto } from '../dto/bank-activation.dto';
import { applyEntries, ENTRIES_TIMEOUT_MS } from './entries.repository';
import { nextDueDate } from './entry-candidates';
import { lockEntries } from './entry-links';

const DAY_MS = 24 * 60 * 60 * 1000;
// A fatura já paga também soma com as compras, pelo lançamento que o pagamento criou.
const OPEN_OR_PAID = { in: [PayableStatus.PENDING, PayableStatus.PAID] };

@Injectable()
export class ActivationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Despesas que continuam depois da data de início e podem ser a fatura de um cartão conectado. */
  async findBills({
    userId,
    itemIds,
    startDate,
  }: BankSyncSettings): Promise<BankInvoiceCandidateDto[]> {
    const start = new Date(startDate);
    const [recurrences, payables, cards] = await Promise.all([
      this.prisma.recurrence.findMany({
        where: {
          userId,
          type: TransactionType.EXPENSE,
          status: RecurrenceStatus.ACTIVE,
          deletedAt: null,
          OR: [{ endDate: null }, { endDate: { gte: start } }],
        },
        orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.payable.findMany({
        where: { userId, status: OPEN_OR_PAID, deletedAt: null, dueDate: { gte: start } },
        orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.bankAccount.findMany({
        where: { type: 'CREDIT', connection: { userId, itemId: { in: itemIds } } },
        select: { name: true },
      }),
    ]);
    const names = ['fatura', 'cartao', ...cards.map(({ name }) => normalizeText(name))];
    const looksLikeInvoice = (description: string) =>
      names.some((name) => name && normalizeText(description).includes(name));
    const listed = new Set(recurrences.map(({ id }) => id));

    return [
      ...recurrences.map((recurrence) => {
        const description = recurrence.description?.trim() || 'Despesa recorrente';

        return {
          kind: 'RECURRENCE' as const,
          id: recurrence.id,
          description,
          amount: recurrence.amount.toFixed(2),
          dueDate: nextDueDate(recurrence, start),
          looksLikeInvoice: looksLikeInvoice(description),
          paid: false,
        };
      }),
      ...payables
        .filter(({ recurrenceId }) => !recurrenceId || !listed.has(recurrenceId))
        .map((payable) => ({
          kind: 'PAYABLE' as const,
          id: payable.id,
          description: payable.description,
          amount: payable.amount.toFixed(2),
          dueDate: payable.dueDate,
          looksLikeInvoice: looksLikeInvoice(payable.description),
          paid: payable.status === PayableStatus.PAID,
        })),
    ];
  }

  /** Encerra as faturas marcadas, para não somarem com as compras, e faz a primeira importação. */
  async activate(settings: BankSyncSettings, dto: ActivateBankEntriesDto): Promise<void> {
    const { userId, startDate } = settings;
    const start = new Date(startDate);
    const recurrenceIds = [...new Set(dto.recurrenceIds)];
    const payableIds = [...new Set(dto.payableIds)];

    await this.prisma.$transaction(
      async (tx) => {
        await lockEntries(tx, userId);
        await tx.bankSync.createMany({ data: [{ userId }], skipDuplicates: true });
        const { count } = await tx.bankSync.updateMany({
          where: { userId, entriesFrom: null },
          data: { entriesFrom: saoPauloDayStart(startDate) },
        });

        if (!count) {
          throw new ConflictException({
            code: 'BANK_ENTRIES_ALREADY_ACTIVE',
            message: 'Os lançamentos automáticos já estão ligados.',
          });
        }

        const ended = await tx.recurrence.updateMany({
          where: {
            id: { in: recurrenceIds },
            userId,
            type: TransactionType.EXPENSE,
            deletedAt: null,
          },
          // Meio-dia da véspera: o mês anterior ainda vale, o do início já não.
          data: { endDate: new Date(start.getTime() - DAY_MS / 2) },
        });
        const available = { userId, status: OPEN_OR_PAID, deletedAt: null };
        const known = await tx.payable.count({ where: { ...available, id: { in: payableIds } } });

        if (ended.count !== recurrenceIds.length || known !== payableIds.length) {
          throw new BadRequestException({
            code: 'BANK_BILL_NOT_AVAILABLE',
            message: 'Alguma conta marcada mudou. Abra a janela de novo.',
          });
        }

        const invoices = await tx.payable.findMany({
          where: {
            ...available,
            dueDate: { gte: start },
            OR: [{ id: { in: payableIds } }, { recurrenceId: { in: recurrenceIds } }],
          },
          select: { id: true, transactionId: true },
        });
        await tx.transaction.updateMany({
          where: {
            id: { in: invoices.flatMap(({ transactionId }) => transactionId ?? []) },
            deletedAt: null,
          },
          data: { deletedAt: new Date() },
        });
        await tx.payable.updateMany({
          where: { id: { in: invoices.map(({ id }) => id) } },
          data: { status: PayableStatus.CANCELLED, paidAt: null, transactionId: null },
        });
        await applyEntries(tx, userId);
      },
      { timeout: ENTRIES_TIMEOUT_MS },
    );
  }
}
