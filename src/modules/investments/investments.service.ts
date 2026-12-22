import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import {
  BankInvestmentsReader,
  BankPosition,
} from '../bank-sync/investments/bank-investments.reader';
import { investedAt, MonthPeriod } from '../bank-sync/investments/bank-values';
import {
  Contribution,
  ContributionsService,
  sumContributions,
} from '../contributions/contributions.service';
import { InvestmentQueryDto } from './dto/investment-query.dto';
import {
  InvestmentContributionResponseDto,
  InvestmentOverviewResponseDto,
} from './dto/investment-response.dto';
import { UpsertInvestmentContributionDto } from './dto/upsert-investment-contribution.dto';
import { InvestmentContributionEntity } from './entities/investment-contribution.entity';
import {
  INVESTMENTS_REPOSITORY,
  InvestmentRepository,
} from './interfaces/investment-repository.interface';
import { InvestmentService } from './interfaces/investment-service.interface';
import { SELIC_RATE_PROVIDER, SelicRateProvider } from './interfaces/selic-rate-provider.interface';
import { InvestmentMapper, InvestmentTimelinePoint } from './mapper/investment.mapper';
import { InvestmentValidator } from './validators/investment.validator';

const MONTH_SHORT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

@Injectable()
export class InvestmentsService implements InvestmentService {
  constructor(
    @Inject(INVESTMENTS_REPOSITORY)
    private readonly investmentsRepository: InvestmentRepository,
    private readonly investmentValidator: InvestmentValidator,
    @Inject(SELIC_RATE_PROVIDER)
    private readonly selicRateProvider: SelicRateProvider,
    private readonly contributionsService: ContributionsService,
    private readonly bankInvestments: BankInvestmentsReader,
  ) {}

  async getOverview(
    userId: string,
    query: InvestmentQueryDto,
  ): Promise<InvestmentOverviewResponseDto> {
    const [initialConfig, typed, positions, flows] = await Promise.all([
      this.investmentsRepository.getOrCreateConfig(userId),
      this.investmentsRepository.findContributionsByUserId(userId),
      this.bankInvestments.findPositions(userId),
      this.contributionsService.list(userId),
    ]);
    let config = initialConfig;
    const contributions = await this.ensureContributionRates(userId, typed);
    const latestContribution = this.latestContribution(contributions);
    const projectedMonthlyRate = latestContribution?.selicAnnualRatePercent
      ? InvestmentMapper.monthlyEquivalentPercent(latestContribution.selicAnnualRatePercent)
      : '0.0000';

    if (config.taxaMensalPercent !== projectedMonthlyRate) {
      config = await this.investmentsRepository.upsertConfig({
        userId,
        taxaMensalPercent: projectedMonthlyRate,
      });
    }

    return this.buildOverview(config, contributions, positions, flows, query);
  }

  async upsertContribution(
    userId: string,
    dto: UpsertInvestmentContributionDto,
  ): Promise<InvestmentContributionResponseDto> {
    const contributedAt = new Date(dto.contributedAt);
    this.investmentValidator.ensureContributionDateIsNotFuture(contributedAt);
    const selicRate = await this.selicRateProvider.getAnnualRateForDate(contributedAt);
    const contribution = await this.investmentsRepository.upsertContribution({
      userId,
      amount: dto.amount,
      contributedAt,
      month: contributedAt.getUTCMonth() + 1,
      year: contributedAt.getUTCFullYear(),
      selicAnnualRatePercent: selicRate.annualRatePercent,
      selicReferenceDate: selicRate.referenceDate,
    });
    await this.investmentsRepository.upsertConfig({
      userId,
      taxaMensalPercent: InvestmentMapper.monthlyEquivalentPercent(selicRate.annualRatePercent),
    });

    return InvestmentMapper.toContributionResponse(contribution);
  }

  async setIncludeManual(userId: string, includeManual: boolean): Promise<void> {
    await this.investmentsRepository.setIncludeManual(userId, includeManual);
  }

  async deleteContribution(userId: string, contributionId: string): Promise<void> {
    const wasDeleted = await this.investmentsRepository.softDeleteContribution(
      userId,
      contributionId,
    );

    this.investmentValidator.ensureContributionDeleted(wasDeleted);
  }

  private buildOverview(
    config: Awaited<ReturnType<InvestmentRepository['getOrCreateConfig']>>,
    contributions: InvestmentContributionEntity[],
    positions: BankPosition[],
    flows: Contribution[],
    endAt: InvestmentQueryDto,
  ): InvestmentOverviewResponseDto {
    const { includeManual } = config;
    const months = this.listTimelineMonths(contributions, positions, endAt);
    const timeline = months.map((month) =>
      this.buildPoint(month, contributions, positions, flows, includeManual),
    );
    const lastMonth = months.at(-1);
    const currentContribution = contributions.find(
      (contribution) => contribution.month === endAt.month && contribution.year === endAt.year,
    );
    const totalAportado = contributions.reduce(
      (total, contribution) => total.plus(contribution.amount),
      new Prisma.Decimal(0),
    );

    return {
      config: InvestmentMapper.toConfigResponse(config),
      contributions: contributions.map(InvestmentMapper.toContributionResponse),
      currentContribution: currentContribution
        ? InvestmentMapper.toContributionResponse(currentContribution)
        : null,
      timeline: timeline.map(InvestmentMapper.toTimelineResponse),
      totalAportado: totalAportado.toFixed(2),
      patrimonioFinal:
        timeline.length > 0
          ? timeline[timeline.length - 1].patrimonio
          : new Prisma.Decimal(0).toFixed(2),
      annualEquivalentPercent: Number(
        this.latestContribution(contributions)?.selicAnnualRatePercent ?? 0,
      ),
      bankPositions: positions
        .filter(({ balance, goalId }) => balance.greaterThan(0) || goalId)
        .map(InvestmentMapper.toBankPositionResponse),
      manual: {
        counted: !positions.length || includeManual,
        included: positions.length > 0 && includeManual,
        value: (lastMonth
          ? this.manualValueAt(contributions, lastMonth)
          : new Prisma.Decimal(0)
        ).toFixed(2),
      },
    };
  }

  /** Do primeiro aporte ou saldo conhecido até o mês pedido, ou até o último dado, se vier depois. */
  private listTimelineMonths(
    contributions: InvestmentContributionEntity[],
    positions: BankPosition[],
    endAt: MonthPeriod,
  ): MonthPeriod[] {
    const known = [
      ...contributions.filter(({ amount }) => new Prisma.Decimal(amount).greaterThan(0)),
      ...positions.flatMap(({ months }) => months),
    ]
      .map(({ year, month }) => ({ year, month }))
      .sort((a, b) => this.compareMonths(a, b));

    if (!known.length) {
      return [];
    }

    const last = known[known.length - 1];

    return this.listMonthRange(known[0], this.compareMonths(endAt, last) > 0 ? endAt : last);
  }

  private buildPoint(
    { year, month }: MonthPeriod,
    contributions: InvestmentContributionEntity[],
    positions: BankPosition[],
    flows: Contribution[],
    includeManual: boolean,
  ): InvestmentTimelinePoint {
    const manual = this.manualValueAt(contributions, { year, month });
    const aportes = flows.filter(
      ({ goal, date }) =>
        !goal && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1,
    );

    return {
      key: this.monthKey(year, month),
      year,
      month,
      label: this.formatMonthLabel(year, month),
      aporte: sumContributions(aportes).toFixed(2),
      patrimonio: investedAt(positions, { year, month }, manual, includeManual).toFixed(2),
    };
  }

  /** Estimativa dos aportes digitados, corrigidos pela Selic da data de cada um. */
  private manualValueAt(
    contributions: InvestmentContributionEntity[],
    { year, month }: MonthPeriod,
  ): Prisma.Decimal {
    const valuationDate = new Date(Date.UTC(year, month - 1, 1, 23, 59, 59, 999));

    return contributions
      .filter((contribution) => contribution.contributedAt <= valuationDate)
      .reduce((sum, contribution) => {
        const months = this.fullMonthsBetween(contribution.contributedAt, valuationDate);
        const monthlyRate = new Prisma.Decimal(
          InvestmentMapper.monthlyEquivalentPercent(contribution.selicAnnualRatePercent ?? '0'),
        ).dividedBy(100);
        return sum.plus(
          new Prisma.Decimal(contribution.amount).times(monthlyRate.plus(1).pow(months)),
        );
      }, new Prisma.Decimal(0))
      .toDecimalPlaces(2);
  }

  private compareMonths(a: MonthPeriod, b: MonthPeriod): number {
    return this.monthKey(a.year, a.month).localeCompare(this.monthKey(b.year, b.month));
  }

  private fullMonthsBetween(start: Date, end: Date): number {
    const monthDifference =
      (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
      end.getUTCMonth() -
      start.getUTCMonth();
    const incompleteMonth = end.getUTCDate() < start.getUTCDate() ? 1 : 0;

    return Math.max(0, monthDifference - incompleteMonth);
  }

  private async ensureContributionRates(
    userId: string,
    contributions: InvestmentContributionEntity[],
  ): Promise<InvestmentContributionEntity[]> {
    return Promise.all(
      contributions.map(async (contribution) => {
        if (contribution.selicAnnualRatePercent && contribution.selicReferenceDate) {
          return contribution;
        }

        const selicRate = await this.selicRateProvider.getAnnualRateForDate(
          contribution.contributedAt,
        );

        return this.investmentsRepository.setContributionSelicRate({
          userId,
          contributionId: contribution.id,
          selicAnnualRatePercent: selicRate.annualRatePercent,
          selicReferenceDate: selicRate.referenceDate,
        });
      }),
    );
  }

  private latestContribution(
    contributions: InvestmentContributionEntity[],
  ): InvestmentContributionEntity | null {
    return (
      contributions
        .slice()
        .sort((a, b) => b.contributedAt.getTime() - a.contributedAt.getTime())[0] ?? null
    );
  }

  private monthKey(year: number, month: number): string {
    return `${year}-${String(month).padStart(2, '0')}`;
  }

  private formatMonthLabel(year: number, month: number): string {
    return `${MONTH_SHORT[month - 1]}/${year}`;
  }

  private listMonthRange(
    start: { year: number; month: number },
    end: { year: number; month: number },
  ): Array<{ year: number; month: number }> {
    const months: Array<{ year: number; month: number }> = [];
    let current = { ...start };
    const endKey = this.monthKey(end.year, end.month);

    while (this.monthKey(current.year, current.month) <= endKey) {
      months.push({ ...current });
      current =
        current.month === 12
          ? { year: current.year + 1, month: 1 }
          : { year: current.year, month: current.month + 1 };
    }

    return months;
  }
}
