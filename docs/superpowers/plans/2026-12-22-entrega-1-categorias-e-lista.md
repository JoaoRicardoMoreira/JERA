# Entrega 1: categorias editáveis e lista de lançamentos — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar criar, renomear e excluir categorias, e fazer Receitas e Despesas mostrarem todos os lançamentos do mês com busca, filtro por categoria e agrupamento por estabelecimento.

**Architecture:** O módulo `categories` ganha escrita; excluir move as referências em uma transação do banco. O módulo `transactions` ganha filtros no histórico e duas consultas do mês inteiro (`/totals` e `/groups`). A web passa a ler a lista dessas rotas, com React Query, em vez dos 100 itens que vêm em `/overview`.

**Tech Stack:** NestJS 10, Prisma 6.19, PostgreSQL 16, Jest; Next 15.5, React 19, React Query 5. Nenhuma dependência nova, nenhuma migração.

**Spec:** `docs/superpowers/specs/2026-12-22-importacao-bancaria-design.md`, seção "1. Preparação".

## Global Constraints

- "Excluir uma categoria em uso pede para escolher outra do mesmo tipo, que recebe lançamentos, recorrências e contas a pagar; os orçamentos da excluída são removidos."
- "Criar uma categoria com o nome de uma excluída a restaura (o índice único inclui excluídas)."
- "Totais, contagem e distribuição por categoria consideram o mês inteiro, não a página."
- O tipo da categoria (receita ou despesa) não muda depois de criada. Nome: 1 a 80 caracteres.
- Comparação de nomes e busca ignoram maiúsculas, acentos e espaços repetidos.
- `/overview` e `GET /transactions/history` sem os filtros novos continuam respondendo igual: o app mobile e versões da web em cache dependem deles.
- Categorias não usam `@Permissions`, como a rota `GET /categories` de hoje: permissões ficam gravadas por usuário, e uma nova bloquearia as contas existentes. Todo acesso filtra por `userId`.
- As mensagens de erro novas têm acento, porque a web as mostra como vieram.
- Mobile (Expo) não é alterado. A web não tem testes automatizados: valida-se com typecheck, build e navegador, sem instalar ferramenta.
- Commits no padrão Conventional Commits. Nada de `push` sem pedido.

## Review Focus

1. Buscar "farmacia" quando o lançamento é "Farmácia", ou "99%" com caractere especial: acha o texto literal, sem erro (Tarefas 3 e 4).
2. Renomear para o nome de uma categoria excluída: funciona, em vez de falhar no índice único (Tarefa 1).
3. Criar "alimentação" já existindo "Alimentacao": avisa que já existe, em vez de duplicar (Tarefa 2).
4. Excluir o último item da última página: a lista volta para a página anterior, sem ficar vazia (Tarefa 6).
5. Usar como substituta uma categoria de outro usuário, de outro tipo, excluída ou a própria: recusa e não altera nada (Tarefa 2).

## Divisão em PRs

- **PR 1**, branch `feat/categorias-editaveis` a partir de `main` atualizado: Tarefas 1, 2 e 5. O primeiro commit inclui o desenho e este plano.
- **PR 2**, branch `feat/lista-lancamentos` a partir da branch do PR 1: Tarefas 3, 4 e 6.

Ordem de execução: 1, 2, 5, 3, 4, 6, 7. Se um PR passar de ~400 linhas sem contar testes, separar API e web.

## Arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/common/utils/text.util.ts` (novo) | Normalizar texto para comparar |
| `src/modules/categories/*` | Escrita de categorias |
| `src/modules/categories/dto/{create-category,update-category,delete-category-query,category-usage}.dto.ts` (novos) | Contratos |
| `src/modules/transactions/transaction-groups.ts` (novo) | Agrupar por estabelecimento, função pura |
| `src/modules/transactions/dto/{transaction-totals,transaction-group}.dto.ts` (novos) | Contratos |
| `apps/web/src/app/(protected)/categorias/page.tsx` (novo) | Tela de categorias |
| `apps/web/src/components/CategoryModals.tsx` (novo) | Janelas de criar/renomear e excluir |
| `apps/web/src/components/useTransactions.ts` (novo) | Consultas da lista |
| `apps/web/src/components/TransactionList.tsx`, `TransactionGroups.tsx` (novos) | Lista com filtros; grupos |
| `apps/web/src/components/TransactionsPage.tsx` | Fica só com topo, distribuição e janela de edição |

## Banco para os testes de integração

```bash
docker compose up -d postgres_test
export TEST_DATABASE_URL="postgresql://finance_user:finance_password@localhost:5433/finance_control_test?schema=public"
DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy
```

Rodar com `RUN_DATABASE_TESTS=true npm run test:integration -- <arquivo>`. São os valores de exemplo que já estão em `.env.example`. Ao terminar tudo: `docker compose stop postgres_test`.

---

### Task 1: Repositório de categorias

**Files:**
- Create: `src/common/utils/text.util.ts`, `src/common/utils/text.util.spec.ts`
- Modify: `src/modules/categories/interfaces/category-repository.interface.ts`, `src/modules/categories/categories.repository.ts`
- Modify: `src/modules/categories/tests/categories.service.spec.ts` (mock com os métodos novos)
- Test: `test/integration/repositories/categories.repository.spec.ts`

**Interfaces:**
- Produces:

```ts
// text.util.ts
export const normalizeText = (value: string): string // sem acento, minúsculo, trim, espaços únicos

// category-repository.interface.ts
export interface CategoryUsage { transactions: number; recurrences: number; payables: number; budgets: number }
export interface CategoryRepository {
  findManyByUserId(userId: string): Promise<CategoryEntity[]>;
  findByTypeIncludingDeleted(userId: string, type: TransactionType): Promise<CategoryEntity[]>;
  findActiveById(userId: string, categoryId: string): Promise<CategoryEntity | null>;
  create(data: { userId: string; name: string; type: TransactionType }): Promise<CategoryEntity>;
  restore(category: CategoryEntity, name: string): Promise<CategoryEntity>;
  rename(category: CategoryEntity, name: string): Promise<CategoryEntity>;
  countUsage(userId: string, categoryId: string): Promise<CategoryUsage>;
  remove(userId: string, categoryId: string, replacementId?: string): Promise<void>;
}
```

- [ ] **Step 1: Teste de `normalizeText`**

```ts
it.each([
  ['  Alimentação ', 'alimentacao'],
  ['FARMÁCIA   São  João', 'farmacia sao joao'],
  ['99% Off_', '99% off_'],
])('normaliza %p', (input, expected) => expect(normalizeText(input)).toBe(expected));
```

- [ ] **Step 2:** `npx jest text.util` → FAIL, módulo não existe.
- [ ] **Step 3:** Implementar com `normalize('NFD')` e remoção de `\p{Diacritic}`.
- [ ] **Step 4:** `npx jest text.util` → PASS.
- [ ] **Step 5: Testes de integração do repositório**

```ts
it('moves references to the replacement and removes budgets', async () => {
  // usuário com categorias A e B; em A: 1 lançamento ativo, 1 lançamento excluído,
  // 1 recorrência, 1 conta a pagar e 1 orçamento; em B: 1 orçamento
  expect(await repository.countUsage(user.id, a.id)).toEqual({ transactions: 1, recurrences: 1, payables: 1, budgets: 1 });
  await repository.remove(user.id, a.id, b.id);
  expect(await prisma.transaction.count({ where: { categoryId: b.id } })).toBe(2);
  expect(await prisma.recurrence.count({ where: { categoryId: b.id } })).toBe(1);
  expect(await prisma.payable.count({ where: { categoryId: b.id } })).toBe(1);
  expect(await prisma.goal.count({ where: { categoryId: a.id, deletedAt: null } })).toBe(0);
  expect(await prisma.goal.count({ where: { categoryId: b.id, deletedAt: null } })).toBe(1);
  expect(await repository.findActiveById(user.id, a.id)).toBeNull();
});
it('does not touch data from another user', async () => {
  await repository.remove(otherUser.id, a.id, b.id);
  expect(await repository.findActiveById(user.id, a.id)).not.toBeNull();
  expect(await prisma.transaction.count({ where: { categoryId: a.id } })).toBe(1);
});
it('renames to the name of a deleted category', async () => {
  // "Mercado" excluída, "Compras" ativa, mesmo tipo
  expect((await repository.rename(compras, 'Mercado')).name).toBe('Mercado');
});
it('restores a deleted category keeping its id', async () => {
  expect(await repository.restore(deleted, 'Mercado')).toMatchObject({ id: deleted.id, name: 'Mercado', deletedAt: null });
});
```

- [ ] **Step 6:** Rodar o arquivo → FAIL, métodos não existem.
- [ ] **Step 7:** Implementar. `remove` usa uma única `$transaction`: confirma que a categoria é do usuário (senão sai sem alterar), move lançamentos, recorrências e contas **inclusive excluídos** quando há substituta, marca `deletedAt` nos orçamentos e na categoria. `rename`, também em transação, apaga fisicamente a categoria **já excluída** com o mesmo `userId`, `type` e nome exato antes de renomear; ela não tem mais dados ativos. `countUsage` conta só registros com `deletedAt: null`.
- [ ] **Step 8:** Rodar o arquivo e `npx jest categories` → PASS.
- [ ] **Step 9:** Commit `feat(categories): add write operations to repository`.

### Task 2: Rotas de categorias

**Files:**
- Create: `src/modules/categories/dto/{create-category,update-category,delete-category-query,category-usage}.dto.ts`, `src/modules/categories/dto/tests/create-category.dto.spec.ts`
- Modify: `src/modules/categories/categories.service.ts`, `categories.controller.ts`, `interfaces/category-service.interface.ts`, `validators/category.validator.ts`
- Test: `src/modules/categories/tests/categories.service.spec.ts`

**Interfaces:**
- Consumes: `CategoryRepository`, `CategoryUsage`, `normalizeText` (Tarefa 1).
- Produces:

| Rota | Corpo ou query | Resposta |
|---|---|---|
| `POST /categories` | `{ name, type }` | 201 `CategoryResponseDto` |
| `PATCH /categories/:id` | `{ name }` | 200 `CategoryResponseDto` |
| `GET /categories/:id/usage` | — | 200 `CategoryUsageDto` (campos de `CategoryUsage`) |
| `DELETE /categories/:id` | `?replacementId=<uuid>` opcional | 204 |

```ts
create(userId: string, dto: CreateCategoryDto): Promise<CategoryResponseDto>
rename(userId: string, categoryId: string, dto: UpdateCategoryDto): Promise<CategoryResponseDto>
getUsage(userId: string, categoryId: string): Promise<CategoryUsageDto>
remove(userId: string, categoryId: string, replacementId?: string): Promise<void>
```

Erros, com `code` e `message` exatos:

| Situação | HTTP | `code` | `message` |
|---|---|---|---|
| Categoria não encontrada | 404 | `CATEGORY_NOT_FOUND` | Categoria não encontrada. |
| Outra ativa com nome equivalente | 409 | `CATEGORY_ALREADY_EXISTS` | Você já tem uma categoria com esse nome. |
| Excluir em uso sem substituta | 409 | `CATEGORY_IN_USE` | Escolha outra categoria para receber os lançamentos. |
| Substituta inválida | 422 | `CATEGORY_INVALID_REPLACEMENT` | Escolha outra categoria do mesmo tipo. |

- [ ] **Step 1: Testes do serviço** (repositório simulado)

```ts
it('rejects a name equivalent to an active category', …)      // ativa "Alimentacao", criar "alimentação" → ConflictException; create não chamado
it('restores a deleted category instead of creating', …)      // excluída "Mercado", criar "mercado" → restore(excluída, 'mercado'); create não chamado
it('prefers the deleted category with the exact name', …)     // excluídas "mercado" e "Mercado", criar "Mercado" → restore da segunda
it('allows changing only the spelling of the same category', …) // renomear "Alimentacao" para "Alimentação" → rename chamado
it('requires a replacement when in use', …)                   // countUsage.transactions = 1, sem substituta → ConflictException; remove não chamado
it('removes without replacement when only budgets exist', …)  // budgets = 1, demais 0 → remove(userId, id, undefined)
it.each(['mesma categoria', 'outro tipo', 'não encontrada'])('rejects replacement: %s', …) // UnprocessableEntityException; remove não chamado
it('returns 404 for a category from another user', …)         // findActiveById → null em rename, getUsage e remove → NotFoundException
```

- [ ] **Step 2: Teste do DTO:** `'  Casa   nova '` vira `'Casa nova'`; `'   '`, 81 caracteres e `type: 'X'` são recusados por `validate`.
- [ ] **Step 3:** `npx jest categories` → FAIL.
- [ ] **Step 4:** Implementar DTOs (trim e espaços únicos com `@Transform`, `@IsString`, `@Length(1, 80)`, `@IsEnum(TransactionType)`, `@IsUUID`), serviço, validador e rotas, com Swagger e `ParseUUIDPipe` como em `transactions.controller.ts`.
- [ ] **Step 5:** `npx jest categories` → PASS; `npx eslint "src/**/*.ts"` sem erros; `npm run build` ok.
- [ ] **Step 6:** Commit `feat(categories): add create, rename and delete endpoints`.

### Task 3: Filtros no histórico e totais do mês

**Files:**
- Create: `src/modules/transactions/dto/transaction-totals.dto.ts`
- Modify: `src/modules/transactions/dto/transaction-query.dto.ts`, `interfaces/{transaction-repository,transaction-service}.interface.ts`, `transactions.repository.ts`, `transactions.service.ts`, `transactions.controller.ts`
- Test: `test/integration/repositories/transactions.repository.spec.ts`, `src/modules/transactions/tests/transactions.service.spec.ts`

**Interfaces:**
- Consumes: `normalizeText` (Tarefa 1).
- Produces:

```ts
// TransactionQueryDto ganha:
search?: string      // até 100 caracteres, trim; vazio equivale a ausente
categoryId?: string  // UUID ou 'none' (sem categoria)

export interface TransactionPeriodFilter {
  userId: string; month: number; year: number; type?: TransactionType;
  search?: string; categoryId?: string | null; // null = sem categoria
}
export interface TransactionHistoryFilter extends TransactionPeriodFilter, PaginationOptions {}
export interface TransactionCategoryTotal { categoryId: string | null; categoryName: string | null; total: string; count: number }

// TransactionRepository ganha:
findByPeriod(filter: TransactionPeriodFilter): Promise<TransactionEntity[]>;          // mês inteiro, mais recente primeiro
sumByCategory(filter: TransactionPeriodFilter): Promise<TransactionCategoryTotal[]>;  // maior total primeiro

// GET /transactions/totals?month&year&type → TransactionTotalsDto
{ total: string; count: number; categories: TransactionCategoryTotal[] }
getTotals(userId: string, query: TransactionQueryDto): Promise<TransactionTotalsDto>
```

- [ ] **Step 1: Testes de integração**

```ts
it('searches ignoring case and accents and treats symbols literally', async () => {
  // descrições: 'Farmácia São João', 'Desconto 99%', 'Corrida 99', null
  expect(await descriptions({ search: 'farmacia sao' })).toEqual(['Farmácia São João']);
  expect(await descriptions({ search: '99%' })).toEqual(['Desconto 99%']);
  expect(await descriptions({ search: 'nada' })).toEqual([]);
});
it('filters by category and by missing category', …)   // categoryId: id → só dela; null → só as sem categoria
it('counts and pages over the filtered set', …)        // 3 resultados, limit 2, page 2 → 1 item, meta.totalItems 3
it('sums the whole month by category', …)              // 120 despesas de 1.00 em A, 1 de 50.00 sem categoria, 1 excluída e 1 de outro mês
  // → [{A, total '120.00', count 120}, {categoryId: null, categoryName: null, total '50.00', count 1}]
```

- [ ] **Step 2: Testes do serviço:** `categoryId: 'none'` chega ao repositório como `null`; sem `categoryId` chega `undefined`; `getTotals` soma `['120.00', '50.10']` em `total: '170.10'`, `count` somado; mês vazio → `{ total: '0.00', count: 0, categories: [] }`.
- [ ] **Step 3:** Rodar os dois → FAIL. O teste que já existe, `creates and lists history only...`, continua passando sem alteração.
- [ ] **Step 4:** Implementar. Um método privado monta o `where` usado por `findHistory`, `findByPeriod` e `sumByCategory`. Com `search`, ele antes lê `id` e `description` do período, compara com `normalizeText(...).includes(...)` em memória e filtra por `id in (...)`: evita extensão do Postgres, e o período é sempre um mês. `sumByCategory` usa `groupBy`; somas com `Prisma.Decimal`.
- [ ] **Step 5:** Rodar os dois e `npx jest overview` → PASS.
- [ ] **Step 6:** Commit `feat(transactions): add search, category filter and month totals`.

### Task 4: Agrupamento por estabelecimento

**Files:**
- Create: `src/modules/transactions/transaction-groups.ts`, `src/modules/transactions/tests/transaction-groups.spec.ts`, `src/modules/transactions/dto/transaction-group.dto.ts`
- Modify: `src/modules/transactions/transactions.service.ts`, `transactions.controller.ts`, `interfaces/transaction-service.interface.ts`

**Interfaces:**
- Consumes: `findByPeriod`, `TransactionQueryDto` (Tarefa 3), `normalizeText`.
- Produces:

```ts
export interface TransactionGroupDto { key: string; name: string; count: number; total: string; items: TransactionResponseDto[] }
export function groupByMerchant(transactions: TransactionResponseDto[]): TransactionGroupDto[]
// GET /transactions/groups?month&year&type&search&categoryId → TransactionGroupDto[] (page e limit ignorados)
getGroups(userId: string, query: TransactionQueryDto): Promise<TransactionGroupDto[]>
```

- [ ] **Step 1: Testes da função**

```ts
it('joins spellings that differ only by case, accents and spaces', …)
  // 'Farmácia Central' 10.10, 'FARMACIA  CENTRAL' 20.20 → 1 grupo, name 'Farmácia Central' (primeiro da lista), count 2, total '30.30'
it('orders by total and then by name', …)          // B 5.00, A 5.00, C 9.00 → C, A, B
it('puts entries without description together', …) // null e '' → key '', name 'Sem descrição', count 2
it('keeps the received order inside the group', …)
```

- [ ] **Step 2:** `npx jest transaction-groups` → FAIL.
- [ ] **Step 3:** Implementar a função (chave = `normalizeText(description ?? '')`, soma com `Prisma.Decimal`), o serviço e a rota. Prefixos como `PG *` ficam para a entrega 4, que define os apelidos.
- [ ] **Step 4:** `npx jest transactions transaction-groups` → PASS; eslint e build ok.
- [ ] **Step 5:** Commit `feat(transactions): group month entries by merchant`.

### Task 5: Tela de categorias

**Files:**
- Create: `apps/web/src/app/(protected)/categorias/page.tsx`, `apps/web/src/components/CategoryModals.tsx`
- Modify: `apps/web/src/components/FinanceProvider.tsx`, `AppShell.tsx` (item `['/categorias', 'nordicSettings', 'Categorias', 'ᚷ']` no fim do menu), `apps/web/src/lib/types.ts`, `apps/web/src/app/globals.css`

**Interfaces:**
- Consumes: rotas da Tarefa 2; `FormModal`, `PageChrome` com `showPeriodControls={false}`.
- Produces, no contexto de `useFinance()` (via `mutate`, para o erro aparecer na janela):

```ts
createCategory(input: { name: string; type: TransactionType }): Promise<void>
renameCategory(id: string, name: string): Promise<void>
deleteCategory(id: string, replacementId?: string): Promise<void>
```

- [ ] **Step 1:** Tela com duas listas, "Despesas" e "Receitas"; cada linha com nome, "Renomear" e "Excluir"; botão "+ Nova categoria". Lista vazia: "Nenhuma categoria de despesa" ou "Nenhuma categoria de receita".
- [ ] **Step 2:** `CategoryFormModal`: nome (`maxLength={80}`, obrigatório) e, ao criar, tipo. Ao renomear, só o nome.
- [ ] **Step 3:** `CategoryDeleteModal`: consulta `/categories/:id/usage` ao abrir, com o botão desabilitado até responder; falha na consulta mostra o erro. Textos:
  - em uso: "34 lançamentos, 1 recorrência e 2 contas a pagar vão para:" + seletor obrigatório com as outras do mesmo tipo (omitir as contagens zero; singular quando 1);
  - em uso e sem outra do tipo: "Crie outra categoria de despesa antes de excluir esta." (ou "de receita"), botão desabilitado;
  - com orçamento: "Os orçamentos desta categoria serão removidos.";
  - sem uso: "Esta categoria não tem lançamentos."
- [ ] **Step 4:** `npm --prefix apps/web run typecheck` e `npm run web:build` → ok.
- [ ] **Step 5: Conferir no navegador** com API e banco de teste locais, em 1280px e 375px: criar; nome repetido mostra "Você já tem uma categoria com esse nome."; renomear atualiza a lista e o seletor de novo lançamento; excluir em uso move os lançamentos; recriar com o mesmo nome funciona.
- [ ] **Step 6:** Commit `feat(web): add categories page`.

### Task 6: Lista de Receitas e Despesas

**Files:**
- Create: `apps/web/src/components/useTransactions.ts`, `TransactionList.tsx`, `TransactionGroups.tsx`
- Modify: `apps/web/src/components/TransactionsPage.tsx`, `apps/web/src/lib/query.ts`, `apps/web/src/lib/types.ts`, `apps/web/src/app/globals.css`

**Interfaces:**
- Consumes: `/transactions/history`, `/totals`, `/groups` (Tarefas 3 e 4).
- Produces:

```ts
export const PAGE_SIZE = 50;
export interface TransactionFilters { search: string; categoryId: string } // '' = todas; 'none' = sem categoria
useTransactionTotals(type): UseQueryResult<TransactionTotals>
useTransactionPage(type, filters, page, enabled): UseQueryResult<{ items: Transaction[]; meta: PaginationMeta }>
useTransactionGroups(type, filters, enabled): UseQueryResult<TransactionGroup[]>
// financeKeys.transactions(kind, params), sob o prefixo 'finance': toda gravação já invalida
```

- [ ] **Step 1:** Hooks com `signal`, `keepPreviousData` e mês/ano de `useFinance()`.
- [ ] **Step 2:** `TransactionsPage` usa `useTransactionTotals` em valor, contagem e distribuição do topo, sem depender dos filtros. Deixa de ler `data.transactions`.
- [ ] **Step 3:** `TransactionList`: busca (`type="search"`, espera 300 ms), seletor de categoria ("Todas as categorias", as do tipo, "Sem categoria"), caixa "Agrupar por estabelecimento", tabela, "1–50 de 141" e botões "Anterior" e "Próxima" só quando há mais de uma página. A contagem do título usa `meta.totalItems`.
- [ ] **Step 4:** Mudar mês, busca ou categoria volta à página 1. Se `page > meta.totalPages` e há resultados, ir para `meta.totalPages`.
- [ ] **Step 5:** `TransactionGroups`: cada grupo em `<details>`, com nome, quantidade e soma; dentro, data, descrição, categoria, valor, "Editar" e "Excluir".
- [ ] **Step 6:** Estados: carregando; erro com "Tentar de novo"; sem resultado com filtro "Nenhum lançamento encontrado" e "Limpar filtros"; mês vazio mantém o texto atual. "Ocultar valores" vale também para grupos.
- [ ] **Step 7:** typecheck e build → ok.
- [ ] **Step 8: Conferir no navegador** com 141 despesas no mês, em 1280px e 375px: topo mostra 141 e a soma do mês em qualquer página ou filtro; busca sem acento; filtro "Sem categoria"; grupos somam o mesmo total; excluir o único item da página 3 leva à página 2; editar um item dentro do grupo atualiza topo e lista; trocar o mês volta à página 1.
- [ ] **Step 9:** Commit `feat(web): paginate, search and group transactions`.

### Task 7: Verificação final

- [ ] **Step 1:** `npx jest --maxWorkers=3`, `RUN_DATABASE_TESTS=true npm run test:integration`, `npx eslint "src/**/*.ts"`, `npm run build`, `npm run web:build` → tudo passa. Falha que já existia antes entra no relato, com o nome do teste.
- [ ] **Step 2:** `git diff --stat main -- apps/mobile` → vazio. As dependências do mobile não estão instaladas aqui, então a compatibilidade dele é garantida pelos testes de `findHistory` sem filtros (Tarefa 3).
- [ ] **Step 3:** Parar o que foi iniciado: servidores locais e `postgres_test`.

## Fica para depois

`/overview` continua mandando até 100 lançamentos que a web nova não usa. Remover só depois que a versão nova da web estiver em uso, para não quebrar versões em cache.
