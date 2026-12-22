# Entrega 2: extrato bancário — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Buscar contas, cartões e movimentos na Pluggy, guardá-los em tabelas próprias e mostrá-los na tela Extrato, sem criar nenhum lançamento.

**Architecture:** Módulo novo `bank-sync`. Um cliente HTTP lê a Pluggy; funções puras traduzem os dados e reconhecem o mesmo movimento entre buscas; o repositório grava cada conta em uma transação. A busca roda em segundo plano no próprio processo, protegida por uma trava no banco, e a web acompanha pelo status.

**Tech Stack:** NestJS 10, Prisma 6.19, PostgreSQL 16, `fetch` nativo, Jest; Next 15.5, React Query 5. Nenhuma dependência nova. Uma migração, só com tabelas novas.

**Spec:** `docs/superpowers/specs/2026-12-22-importacao-bancaria-design.md`, seções "2. Extrato", "Falhas" e "Segurança e privacidade".

## Global Constraints

- "Todas opcionais: sem elas, a função fica desligada e o app funciona como hoje. Só o usuário de `BANK_SYNC_USER_ID` vê a função; para os demais, as rotas respondem 404 e as telas não aparecem."
- "Ao abrir o app, se a última busca bem-sucedida tiver mais de 12 horas, e pelo botão 'Atualizar'. A busca roda sem travar a tela, e só uma por vez."
- "Na primeira vez, todo o histórico disponível (até 12 meses). Depois, os últimos 60 dias e tudo que tiver data futura."
- "**Não guarda** CPF/CNPJ, agência, número de conta ou de cartão nem `paymentData`."
- "Cada busca é gravada por conta, por inteiro ou nada." "Falha em um banco não impede os outros." "Repetir a mesma busca não cria nem altera nada."
- "Chaves só no servidor, nunca em logs, respostas ou no front." "Logs trazem contagens e códigos de erro, sem descrição, nome ou valor." `itemId` também não sai em logs nem respostas.
- Testes só com dados inventados. A Pluggy é usada só para leitura; os testes nunca chamam a API real.
- Nada desta entrega lê ou grava em `transactions`, `payables` ou `recurrences`. O destino de cada movimento e `BANK_SYNC_START_DATE` ficam para a entrega 3.
- Commits no padrão Conventional Commits. Nada de `push` sem pedido.

## Fatos conferidos na conta real

- Parcelas têm chave única por `purchaseDate` + total + número (111 de 111). Avulsas, por data e hora + valor (403 de 403).
- `dateFrom` sem `dateTo` traz também as datas futuras (45 de 45).
- Na conta: `CREDIT` positivo e `DEBIT` negativo. No cartão é o inverso: compra positiva, pagamento negativo.
- `taxNumber` da conta vem como `999.999.999-99`; o do cartão vem vazio. A categoria `Same person transfer` e o documento igual ao da conta coincidem em todos os casos.
- `reservedBalances[].availableAmounts[].amount` traz a reserva.

## Decisões deste plano

- Valor guardado com um sinal só: **saída negativa, entrada positiva**, em conta e em cartão. Usa `amountInAccountCurrency` quando existir, para compras em moeda estrangeira.
- Configuração incompleta desliga a função e registra um aviso com os nomes das variáveis que faltam, em vez de derrubar a API.
- Depois de uma falha, a busca automática só tenta de novo após 1 hora. O botão não espera.
- A trava expira em 10 minutos, para uma reinicialização do Render no meio da busca não travar a função.
- Se a Pluggy devolver zero movimentos para uma conta que já tem movimentos no período, trata como falha, não como exclusão de tudo.
- Banco em atualização na Pluggy (`UPDATING`) é pulado nesta busca, porque os dados podem estar pela metade.

## Review Focus

1. A mesma busca duas vezes, ou com ids novos para os mesmos movimentos: nada duplica (Tarefas 3 e 4).
2. Duas corridas no mesmo dia com o mesmo valor, em horários diferentes: continuam duas (Tarefa 3).
3. Movimento de 31/12 às 22h em Brasília (01/01 em UTC): aparece em dezembro (Tarefa 5).
4. Um banco com autorização vencida e outro bom: o bom atualiza, o vencido mostra aviso com link e mantém os dados antigos (Tarefa 4).
5. Outra conta do Jera chamando as rotas: recebe 404 e não descobre que a função existe (Tarefa 5).

## Divisão em PRs

- **PR 1**, `feat/banco-base` a partir de `main`: Tarefas 1, 2 e 3. Inclui este plano.
- **PR 2**, `feat/banco-sync` sobre o PR 1: Tarefas 4 e 5.
- **PR 3**, `feat/extrato` sobre o PR 2: Tarefa 6.

Nenhum muda o app para quem não configurou as variáveis; podem ser mesclados em sequência.

## Arquivos

| Arquivo (em `src/modules/bank-sync/`) | Responsabilidade |
|---|---|
| `bank-sync.settings.ts` | Ler e validar as variáveis; validade da chave |
| `pluggy/pluggy.types.ts`, `pluggy/pluggy.client.ts` | Contratos e chamadas à Pluggy |
| `pluggy/pluggy.mapper.ts` | Traduzir conta e movimento, sem dado sensível |
| `reconcile-movements.ts` | Reconhecer o mesmo movimento entre buscas (puro) |
| `bank-sync.repository.ts` | Trava, conexões, contas, movimentos |
| `bank-sync.service.ts` | Orquestrar a busca |
| `bank-statement.service.ts` | Status, contas e movimentos para a tela |
| `bank-sync.controller.ts`, `bank-sync.guard.ts`, `bank-sync.module.ts`, `dto/*` | Rotas |

Na web: `components/useBank.ts`, `components/BankAutoSync.tsx`, `app/(protected)/extrato/page.tsx`.

Banco de testes: mesmos comandos do plano da entrega 1.

---

### Task 1: Configuração e tabelas

**Files:**
- Create: `src/modules/bank-sync/bank-sync.settings.ts`, `src/modules/bank-sync/tests/bank-sync.settings.spec.ts`, `prisma/migrations/20261222180000_bank_sync/migration.sql`
- Modify: `prisma/schema.prisma`, `src/config/env.validation.ts`, `.env.example`, `render.yaml` (as cinco variáveis com `sync: false`)

**Interfaces — Produces:**

```ts
export interface BankSyncSettings {
  userId: string; clientId: string; clientSecret: string; itemIds: string[]; secretExpiresOn: Date | null;
}
export function readBankSyncSettings(env: Record<string, string | undefined>): { settings: BankSyncSettings | null; missing: string[] }
export const BANK_SYNC_SETTINGS = Symbol('BANK_SYNC_SETTINGS') // provider: BankSyncSettings | null
```

Tabelas, com `userId` e `onDelete: Cascade` onde houver dono, nomes em snake_case como as demais:

| Modelo | Campos |
|---|---|
| `BankSync` | `userId` único, `runningSince?`, `lastAttemptAt?`, `errorCode?` (falha geral, como chave recusada) |
| `BankConnection` | `userId`, `itemId` único, `errorCode?`, `dataUpdatedAt?`, `lastSyncedAt?` |
| `BankAccount` | `connectionId`, `pluggyId` único, `type` (`BANK`/`CREDIT`), `name`, `balance`, `reservedBalance`, `creditLimit?`, `availableLimit?`, `dueDate?`, `lastSyncedAt?` |
| `BankMovement` | `accountId`, `pluggyId`, `occurredAt`, `description` (255), `amount` `Decimal(14,2)`, `status` (`PENDING`/`POSTED`), `operationType?`, `pluggyCategory?`, `isOwnTransfer`, `installmentNumber?`, `totalInstallments?`, `purchasedAt?`, `missingSince?`, `removedAt?`; único `(accountId, pluggyId)`; índice `(accountId, occurredAt)` |

- [ ] **Step 1: Testes**

```ts
it('is off without variables', …)            // {} → settings null, missing []
it('reports what is missing when partial', …) // só PLUGGY_CLIENT_ID → settings null, missing com as outras três obrigatórias, sem valores
it('splits and trims item ids', …)           // ' a , b ,' → ['a', 'b']
it('expires the secret 180 days after creation', …) // PLUGGY_SECRET_CREATED_ON '2026-12-22' → 2027-06-20
it('has no expiry without the creation date', …)    // → null
```

- [ ] **Step 2:** `npx jest bank-sync.settings` → FAIL.
- [ ] **Step 3:** Implementar. No Joi: todas opcionais e aceitando vazio; `BANK_SYNC_USER_ID` como UUID e `PLUGGY_SECRET_CREATED_ON` como data ISO quando preenchidas.
- [ ] **Step 4:** Criar a migração com `prisma migrate diff` a partir do schema e aplicar no banco de testes. `npx prisma migrate status` → em dia. A migração só pode ter `CREATE`, índices e chaves das tabelas novas.
- [ ] **Step 5:** `npx jest bank-sync.settings` e `npm run build` → PASS.
- [ ] **Step 6:** Commit `feat(bank-sync): add settings and statement tables`.

### Task 2: Cliente da Pluggy

**Files:** Create `pluggy/pluggy.types.ts`, `pluggy/pluggy.client.ts`, `tests/pluggy.client.spec.ts`

**Interfaces — Produces:**

```ts
export type PluggyErrorCode = 'KEYS_REJECTED' | 'ITEM_NOT_FOUND' | 'UNAVAILABLE';
export class PluggyError extends Error { readonly code: PluggyErrorCode }
export interface PluggySession {
  getItem(itemId: string): Promise<PluggyItem>;
  getAccounts(itemId: string): Promise<PluggyAccount[]>;
  getTransactions(accountId: string, dateFrom: string): Promise<PluggyTransaction[]>; // 'YYYY-MM-DD'
}
@Injectable() export class PluggyClient {
  authenticate(credentials: { clientId: string; clientSecret: string }): Promise<PluggySession>
}
```

- [ ] **Step 1: Testes** com `fetch` simulado, como em `bcb-selic-rate.provider.spec.ts`

```ts
it('authenticates once and sends the key in the header', …) // POST /auth; demais com X-API-KEY; nada na URL
it('follows every page', …)        // next '?accountId=a&after=x' → 2 páginas concatenadas
it('stops when the cursor repeats', …) // mesmo next duas vezes → PluggyError UNAVAILABLE
it.each([[400, 'KEYS_REJECTED'], [401, 'KEYS_REJECTED'], [500, 'UNAVAILABLE']])('maps /auth %d to %s', …)
it('maps a missing item', …)       // 404 em /items → ITEM_NOT_FOUND
it('maps network failure and timeout', …) // fetch rejeita → UNAVAILABLE
it('never puts credentials or ids in the error message', …)
```

- [ ] **Step 2:** `npx jest pluggy.client` → FAIL.
- [ ] **Step 3:** Implementar: base `https://api.pluggy.ai`, `AbortSignal.timeout(20000)`, `GET /v2/transactions`, `encodeURIComponent` nos ids. `next` é usado inteiro, como a documentação pede, e só se começar com `?`.
- [ ] **Step 4:** `npx jest pluggy.client` → PASS. **Step 5:** Commit `feat(bank-sync): add read-only pluggy client`.

### Task 3: Tradução e reconhecimento dos movimentos

**Files:** Create `pluggy/pluggy.mapper.ts`, `reconcile-movements.ts`, `tests/pluggy.mapper.spec.ts`, `tests/reconcile-movements.spec.ts`

**Interfaces — Produces:**

```ts
export interface MovementData {
  pluggyId: string; occurredAt: Date; description: string; amount: string; status: 'PENDING' | 'POSTED';
  operationType: string | null; pluggyCategory: string | null; isOwnTransfer: boolean;
  installmentNumber: number | null; totalInstallments: number | null; purchasedAt: Date | null;
}
export interface AccountData { pluggyId: string; type: 'BANK' | 'CREDIT'; name: string; balance: string; reservedBalance: string; creditLimit: string | null; availableLimit: string | null; dueDate: Date | null }
export function toAccountData(account: PluggyAccount): AccountData
export function toMovementData(transaction: PluggyTransaction, account: PluggyAccount): MovementData

export type StoredMovement = MovementData & { id: string; missingSince: Date | null; removedAt: Date | null };
export interface Reconciliation { matched: { stored: StoredMovement; incoming: MovementData }[]; created: MovementData[]; missing: StoredMovement[] }
export function reconcileMovements(stored: StoredMovement[], incoming: MovementData[]): Reconciliation
```

- [ ] **Step 1: Testes da tradução**

```ts
// conta: DEBIT -50 → '-50.00'; CREDIT 20 → '20.00'
// cartão: compra 104.94 → '-104.94'; pagamento -752.23 → '752.23'
// amount 10 (USD) com amountInAccountCurrency 55.3 → usa 55.3
// totalInstallments 1 ou ausente → os três campos de parcela nulos
// isOwnTransfer: categoria 'Same person transfer', ou documento do pagador (entrada) / recebedor (saída) igual ao taxNumber,
//   comparando só dígitos; taxNumber vazio e documento vazio → false
// JSON.stringify do resultado não contém o documento, a agência nem o número da conta
// reservedBalance soma availableAmounts; sem reservedBalances → '0.00'
```

- [ ] **Step 2: Testes do reconhecimento**

```ts
it('matches everything by id on a repeated sync', …)       // created [], missing []
it('matches an installment whose id and description changed', …) // 'LOJA*AB' → 'LOJA*ABCDEF', mesma compra, total e número
it('does not mix installments of two purchases', …)
it('matches a single purchase whose id changed', …)        // mesma data e hora e valor
it('keeps two equal rides at different times', …)          // mesmo valor, horários diferentes, ids novos → 2 matched
it('pairs identical candidates by closest description', …) // mesma hora e valor: 'A' e 'B' → 'B2' casa com 'B'
it('keeps the extra one as new', …)                        // 1 salvo, 2 iguais recebidos → 1 matched, 1 created
it('reports what did not come', …)                         // missing
it('matches a removed movement that came back', …)         // removedAt preenchido → matched
```

- [ ] **Step 3:** `npx jest pluggy.mapper reconcile` → FAIL.
- [ ] **Step 4:** Implementar as três regras do desenho, em ordem: id; parcela por compra + total + número; avulsa por data e hora + valor. Dentro de um grupo com mais de um candidato, casar primeiro descrições iguais, depois as de maior prefixo comum (texto passado por `normalizeText`).
- [ ] **Step 5:** `npx jest bank-sync` → PASS; eslint e build ok. **Step 6:** Commit `feat(bank-sync): map and reconcile bank movements`.

### Task 4: Busca e gravação

**Files:** Create `bank-sync.repository.ts`, `bank-sync.service.ts`, `tests/bank-sync.service.spec.ts`, `test/integration/repositories/bank-sync.repository.spec.ts`

**Interfaces — Consumes:** Tarefas 1 a 3. **Produces:**

```ts
export type ConnectionErrorCode = 'NEEDS_AUTHORIZATION' | 'ITEM_NOT_FOUND' | 'UPDATING' | 'UNAVAILABLE';
// BankSyncRepository
claim(userId: string, now: Date): Promise<boolean>;   // false se outra busca está em andamento
release(userId: string, errorCode: PluggyErrorCode | null): Promise<void>;
saveConnection(userId: string, itemId: string, result: { errorCode: ConnectionErrorCode | null; dataUpdatedAt?: Date; syncedAt?: Date }): Promise<{ id: string }>;
findAccountSync(pluggyId: string): Promise<{ lastSyncedAt: Date | null } | null>;
saveAccount(connectionId: string, account: AccountData, movements: MovementData[], from: Date, now: Date): Promise<{ created: number; updated: number; removed: number }>;
// BankSyncService
start(settings: BankSyncSettings): Promise<{ started: boolean }>; // volta logo; a busca segue em segundo plano
run(settings: BankSyncSettings): Promise<void>;                   // a busca em si, com a trava já obtida; nunca rejeita
```

- [ ] **Step 1: Testes de integração do repositório**

```ts
it('lets only one sync run at a time', …)          // Promise.all de 2 claims → exatamente um true; após release → true
it('takes over a lock older than 10 minutes', …)
it('saves the same data twice without changing anything', …) // 2ª vez { created: 0, updated: 0, removed: 0 }; updatedAt dos movimentos igual
it('keeps the row when the pluggy id changes', …)  // mesmo id interno, pluggyId novo
it('removes only after missing on two different days', …)
  // some 23/12 → missingSince; de novo no mesmo dia (São Paulo) → continua; some 24/12 → removedAt; volta 25/12 → os dois nulos
it('ignores missing movements before the window', …)
it('saves nothing when part of the account fails', …) // descrição inválida para o banco no meio → conta e movimentos intactos
it('refuses an empty list for an account with movements in the window', …) // PluggyError UNAVAILABLE, nada muda
```

- [ ] **Step 2: Testes do serviço**, com cliente e repositório simulados

```ts
it('fetches 12 months the first time and 60 days after', …) // agora 2026-12-22 → '2025-12-22' e '2026-10-23'
it('continues when one bank fails', …)              // 1º ITEM_NOT_FOUND, 2º ok → os dois salvos com seu resultado
it.each(['LOGIN_ERROR', 'WAITING_USER_INPUT'])('asks for authorization on %s without fetching', …)
it('asks for authorization when executionStatus is USER_AUTHORIZATION_EXPIRED', …)
it('skips a bank that is updating', …)
it('records rejected keys and releases the lock', …)
it('releases the lock on an unexpected error', …)
it('logs counts only', …)                           // nenhuma chamada do Logger contém descrição, nome, valor ou itemId
```

- [ ] **Step 3:** Rodar os dois → FAIL.
- [ ] **Step 4:** Implementar. `claim` faz `upsert` da linha e depois `updateMany` condicionado a `runningSince` nulo ou vencido, para a decisão ser do banco. `saveAccount` usa uma `$transaction` com `timeout: 30000`, `createMany` para os novos e `update` só nos que mudaram. `lastSyncedAt` da conexão só avança se todas as contas dela deram certo. "Dia" sempre em `America/Sao_Paulo`.
- [ ] **Step 5:** Rodar os dois → PASS. **Step 6:** Commit `feat(bank-sync): sync bank data in the background`.

### Task 5: Rotas

**Files:** Create `bank-statement.service.ts`, `bank-sync.guard.ts`, `bank-sync.controller.ts`, `bank-sync.module.ts`, `dto/{bank-status,bank-movement,bank-movement-query}.dto.ts`, `src/common/utils/sao-paulo-date.util.ts`, testes de cada um. Modify `src/app.module.ts`, `frontend-integration-spec.md`

**Interfaces — Produces:**

```ts
saoPauloDay(date: Date): string                                  // 'YYYY-MM-DD'
saoPauloMonthRange(year: number, month: number): { gte: Date; lt: Date } // UTC-3 fixo; o Brasil não tem horário de verão desde 2019

GET  /bank/status → BankStatusDto {
  syncing: boolean; syncDue: boolean; lastSyncedAt: string | null;
  keys: 'OK' | 'EXPIRING' | 'EXPIRED' | 'REJECTED'; keysExpireOn: string | null;
  accounts: { id; type; name; balance; reservedBalance; creditLimit; availableLimit; dueDate; dataUpdatedAt; problem: ConnectionErrorCode | null }[];
  problems: { code: ConnectionErrorCode; accountNames: string[] }[];
}
POST /bank/sync → 202 { started: boolean }                        // @Throttle de 10 por minuto
GET  /bank/movements?accountId&month&year&page&limit → { items: BankMovementDto[]; meta }
BankMovementDto { id; occurredAt; description; amount; status; installmentNumber; totalInstallments }
```

- [ ] **Step 1: Testes**

```ts
// guard: função desligada → NotFoundException; outro usuário → NotFoundException; dono → true
// mês: 2027-01-01T01:00Z pertence a dezembro/2026; saoPauloMonthRange(2026, 12) = 2026-12-01T03:00Z a 2027-01-01T03:00Z
// syncDue: nunca buscou → true; todas as conexões há 11h → false; uma há 13h → true; em andamento → false;
//   há 13h, mas tentou há 30min → false; item configurado e ainda sem conexão → true
// lastSyncedAt = a mais antiga entre as conexões configuradas
// keys: vence em 16 dias → OK; 15 → EXPIRING; hoje ou antes → EXPIRED; última falha KEYS_REJECTED → REJECTED
// conexões fora de PLUGGY_ITEM_IDS não aparecem no status nem em /movements
// movements: conta de outro usuário → 404; removidos não aparecem; mais recente primeiro, com desempate por id
// resposta de status e movements não contém itemId, pluggyId nem as chaves
```

- [ ] **Step 2:** `npx jest bank-sync sao-paulo` → FAIL.
- [ ] **Step 3:** Implementar, com Swagger como nos outros módulos e sem `@Permissions` (o guard já restringe a um usuário). Documentar as rotas em `frontend-integration-spec.md` e as variáveis em `.env.example`.
- [ ] **Step 4:** Testes, eslint e build → PASS. Subir a API sem as variáveis: `/health` 200 e `/bank/status` 404 com login.
- [ ] **Step 5: Prova com a conta real, só no banco de testes local:** rodar a busca duas vezes com as chaves de `.pluggy-teste/chaves.env`. Esperado: contagens iguais às do teste de leitura (174 e 514, mais o que entrou desde então), segunda vez sem criar nem alterar, `transactions` vazia. Relatar só contagens. Depois apagar os dados do banco de testes.
- [ ] **Step 6:** Commit `feat(bank-sync): expose bank status, sync and movements`.

### Task 6: Tela Extrato

**Files:** Create `apps/web/src/components/useBank.ts`, `components/BankAutoSync.tsx`, `app/(protected)/extrato/page.tsx`. Modify `AppShell.tsx`, `lib/types.ts`, `lib/query.ts`, `globals.css`

**Interfaces — Consumes:** rotas da Tarefa 5. **Produces:**

```ts
export const bankKeys = { all: ['bank'], status: [...], movements: (params) => [...] } // fora do prefixo 'finance'
useBankStatus(): { status: BankStatus | null; enabled: boolean } // 404 → enabled false, sem repetir e sem mostrar erro
useBankMovements(accountId, month, year, page)
useBankSync(): { sync(): Promise<void>; pending: boolean }
```

- [ ] **Step 1:** Status consultado ao abrir; enquanto `syncing`, a cada 3 s. Quando termina, invalidar `bankKeys.all`.
- [ ] **Step 2:** `BankAutoSync`, dentro de `AppShell`: se `syncDue`, chama `POST /bank/sync` uma vez por abertura do app. Falha aqui não mostra erro fora da tela Extrato.
- [ ] **Step 3:** Item `['/extrato', 'nordicWealth', 'Extrato', 'ᛖ']` no menu, depois de Despesas, só com `enabled`.
- [ ] **Step 4:** Tela: cartões de conta (nome; saldo e reservado; no cartão, limite disponível e vencimento), seleção da conta, seletor de mês do app, lista com data em Brasília, descrição, "3 de 10", "Pendente", valor com sinal, e páginas como em Despesas. Topo: "Dados do banco de 22/12, 08:31" e "Atualizar" ("Atualizando..." e travado durante a busca). Texto fixo: "O extrato ainda não conta nos seus totais." Mês vazio: "Nenhum movimento neste mês". "Ocultar valores" vale aqui.
- [ ] **Step 5:** Avisos, com texto exato:

| Situação | Texto |
|---|---|
| `NEEDS_AUTHORIZATION` | A conexão com {nomes} precisa ser autorizada de novo no [Meu Pluggy](https://meu.pluggy.ai). |
| `ITEM_NOT_FOUND` | Um banco configurado não foi encontrado na Pluggy. Confira o código em PLUGGY_ITEM_IDS. |
| `UPDATING`, `UNAVAILABLE` | Não foi possível atualizar {nomes} agora. Mostrando os dados anteriores. |
| `EXPIRING` | A chave da Pluggy vence em {data}. Gere uma nova e atualize no Render. |
| `EXPIRED`, `REJECTED` | A chave da Pluggy venceu ou foi recusada. Gere uma nova e atualize no Render. |

Sem conta salva ainda, {nomes} vira "seu banco".

- [ ] **Step 6:** typecheck e build → ok.
- [ ] **Step 7: Conferir no navegador** em 1280px e 375px, com Pluggy simulada: primeira abertura busca sozinha uma vez e preenche; reabrir em seguida não busca; "Atualizar" busca; trocar conta e mês; movimento de 31/12 22h em dezembro; cada aviso da tabela; usuário sem a função não vê o menu e `/extrato` mostra "Página não disponível"; painel e Despesas com os mesmos totais de antes.
- [ ] **Step 8:** Commit `feat(web): add bank statement page`.

### Task 7: Verificação final

- [ ] **Step 1:** `npx jest --maxWorkers=3`, integração, eslint, build da API e da web → tudo passa.
- [ ] **Step 2:** `git diff main -- apps/mobile src/modules/{transactions,payables,recurrences,cycles,dashboard,settlement,goals}` → vazio.
- [ ] **Step 3:** Procurar no diff completo por chave, `itemId`, CPF e nome real → nada. Parar o que foi iniciado.

## Para ligar em produção (feito pela pessoa, depois dos merges)

Preencher no Render: `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_ITEM_IDS`, `BANK_SYNC_USER_ID` (o `id` da própria conta na tabela `users`) e `PLUGGY_SECRET_CREATED_ON`. Sem isso, nada muda no app.
