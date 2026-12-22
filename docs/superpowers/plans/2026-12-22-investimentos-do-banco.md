# Investimentos do banco — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Usar os saldos e aportes reais do banco em Investimentos, Metas, Painel, Ciclo e Assentamento.

**Architecture:** A busca grava posições (`BankInvestment`) e o saldo de cada mês (`BankInvestmentMonth`).
`BankInvestmentsReader` lê posições e aplicações; `ContributionsService` junta aportes digitados e do banco em
uma lista só, usada por Painel, Ciclo e Assentamento.

**Tech Stack:** NestJS 10, Prisma 6.19, PostgreSQL, Next 15.5. Nenhuma dependência nova.

**Spec:** `docs/superpowers/specs/2026-12-22-investimentos-do-banco-design.md`

## Global Constraints

- O mesmo dinheiro nunca conta duas vezes: posição ligada a meta sai de Investimentos.
- Quem não tem banco conectado não percebe mudança nenhuma.
- Testes e documentos só com dados inventados; logs só com contagens e códigos.
- Migração só com tabelas e colunas novas. `apps/mobile` não muda.

## Review Focus

1. Ligar todas as posições a metas: Investimentos vai a zero, e os aportes digitados não voltam a somar.
2. Excluir ou cancelar uma meta ligada: o dinheiro volta para Investimentos.
3. Falha ou lista vazia do banco: saldos anteriores continuam; a meta não cai a zero.
4. Mês com mais resgate que aporte: o saldo aumenta e nenhuma tela quebra com valor negativo.
5. Movimento já lançado como gasto que era investimento: o lançamento é desfeito, menos se a pessoa mexeu nele.

## Tarefas

### 1. Ler e agrupar

- `pluggy.client.ts`: `getInvestments(itemId): Promise<PluggyInvestment[]>`, com todas as páginas.
- `investments/bank-investment.mapper.ts`: `toInvestments(accounts, investments): InvestmentData[]`.
- Testes: soma depósitos de mesmo nome e taxa; separa taxas diferentes; resgatado vale zero; aplicado nulo
  quando falta em algum; cofrinho com taxa 1,2 vira 120% do CDI; ignora outra moeda.

### 2. Guardar

- Migração `bank_investments` e `bank_investment_months`; `investment_configs.include_manual`.
- `investments/bank-investments.repository.ts`: `save(connectionId, items, now)` e
  `linkGoal(owner, id, goalId)`. `BankSyncService` chama `save` depois das contas.
- Testes de integração: cria, atualiza, não duplica, mantém a ligação, espera um dia para zerar o que sumiu,
  guarda o mês, conclui a meta ao atingir o alvo.

### 3. Reconhecer aplicações e resgates

- `plan-entries.ts`: motivo `INVESTMENT`; revê os já decididos por engano, menos os decididos pela pessoa.
- Testes: ação com categoria de compras não é gasto; boleto para fundo é gasto; cofrinho, RDB e cripto são
  investimento; rendimento continua receita.

### 4. Juntar aportes e valores

- `investments/bank-values.ts`: `balanceAt(position, period)` e `investedAt(...)`.
- `modules/contributions/`: `ContributionsService.list(userId, range?)` e `totals(userId, range)`.
- Painel, Ciclo, Assentamento, Investimentos e Metas passam a usar os dois.
- `PATCH /bank/investments/:id` (`financialGoalId`) e `PATCH /investments/config` (`includeManual`).

### 5. Telas

- Investimentos: saldo real, lista por banco, escolha da meta, aportes digitados à parte.
- Metas: mostra o que a meta segue e troca "Aportar" por esse aviso. Extrato: motivo "investimento".

### 6. Conferir

- Lint, testes, build, navegador e uma simulação só de leitura com os dados reais; revisão independente.
