# Entrega 3: lançamentos automáticos — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transformar os movimentos do banco em receitas e despesas, sem duplicar o que já existe, e pedir ajuda só nos casos duvidosos.

**Architecture:** Funções puras decidem o destino de cada movimento (`planEntries`); um repositório aplica as decisões em uma transação, protegida por uma trava por usuário no PostgreSQL. A importação roda no fim de cada busca, e só depois que a pessoa a liga pela tela Extrato. `Transaction` continua sendo a única fonte das somas.

**Tech Stack:** NestJS 10, Prisma 6.19, PostgreSQL 16, Jest; Next 15.5, React Query 5. Nenhuma dependência nova. Uma migração, só com tabelas e colunas novas.

**Spec:** `docs/superpowers/specs/2026-12-22-importacao-bancaria-design.md`, seção "3. Lançamentos automáticos" e, da seção 4, só o aprendizado do destino.

## Global Constraints

- "Vale para movimentos com data igual ou posterior à data de início, inclusive parcelas de compras antigas. A data é convertida para Brasília e salva às 12:00 UTC, como os lançamentos manuais."
- "Repetir a mesma busca não cria nem altera nada."
- "O que a pessoa editar (categoria, descrição, valor ou data) não é sobrescrito por novas buscas. Excluir um lançamento importado marca o movimento como 'não conta', e ele não volta."
- "Não há lançamento negativo." Saída vira despesa; entrada vira receita.
- "Logs trazem contagens e códigos de erro, sem descrição, nome ou valor." Testes só com dados inventados.
- Rotas novas ficam atrás do `BankSyncGuard` (404 para as demais contas). Para quem não ligou a importação, nada muda.
- Commits no padrão Conventional Commits. Nada de `push` sem pedido. `apps/mobile` não muda.

## Fatos conferidos na conta real

Simulação de leitura, com os 688 movimentos da conta e do cartão:

- As regras cobrem todos os movimentos. Em novembro e dezembro, mais de 9 em cada 10 despesas entram direto; só Pix para pessoa pede confirmação.
- Pix também é usado para pagar empresa: 24 dos 34 Pix enviados que não são transferência própria foram para CNPJ. O tipo do documento separa pessoa de empresa em todos os Pix.
- Há pagamentos de fatura por Pix para um cartão que não está conectado (regra 4).
- Nenhum estorno em 12 meses. Os rendimentos são vários por mês, de centavos.

## Decisões deste plano

Completam ou ajustam o desenho; a Tarefa 2 atualiza o desenho com as três primeiras.

1. **Pix para empresa é compra** (regra 14), e Pix de empresa é "outra entrada" (regra 13). As regras 11 e 12 valem só para pessoa. Sem isso, quase todo Pix pediria confirmação.
2. **As regras 4 e 7 passam para depois da 9.** Assim, a fatura de um cartão não conectado pode ser ligada à conta cadastrada, e a resposta da pessoa vale para os próximos meses.
3. **Escolher a compra de um estorno fica para a entrega 4.** Nesta, o estorno sem par pode ser marcado como renda ou "não conta".
4. A data de início vem de `BANK_SYNC_START_DATE` (padrão `2027-01-01`, sempre dia 1º) e é **gravada ao ligar**. Mudar a variável depois não mexe no que já entrou.
5. Conta recorrente ainda não gerada no mês também é candidata: ao casar, a conta a pagar nasce já paga. O app não passa a gerar contas pendentes sozinho.
6. Lançamento que veio de conta paga ou receita processada à mão casa em até 5 dias, e não 3, porque foi salvo com a data do vencimento.
7. Edição preservada campo a campo: a busca só altera um campo do lançamento que ainda estiver igual ao que o banco trouxe antes. A categoria nunca é alterada por uma busca.
8. Pendências sem resposta são reavaliadas a cada busca. Ensinar um estabelecimento resolve as outras pendências dele; o que já foi confirmado não muda.
9. Categoria apagada sem substituta: os próximos vão para Outros.

## Review Focus

1. Marcar a conta como paga no app e o banco trazer o pagamento depois, ou o contrário: um lançamento só (Tarefas 3 e 4).
2. Conta que vence em 02/01 e é paga em 30/12: conta em dezembro, e não aparece de novo em janeiro no Ciclo nem no painel (Tarefa 5).
3. Pagamento chega antes do lado do cartão: fica esperando e se resolve sozinho na busca seguinte (Tarefas 2 e 3).
4. Decisão da pessoa no meio de uma busca: nenhuma das duas se perde nem duplica (Tarefa 3).
5. Movimento some do banco depois de editado ou ligado a uma conta: o desfazer devolve a conta a pendente e não apaga lançamento manual (Tarefa 3).

## Divisão em PRs

| PR  | Branch                      | Tarefas             | O que muda no app ao mesclar                                      |
| --- | --------------------------- | ------------------- | ----------------------------------------------------------------- |
| 1   | `feat/lancamentos-regras`   | 1 e 2, e este plano | Nada                                                              |
| 2   | `feat/lancamentos-gravacao` | 3 e 4               | Nada                                                              |
| 3   | `feat/lancamentos-totais`   | 5                   | Ciclo não soma duas vezes; Assentamento fecha no dia 6            |
| 4   | `feat/lancamentos-ativacao` | 6                   | Nada                                                              |
| 5   | `feat/lancamentos-tela`     | 7 e 8               | Botão para ligar, pendências, filtro por conta, "Já comprometido" |

Empilhadas nesta ordem. A importação só começa quando a pessoa a liga na tela do PR 5.

## Arquivos novos (em `src/modules/bank-sync/entries/`)

| Arquivo                 | Responsabilidade                                                                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| `merchant-key.ts`       | Nome do estabelecimento ou pessoa, para o aprendizado (puro)                                                   |
| `category-map.ts`       | Categoria da Pluggy → categoria do Jera (puro)                                                                 |
| `match-existing.ts`     | Achar conta, recorrência ou lançamento equivalente (puro)                                                      |
| `plan-entries.ts`       | As regras, na ordem (puro)                                                                                     |
| `entries.repository.ts` | Carregar o contexto, aplicar e desfazer, sob a trava                                                           |
| `entry-links.ts`        | Funções que recebem a transação do Prisma, usadas por `transactions`, `payables`, `recurrences` e `categories` |
| `entries.service.ts`    | Ligar, importar e registrar a decisão da pessoa                                                                |

---

### Task 1: Dados que faltam

**Files:**

- Modify: `prisma/schema.prisma`, `src/modules/bank-sync/{reconcile-movements,bank-sync.settings}.ts`, `pluggy/{pluggy.types,pluggy.mapper}.ts`, `src/config/env.validation.ts`, `.env.example`, `render.yaml`
- Create: `prisma/migrations/20261223120000_bank_entries/migration.sql`
- Test: `reconcile-movements.spec.ts`, `pluggy.mapper.spec.ts`, `bank-sync.settings.spec.ts`; Create `src/config/tests/env.validation.spec.ts`

**Interfaces — Produces:** `MovementData.isPersonTransfer: boolean`; `BankSyncSettings.startDate: string` (`AAAA-MM-DD`).

| Modelo                    | Campos novos                                                                                                                                                                                                                                                                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BankSync`                | `entriesFrom DateTime?` (nulo = importação desligada)                                                                                                                                                                                                                                                                                               |
| `BankMovement`            | `isPersonTransfer` (padrão `false`), `outcome BankMovementOutcome?` (`COUNTED`, `HELD`, `IGNORED`; nulo = ainda não avaliado), `needsReview` (padrão `false`), `reason VarChar(30)?`, `decidedByUser` (padrão `false`), `transactionId?` único, `createdEntry` (padrão `false`), `payableId?`, `executionId?` — os três ids com `onDelete: SetNull` |
| `RecurrenceExecution`     | `transactionId?` único, `onDelete: SetNull`                                                                                                                                                                                                                                                                                                         |
| `BankRule` (nova)         | `userId`, `merchantKey VarChar(255)`, `direction` (`IN`/`OUT`), `action` (`COUNT`/`IGNORE`)?, `categoryId?`, `recurrenceId?`; único `(userId, merchantKey, direction)`                                                                                                                                                                              |
| `BankCategoryLink` (nova) | `userId`, `key VarChar(40)`, `categoryId`; único `(userId, key)`                                                                                                                                                                                                                                                                                    |

`payableId` e `executionId` só são preenchidos quando **a importação** resolveu a conta ou o mês; é o que permite desfazer.

- [ ] **Step 1: Testes**

```ts
// reconcile-movements
it('keeps tied identical installments in place when ids change', …)
// duas compras de mesma data, total e número, valores 10.00 e 20.00, mesma descrição, ids novos e ordem invertida
// → cada salvo casa com o de valor igual
// pluggy.mapper
it.each([
  ['PIX', 'CPF', true], ['PIX', 'CNPJ', false], ['PIX', undefined, true], ['OUTROS', undefined, false],
])('reads %s to %s as person transfer = %s', …)
it('does not call an own transfer a person transfer', …) // mesmo CPF da conta → false
// bank-sync.settings
it('starts on 2027-01-01 by default', …)
it('reads BANK_SYNC_START_DATE', …)          // '2027-02-01'
// env.validation: '2027-02-15' é recusada (só dia 1º)
```

- [ ] **Step 2:** `npx jest bank-sync env.validation` → FAIL nos novos.
- [ ] **Step 3:** Implementar. O desempate em `pairByDescription` entra depois da semelhança: valor igual primeiro. O CPF/CNPJ é lido só em memória, como já é hoje.
- [ ] **Step 4:** Gerar a migração com `prisma migrate diff`; conferir que só há `CREATE` e `ADD COLUMN` anuláveis ou com padrão. Aplicar no banco de testes; `npx prisma migrate status` → em dia.
- [ ] **Step 5:** `npx jest bank-sync` e `npm run build` → PASS. Commit `feat(bank-sync): add entry fields and person transfer flag`.

### Task 2: Regras

**Files:** Create `entries/{merchant-key,category-map,match-existing,plan-entries}.ts` e um `*.spec.ts` para cada em `tests/`. Modify: o desenho (decisões 1 a 3).

**Interfaces — Produces:**

```ts
export function merchantKey(description: string): string // '' quando só há o prefixo
export type CategoryKey = 'ALIMENTACAO' | 'MERCADO' | … ; // uma por linha da tabela abaixo
export const CATEGORY_NAMES: Record<CategoryKey, { name: string; type: TransactionType }>
export function toCategoryKey(pluggyCategory: string | null): CategoryKey // desconhecida → 'OUTROS'

export type Candidate = {
  kind: 'PAYABLE' | 'RECURRENCE' | 'TRANSACTION'; id: string; direction: 'IN' | 'OUT';
  amount: string; date: Date; recurrenceId: string | null; fromBill: boolean;
}
export type Match = { link: Candidate } | { doubt: true } | null
export function matchExisting(movement: EntryMovement, candidates: Candidate[], linkedRecurrenceId: string | null): Match

export type EntryMovement = MovementData & {
  id: string; accountId: string; accountType: 'BANK' | 'CREDIT';
  outcome: Outcome | null; needsReview: boolean; decidedByUser: boolean; createdEntry: boolean; hasBill: boolean;
}
export type LearnedRule = { merchantKey: string; direction: 'IN' | 'OUT'; action: 'COUNT' | 'IGNORE' | null; categoryId: string | null; recurrenceId: string | null }
export type Verdict = {
  movementId: string; outcome: Outcome; needsReview: boolean; reason: Reason;
  categoryKey?: CategoryKey; categoryId?: string | null; link?: Candidate;
}
export function planEntries(input: { movements: EntryMovement[]; from: Date; candidates: Candidate[]; rules: LearnedRule[] }): Verdict[]
```

`planEntries` recebe todos os movimentos não removidos, avalia do mais antigo ao mais novo os que têm data a partir de `from` e estão sem destino ou pendentes sem decisão, e devolve só o que mudou. Cada candidato, pagamento de cartão ou compra serve a um movimento só.

| Ordem | Condição                                                                                                                | `outcome` / revisão                                            | `reason`         |
| ----- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------- |
| 1     | Regra ensinada `IGNORE`                                                                                                 | `IGNORED`                                                      | `LEARNED`        |
| 2     | Cartão, entrada, `PAGAMENTO_FATURA` ou categoria `Credit card payment`                                                  | `IGNORED`                                                      | `CARD_PAYMENT`   |
| 3     | Conta, saída, pagamento de cartão¹ com par no cartão (mesmo valor, até 5 dias)                                          | `IGNORED`                                                      | `CARD_PAYMENT`   |
| 5     | `TRANSFERENCIA_SALDO_RESERVADO` ou `isOwnTransfer`                                                                      | `IGNORED`                                                      | `OWN_TRANSFER`   |
| 6     | Cartão, entrada, com uma única compra anterior de mesmo estabelecimento e valor, sem decisão da pessoa nem conta ligada | os dois `IGNORED`                                              | `REFUND`         |
| 8     | `matchExisting` → `link`                                                                                                | `COUNTED`                                                      | `LINKED`         |
| 8     | `matchExisting` → `doubt`                                                                                               | `HELD`, revisar                                                | `LINK_DOUBT`     |
| 9     | Regra ensinada `COUNT`                                                                                                  | `COUNTED`, categoria ensinada                                  | `LEARNED`        |
| 4     | Pagamento de cartão sem par                                                                                             | `HELD`, revisar                                                | `CARD_UNMATCHED` |
| 7     | Outra entrada no cartão                                                                                                 | `HELD`, revisar                                                | `REFUND`         |
| 10    | `RESGATE_APLIC_FINANCEIRA` ou `Proceeds interests and dividends`, entrada                                               | `COUNTED`, `INVESTIMENTOS`                                     | `YIELD`          |
| 11    | Entrada, `isPersonTransfer`                                                                                             | `HELD`, revisar                                                | `PERSON`         |
| 12    | Saída, `isPersonTransfer`                                                                                               | `COUNTED`, revisar, `OUTROS`                                   | `PERSON`         |
| 13    | Outra entrada                                                                                                           | `COUNTED`, revisar, `SALARIO` se `Salary`, senão sem categoria | `OTHER_INCOME`   |
| 14    | Outra saída                                                                                                             | `COUNTED`, categoria sugerida                                  | `PURCHASE`       |

¹ `OPERACAO_CREDITO` com "pagamento de fatura" ou "pagamento cartao de credito" na descrição normalizada, ou categoria `Credit card payment`.

`matchExisting`: janela de 5 dias (3 para lançamento manual, `fromBill: false`), mesma direção. Forte = valor igual, ou até 10% diferente quando `recurrenceId` é o associado. Um forte → `link`; dois ou mais → `doubt`; nenhum, mas associado e até 30% diferente → `doubt`; senão `null`.

`merchantKey`: `normalizeText`, sem os prefixos `pix enviado`, `pix recebido`, `pagamento com pix`, `transferencia enviada`, `transferencia recebida` e `pagamento`.

| Categoria do Jera                | Categorias da Pluggy                                                                                                                                                                                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Alimentação                      | Food and drinks, Eating out, Food delivery                                                                                                                                                                                                    |
| Mercado                          | Groceries                                                                                                                                                                                                                                     |
| Transporte                       | Transportation, Taxi and ride-hailing, Public transportation, Car rental, Bicycle, Automotive, Gas stations, Parking, Tolls and in vehicle payment, Vehicle ownership taxes and fees, Vehicle maintenance, Traffic tickets, Vehicle insurance |
| Moradia                          | Housing, Rent, Utilities, Water, Electricity, Gas, Urban land and building tax, Home insurance, Real estate financing                                                                                                                         |
| Casa                             | Houseware                                                                                                                                                                                                                                     |
| Saúde                            | Healthcare, Dentist, Pharmacy, Optometry, Hospital clinics and labs, Health insurance                                                                                                                                                         |
| Academia e bem-estar             | Wellness and fitness, Gyms and fitness centers, Sports practice, Wellness                                                                                                                                                                     |
| Compras                          | Shopping, Online shopping, Electronics, Clothing, Kids and toys, Bookstore, Sports goods, Office supplies                                                                                                                                     |
| Pets                             | Pet supplies and vet                                                                                                                                                                                                                          |
| Lazer                            | Leisure, Tickets, Stadiums and arenas, Landmarks and museums, Cinema, theater and concerts, Gambling, Lottery, Online bet                                                                                                                     |
| Viagem                           | Travel, Airport and airlines, Accomodation, Mileage programs, Bus tickets                                                                                                                                                                     |
| Assinaturas e telefonia          | Telecommunications, Internet, Mobile, TV, Digital services, Gaming, Video streaming, Music streaming                                                                                                                                          |
| Educação                         | Education, Online Courses, University, School, Kindergarten                                                                                                                                                                                   |
| Tarifas                          | Bank fees, Account fees, Wire transfer fees and ATM fees, Credit card fees, Late payment and overdraft costs, Interests charged, Taxes, Income taxes, Taxes on investments, Tax on financial operations                                       |
| Outros                           | todas as demais                                                                                                                                                                                                                               |
| Investimentos, Salário (receita) | Proceeds interests and dividends; Salary                                                                                                                                                                                                      |

`Cinema, theater and concerts` é um nome só.

- [ ] **Step 1: Testes** — um por linha da tabela de regras, com o nome da regra, e mais:

```ts
it('counts a Pix to a company as a purchase with its category', …)     // CNPJ, Pharmacy → COUNTED, SAUDE, sem revisão
it('links a bill before using a learned category', …)                  // regra COUNT + conta igual → LINKED
it('uses the learned answer for an unconnected card', …)               // regra COUNT, sem par → LEARNED
it('resolves a held card payment once the card side arrives', …)       // HELD sem decisão + par novo → IGNORED
it('never revisits what the person decided', …)                        // decidedByUser → fora do resultado
it('returns nothing when run again over its own result', …)
it('uses each bill once', …)                                           // duas saídas iguais, uma conta → LINKED e PURCHASE
it('ignores movements before the start date but uses them as pairs', …) // compra de dezembro, estorno em janeiro
it('leaves a refund for review when the purchase has a bill', …)
it('asks when two bills fit', …)                                       // LINK_DOUBT
it('links an associated bill 8% off and asks at 25%', …)
it('does not link 4 days away from a manual entry, but links from a paid bill', …)
```

- [ ] **Step 2:** `npx jest entries` → FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(bank-sync): add rules that turn movements into entries`.

### Task 3: Aplicar, desfazer e importar

**Files:** Create `entries/{entries.repository,entry-links,entries.service}.ts`, `test/integration/repositories/entries.repository.spec.ts`. Modify `bank-sync.{service,repository,module}.ts`, `pluggy.client.ts` (código `ENTRIES_FAILED` no status geral).

**Interfaces — Consumes:** `planEntries`, `CATEGORY_NAMES`. **Produces:**

```ts
// entry-links.ts — recebem a transação aberta
export function lockEntries(tx: Prisma.TransactionClient, userId: string): Promise<void> // pg_advisory_xact_lock
export function undoEntry(tx: Prisma.TransactionClient, movementId: string): Promise<void>
export function refreshEntry(tx: Prisma.TransactionClient, before: StoredMovement, now: MovementData): Promise<void>
// entries.repository.ts
apply(userId: string): Promise<{ created: number; linked: number; ignored: number; review: number }>
// entries.service.ts
importEntries(userId: string): Promise<void> // não faz nada com a importação desligada
```

Comportamento:

- **Carregar.** Candidatos: contas `PENDING`; recorrências ativas mensais e anuais com vencimento a até 5 dias, sem conta (despesa) ou execução (receita) na competência; lançamentos ativos sem movimento ligado, com `fromBill` quando vierem de conta ou execução.
- **Aplicar.** `COUNTED` sem `link` cria o lançamento com a descrição do banco. Ligado a conta ou recorrência, cria com descrição e categoria dela, e valor e data do banco; a conta vira `PAID` com `paidAt` na data do banco. Recorrência de despesa sem conta: cria a conta já paga. De receita: cria a execução com `transactionId`. Ligado a lançamento: só grava a ligação.
- **Categoria.** `BankCategoryLink`; sem ele, procura uma ativa de mesmo nome (`normalizeText`) e tipo, ou cria. As usadas são lidas com `FOR SHARE`, para não apontar para uma recém-excluída.
- **Desfazer.** Exclui o lançamento só se `createdEntry`; devolve a conta a `PENDING`; apaga a execução; limpa a ligação.
- **Na busca** (`saveAccount`, mesma transação): alterado → `refreshEntry`; removido → `undoEntry` e `outcome` nulo; de volta → reavaliado, salvo decisão da pessoa. `importEntries` roda depois de todas as contas.
- Toda escrita chama `lockEntries` primeiro.

- [ ] **Step 1: Testes de integração** (banco de testes)

```ts
it('creates entries at noon UTC of the São Paulo day', …)            // 02/01 01:30 UTC → 2027-01-01T12:00Z
it('writes nothing on the second run', …)                             // mesmas linhas e updatedAt
it('pays a pending bill with the bank amount and date', …)
it('creates the bill already paid when it was not generated', …)
it('marks the income recurrence as processed', …)                     // processar o mês depois → 0 criados
it('reuses renamed and accent-free categories', …)                    // 'Saude' existente; renomear → mesma categoria
it('keeps an edited field and updates the others', …)                 // descrição editada, valor do banco muda → só o valor
it('undoes a removed movement', …)                                    // criado some; manual fica; conta volta a PENDING
it('keeps decision and sync from overlapping', …)                     // Promise.all(apply, apply) → um lançamento
it('does nothing before activation', …)
```

E em `bank-sync.service.spec.ts`: falha ao importar grava `ENTRIES_FAILED`, mantém os dados do extrato e não registra descrição nem valor.

- [ ] **Step 2:** `npm run test:integration -- entries` → FAIL. **Step 3:** Implementar. **Step 4:** unitários e integração → PASS.
- [ ] **Step 5:** Commit `feat(bank-sync): create, link and undo entries after each sync`.

### Task 4: O caminho contrário

**Files:** Modify `transactions.repository.ts`, `payables.service.ts`, `recurrences.repository.ts`, `categories.repository.ts`. Test: os `*.spec.ts` de cada um e `test/integration/repositories/{transactions,recurrences,categories}.repository.spec.ts`; Create `payables.service.spec.ts` de integração.

**Interfaces — Produces** (em `entry-links.ts`):

```ts
export function claimImportedEntry(
  tx,
  userId: string,
  bill: { type: TransactionType; amount: Prisma.Decimal; date: Date },
): Promise<string | null>;
// id do lançamento criado pela importação, sem conta nem execução, de mesmo tipo e valor, até 5 dias; o mais próximo da data
```

- [ ] **Step 1: Testes**

```ts
it('links the imported entry instead of creating another when a bill is paid', …)
it('still creates the entry when the bank brought nothing', …)
it('links the imported income when the month is processed', …)
it('stops a deleted imported entry from coming back', …)       // excluir → IGNORED, decidedByUser; nova busca → nada
it('treats an edited entry as confirmed', …)                   // needsReview false, decidedByUser true
it('moves learned rules and category links on category removal', …) // com substituta; sem ela, some a ligação e a próxima vai para Outros
```

- [ ] **Step 2:** FAIL. **Step 3:** Implementar. Processar receita passa a gravar `transactionId` na execução. Quem não tem movimentos segue pelo mesmo caminho de hoje.
- [ ] **Step 4:** Suíte inteira → PASS. **Step 5:** Commit `feat: avoid duplicate entries when bills are paid by hand`.

### Task 5: Totais, filtro e parcelas

**Files:** Modify `cycles.service.ts`, `settlement.service.ts`, `transactions/{dto,entities,mapper,transactions.repository,transactions.service}`; Create `src/modules/bank-sync/dto/bank-commitments.dto.ts`; Modify `bank-statement.{service,repository}.ts`, `bank-sync.controller.ts`.

**Interfaces — Produces:**

- `TransactionQueryDto.accountId?`: UUID ou `manual`; vale em `history`, `totals` e `groups`.
- `TransactionResponseDto`: `bankAccountId`, `installmentNumber`, `totalInstallments`, todos anuláveis.
- `GET /bank/commitments` → `{ months: { month: number; year: number; total: string }[]; remainingTotal: string }`: parcelas não removidas nem ignoradas com data depois de hoje; `months` traz os 6 próximos meses, inclusive zerados.
- `export function isMonthClosed(period: { month: number; year: number }, now: Date): boolean` em `settlement` — verdadeiro a partir do dia 6 do mês seguinte.

- [ ] **Step 1: Testes**

```ts
it('does not add a bill paid in another month to the cycle', …)   // vence 02/01, lançamento 30/12 → só em dezembro
it('still shows a paid bill whose entry was deleted', …)          // comportamento atual
it.each([['2027-02-05', false], ['2027-02-06', true]])('closes January on %s = %s', …)
it('keeps points from going down while the month is open', …)
it('filters history, totals and groups by account and by manual', …)
it('sums the next six months of installments and the rest', …)
```

- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** unitários e integração → PASS.
- [ ] **Step 5:** Commits `fix(cycles): count a bill only in the month it was paid`, `feat(settlement): close the month on day 6`, `feat(transactions): filter by bank account`.

### Task 6: Ligar e decidir

**Files:** Create `entries/entries.controller.ts`, `dto/{bank-activation,bank-decision,bank-pending}.dto.ts`, `tests/entries.service.spec.ts`. Modify `bank-statement.{service,repository}.ts`, `dto/bank-{status,movement}.dto.ts`, `frontend-integration-spec.md`.

**Interfaces — Produces:**

| Rota                                 | Resposta ou corpo                                                                                                 |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `GET /bank/status`                   | mais `entries: { startDate: string; active: boolean; pendingCount: number; heldTotal: string }`                   |
| `GET /bank/movements`                | cada item mais `outcome`, `needsReview`, `reason`, `categoryName`, `transactionId`                                |
| `GET /bank/activation`               | `{ startDate, bills: { kind: 'RECURRENCE' \| 'PAYABLE'; id; description; amount; dueDate; looksLikeInvoice }[] }` |
| `POST /bank/activation`              | `{ recurrenceIds: string[]; payableIds: string[] }` → status                                                      |
| `GET /bank/pending`                  | até 100 movimentos com `needsReview`, do mais antigo ao mais novo, com `accountName` e `canLearn`                 |
| `GET /bank/movements/:id/bills`      | contas pendentes e recorrências da mesma direção com vencimento a até 45 dias                                     |
| `PATCH /bank/movements/:id/decision` | `{ action: 'COUNT' \| 'IGNORE' \| 'LINK'; categoryId?; billKind?; billId?; onlyOnce?: boolean }`                  |

- **Ligar:** grava `entriesFrom`; recorrência marcada recebe `endDate` no dia anterior ao início; contas pendentes marcadas, e as da recorrência marcada, com vencimento a partir do início, viram `CANCELLED`; em seguida importa. Tudo em uma transação. Já ligada → 409. `looksLikeInvoice`: descrição normalizada com `fatura`, `cartao` ou nome de um cartão conectado.
- **Decidir:** desfaz o que havia, aplica, grava `decidedByUser` e, salvo `onlyOnce` ou nome vazio, ensina a `BankRule`. `LINK` com recorrência ensina `recurrenceId`. Depois reavalia as outras pendências. Movimento anterior ao início, categoria de outro tipo ou conta já paga → 400; de outra pessoa → 404.

- [ ] **Step 1: Testes**

```ts
it('ends the marked invoice before the start date', …)      // dezembro ainda projeta; janeiro não
it('cancels only marked pending bills from the start on', …)
it('refuses a second activation', …)
it('learns the answer and clears the other pending ones', …) // 2 Pix da mesma pessoa → responder 1 resolve os 2
it('does not learn with onlyOnce', …)
it('links a bill of a different amount and learns it', …)    // conta de luz → próximo mês liga com até 10%
it('turns a counted movement into ignored and back', …)
it('answers 404 to other users on every route', …)
it('reports pending count and the total left out', …)        // heldTotal soma |valor| só de HELD
```

- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit `feat(bank-sync): add activation and movement decisions`.

### Task 7: Tela Extrato

**Files:** Create `apps/web/src/components/{BankActivationModal,BankPending,BankDecisionModal}.tsx`. Modify `extrato/page.tsx`, `BankMovements.tsx`, `BankAutoSync.tsx`, `BankWarnings.tsx`, `useBank.ts`, `lib/{types,query}.ts`, `AppShell.tsx`, `globals.css`.

- Desligada: cartão "Lançamentos automáticos" com "A partir de 01/01/2027, suas compras e recebimentos entram sozinhos." e o botão "Ligar". A janela lista as contas, com as prováveis faturas já marcadas, e diz: "Marque a fatura dos cartões que aparecem no Extrato. Ela deixa de contar, porque as compras vão entrar uma a uma. Não marque a fatura de um cartão que não está conectado." e "Compras feitas no cartão antes de 01/01/2027 não entram."
- Ligada: "3 para resolver · R$ 120,00 fora dos totais" e a lista de pendências acima das contas; contador no item Extrato do menu.
- Pendência: descrição, conta, data, valor, a dúvida em uma frase por `reason`, e os botões "É gasto" ou "É renda", "Não conta" e "É a conta...". "É gasto" pede a categoria. Caixa "Fazer isso sempre" marcada, oculta sem `canLearn`.
- Cada movimento mostra "Não conta", "Para resolver" ou a categoria, e abre a mesma janela para mudar.
- O texto "O extrato ainda não conta nos seus totais" some ao ligar. Fim da busca ou decisão invalida `financeKeys.all` e `bankKeys`.

- [ ] **Step 1:** Implementar com `FormModal` e as classes atuais.
- [ ] **Step 2:** `npm run typecheck` e `npm run build` em `apps/web` → sem erros.
- [ ] **Step 3:** Navegador, com Pluggy simulada, em 1280 e 375px: ligar com uma fatura marcada; responder uma pendência de cada tipo; painel, Despesas e Ciclo mostram o novo total sem recarregar; erro da API aparece na janela e ela continua aberta; conta sem a função não vê nada; console sem erros.
- [ ] **Step 4:** Commit `feat(web): turn on automatic entries and answer pending ones`.

### Task 8: Listas e Ciclo

**Files:** Modify `TransactionList.tsx`, `TransactionTable.tsx`, `useTransactions.ts`, `ciclo/page.tsx`, `lib/{types,query}.ts`; Create `components/CycleCommitments.tsx`.

- Filtro "Conta" em Receitas e Despesas: todas, cada conta ou cartão, "Lançado à mão". Só aparece para quem tem banco conectado.
- "3 de 10" ao lado da descrição. Seção "Já comprometido" no Ciclo, com os 6 meses e o total restante; oculta sem parcelas.

- [ ] **Step 1:** Implementar. **Step 2:** typecheck e build. **Step 3:** navegador em 1280 e 375px: filtro combinado com busca, categoria e agrupamento; Ciclo com e sem parcelas.
- [ ] **Step 4:** Commit `feat(web): show account filter, installments and commitments`.

### Verificação final

- [ ] Mês completo com API simulada: salário, compra parcelada, fatura paga, transferência própria, conta recorrente, conta paga em outro mês e fatura que existia como recorrência. Painel, Ciclo, orçamentos e Assentamento com os mesmos totais, conferidos à mão no teste.
- [ ] Suítes unitária e de integração, eslint, builds e typecheck. Revisão independente da entrega inteira.
- [ ] **Conta real, sem gravar:** rodar `planEntries` sobre dezembro e salvar o resultado em `.pluggy-teste/conferencia-dezembro.md` (fora do Git), por categoria e por motivo, para a pessoa comparar com o app do banco. Repetir quando outro banco for conectado, porque cada um nomeia as operações de um jeito.
- [ ] Só depois da conferência a pessoa liga a importação.
