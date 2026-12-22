# Importação bancária automática (Open Finance via Pluggy)

Data: 2026-12-22 · Situação: aguardando aprovação

## Intenção

O dono do Jera quer parar de cadastrar lançamentos à mão. Os movimentos da conta e do cartão devem
entrar sozinhos, com categoria, e só os casos duvidosos devem pedir atenção.

**Dá certo se:** em um mês normal, a pessoa abre o app, vê gastos e renda corretos e resolve poucos
itens de revisão, sem digitar nada.

**Fracassa se, mesmo funcionando:** contar transferência própria como renda, contar a fatura além das
compras, duplicar o que já foi lançado ou trocar a digitação por aprovação item a item.

## Decisões da pessoa

- Entrada **automática**; revisão só para dúvidas.
- **Caminho A:** extrato bancário separado; só gasto e renda reais viram lançamentos.
- Entram também: categorias editáveis, lista que aguenta volume, contas e cartões, parcelas, saldo real
  e assinaturas detectadas.
- Fora: ligar a reserva do banco à meta de reserva. Entrou depois, no [desenho dos investimentos](2026-12-22-investimentos-do-banco-design.md).

Os demais pontos são propostas deste desenho, abertas a correção.

## Fora do escopo

- Outros usuários conectarem bancos. O acesso gratuito da Pluggy só cobre contas do mesmo titular.
- Investimentos, pagamentos, notificações, importação por arquivo, app mobile (Expo) e mudança visual geral.
- Converter o histórico anterior à data de início em lançamentos.

## Caminhos considerados

| Caminho | Vantagem | Custo |
|---|---|---|
| **A. Extrato separado (escolhido)** | As somas atuais não mudam; o que foi ignorado fica visível com o motivo; dá para reprocessar | Tabelas e uma tela a mais |
| B. Tudo em `Transaction`, com marca "não contar" | Uma lista só | Painel, orçamentos, ciclo e assentamento precisam respeitar a marca; esquecer uma vez mostra número errado |
| C. Importar arquivo OFX/CSV | Não depende de terceiro | Continua manual; fica como reserva se a Pluggy mudar as regras |

## O que os dados reais mostraram

Teste de leitura com uma conta e um cartão. Isto é fato observado e orienta as regras:

- `providerId` veio vazio em todos os movimentos. O `id` da Pluggy pode mudar.
- Na mesma compra parcelada, a descrição **muda** entre a parcela pendente e a lançada (nome truncado).
- Todas as parcelas futuras já vêm, com data própria, `purchaseDate`, número e total de parcelas.
- `purchaseDate` só existe em compra parcelada. Nas demais, `date` traz data e hora da compra.
- `billForecastDate` traz o mês da fatura (AAAA-MM) de toda compra e parcela do cartão, mesmo com a fatura
  aberta. Conferido em 22/12/2026: igual ao vencimento real nos 418 movimentos com fatura fechada. Não consta
  na documentação da Pluggy, então pode faltar em outros bancos. Pagamentos de fatura vêm sem ele.
- Compras iguais no mesmo dia, com o mesmo valor e descrição, podem ser legítimas.
- As datas vêm em UTC. Parcelas costumam vir às 03:00 UTC, meia-noite em Brasília.
- O pagamento da fatura sai da conta com categoria errada ("Services"). O que o identifica é a operação
  `OPERACAO_CREDITO` com descrição "Pagamento de fatura" ou "Pagamento Cartão de crédito". Pagar cartão por
  Pix vem com a categoria `Credit card payment`. No cartão, o pagamento entra como `PAGAMENTO_FATURA`.
- Reserva vem com a operação `TRANSFERENCIA_SALDO_RESERVADO`; rendimento, `RESGATE_APLIC_FINANCEIRA` com a
  categoria `Proceeds interests and dividends`.
- O nome da outra pessoa no Pix já vem na descrição.
- Na conta, gasto é negativo. No cartão, compra é positiva e pagamento é negativo.
- `paymentData` traz o documento de pagador e recebedor em boa parte dos movimentos, e a conta traz
  `taxNumber`. Comparar os dois identifica transferência própria.
- O total da fatura nem sempre fecha com a soma das compras. **A base é o movimento, não a fatura.**

## Comportamento

### 1. Preparação (não depende da Pluggy)

**Categorias.** Criar, renomear e excluir. Excluir uma categoria em uso pede para escolher outra do mesmo
tipo, que recebe lançamentos, recorrências e contas a pagar; os orçamentos da excluída são removidos.
Criar uma categoria com o nome de uma excluída a restaura (o índice único inclui excluídas).

**Receitas e Despesas.** Mostram todos os lançamentos do mês, paginados no servidor, com busca por
descrição, filtro por categoria e opção de agrupar por estabelecimento. O grupo mostra quantidade e soma e
abre os itens. Totais, contagem e distribuição por categoria consideram o mês inteiro, não a página.

    Despesas · Janeiro                       [buscar...]  [categoria v]
    [x] Agrupar por estabelecimento
    > App de transporte          34 lançamentos      R$ 312,40
    v Supermercado                3 lançamentos      R$ 210,00
        12/01  Compra            R$ 80,00   Editar  Excluir

### 2. Extrato

**Conexão.** As chaves ficam em variáveis de ambiente no Render: `PLUGGY_CLIENT_ID`,
`PLUGGY_CLIENT_SECRET`, `PLUGGY_ITEM_IDS` (separados por vírgula), `BANK_SYNC_USER_ID`,
`BANK_SYNC_START_DATE` (padrão `2027-01-01`) e `PLUGGY_SECRET_CREATED_ON`. Todas opcionais: sem elas, a
função fica desligada e o app funciona como hoje. Só o usuário de `BANK_SYNC_USER_ID` vê a função; para os
demais, as rotas respondem 404 e as telas não aparecem.

**Quando busca.** Ao abrir o app, se a última busca bem-sucedida tiver mais de 12 horas, e pelo botão
"Atualizar". A busca roda sem travar a tela, e só uma por vez. A Pluggy renova os dados a cada 24 horas;
o app mostra a data deles.

**O que busca.** Contas, cartões e movimentos. Na primeira vez, todo o histórico disponível (até 12 meses),
usado para detectar assinaturas. Depois, os últimos 60 dias e tudo que tiver data futura.

**O que guarda.** Conta: nome, tipo, saldo, saldo reservado, limite, vencimento. Movimento: id da Pluggy,
conta, data, descrição, valor, tipo, situação, operação, categoria da Pluggy, parcela, total e data da
compra. **Não guarda** CPF/CNPJ, agência, número de conta ou de cartão nem `paymentData`; a comparação de
documentos acontece em memória e só o resultado ("transferência própria") é salvo. A descrição é guardada
como veio, e pode trazer o nome de quem recebeu ou enviou um Pix, como no extrato do banco.

**Reconhecer o mesmo movimento entre buscas**, nesta ordem, sempre dentro da mesma conta:
1. mesmo `id` da Pluggy;
2. parcela: mesma data e hora de compra, total e número de parcela;
3. não parcelado: mesma data e hora e mesmo valor, se o movimento salvo não veio na busca atual.

Se houver mais de um candidato, casa por ordem de descrição semelhante; sobras são movimentos novos.

**Movimento que some.** Só é tratado como removido se faltar em duas buscas seguidas, em dias diferentes, com
a janela consultada cobrindo sua data. Aí a ligação dele é desfeita (ver "Desfazer uma ligação"). Se voltar,
as regras rodam de novo.

**Tela Extrato.** Lista por conta e mês, com o destino de cada movimento: virou lançamento, para revisar,
ou não conta (com o motivo). É possível mudar o destino ali. No topo, os totais do mês para conferir com o app do
banco: a fatura do cartão (compras menos estornos, sem os pagamentos), ou quanto entrou e saiu da conta.

### 3. Lançamentos automáticos

Vale para movimentos que contam a partir da data de início, inclusive parcelas de compras antigas.

**Cartão conta no mês da fatura** (ajuste de 22/12/2026, pedido depois da entrega 3). Uma compra de 22/12 que cai
na fatura de janeiro é um gasto de janeiro, à vista ou parcelada. O lançamento fica no dia do vencimento da fatura e
mostra o dia da compra. O Extrato do cartão também é separado por fatura. A ligação com contas cadastradas continua
comparando o dia da compra com o vencimento da conta. Se o banco não informar a fatura, vale o dia da compra; se
deixar de informar, vale a última informada. Um lançamento que a pessoa digitou fica na data que ela escolheu, mesmo
ligado a uma compra do cartão. Uma assinatura cadastrada e cobrada no cartão pesa uma vez por mês, pela fatura: a
cobrança seguinte, que só cai na próxima, não é prevista de novo no mesmo mês.

A data é convertida para Brasília e salva às 12:00 UTC, como os lançamentos manuais.

As regras rodam nesta ordem, e a primeira que servir decide:

| # | Movimento | Destino |
|---|---|---|
| 1 | Pessoa já decidiu esse movimento, ou ensinou que esse estabelecimento ou pessoa "não conta" | Segue a decisão |
| 2 | Pagamento de fatura no lado do cartão | Não conta |
| 3 | Saída da conta que é pagamento de cartão e casa com um pagamento recebido em cartão conectado (mesmo valor, até 5 dias) | Não conta |
| 4 | Pagamento de cartão sem par | Revisar: pode ser cartão não conectado |
| 5 | Reserva, aplicação ou resgate, ou transferência entre contas do mesmo titular | Não conta; reserva, aplicação e resgate contam como aporte ([desenho](2026-12-22-investimentos-do-banco-design.md)) |
| 6 | Estorno no cartão que casa com uma única compra anterior de mesmo estabelecimento e valor | Os dois não contam |
| 7 | Outro estorno | Revisar |
| 8 | Casa com conta a pagar, recorrência ou lançamento manual | Liga ao existente (abaixo) |
| 9 | Estabelecimento ou pessoa já ensinado como gasto ou renda | Despesa ou receita, com a categoria ensinada |
| 10 | Rendimento da conta | Receita, categoria Investimentos |
| 11 | Pix ou transferência recebida de outra pessoa | Revisar |
| 12 | Pix ou transferência enviada a outra pessoa | Despesa, e aparece em Revisar para confirmar a categoria |
| 13 | Outra entrada | Receita, e aparece em Revisar |
| 14 | Outra saída ou compra | Despesa, com a categoria sugerida |

**Contar ou não enquanto espera.** Nas regras 12 e 13 o lançamento já conta; só falta confirmar. Nas regras
4, 7 e 11 não conta até a resposta, e o app mostra o total que está de fora.

**Ajustes feitos no plano da entrega 3**, depois de simular as regras com os dados reais:
- As regras 11 e 12 valem só para pessoa física. Pix para empresa é compra (14), e Pix de empresa é outra entrada (13).
- As regras 4 e 7 são avaliadas depois da 9. Assim, a fatura de um cartão não conectado pode ser ligada à conta
  cadastrada, e a resposta da pessoa vale para os meses seguintes.
- Escolher a compra de um estorno fica para a entrega 4.

A regra 8 vem antes da 9 de propósito: uma categoria já ensinada não pode impedir a ligação com uma conta.

**Ligar ao que já existe** (regra 8). Um estabelecimento fica associado a uma conta quando casa pelo valor
exato, quando a pessoa aceita uma assinatura ou quando ela escolhe "É a conta..." em um movimento:
- **Conta a pagar pendente:** vencimento a até 5 dias e valor igual, ou valor até 10% diferente com
  estabelecimento já associado a ela. A conta vira paga e o lançamento usa valor e data do banco.
- **Receita recorrente:** mesma janela e critério. Cria o lançamento e registra o mês como processado, para
  não ser gerada de novo.
- **Lançamento manual ou já processado:** mesmo tipo e valor, até 3 dias. Liga ao existente, sem criar outro.
- Dois ou mais candidatos, ou valor até 30% diferente com estabelecimento associado: revisar, sem contar.

O caminho contrário também vale: marcar conta como paga ou processar a competência não cria um segundo
lançamento quando o banco já trouxe o primeiro.

**Ligação feita à mão.** No Extrato e na revisão, qualquer movimento pode ser ligado a uma conta pendente ou
receita recorrente ("É a conta..."). Isso resolve contas de valor variável, como luz, e ensina o Jera.

**Estorno parcial ou sem par.** Na revisão, a pessoa escolhe a compra, e o valor dela é reduzido (ou a compra
deixa de contar, se zerar). Se não houver compra, pode marcar como receita ou "não conta". Não há lançamento
negativo. O total de um mês passado pode mudar por causa disso.

**Mês do lançamento.** Vale a data do banco, também para contas e salários adiantados. A conta paga continua na
sua competência, mas o Ciclo e o painel não podem somá-la de novo quando o lançamento caiu em outro mês; hoje o
Ciclo somaria.

**Desfazer uma ligação.** Quando um movimento some ou passa a "não conta":
- lançamento criado pela importação sai;
- lançamento que já existia permanece, só perde a ligação;
- a conta volta a pendente, e a receita recorrente volta a não processada, se foi a importação que as resolveu.

**Primeira ativação.** Antes de criar lançamentos, uma tela mostra as recorrências e contas pendentes e pergunta
quais são a **fatura do cartão**. As marcadas deixam de valer a partir da data de início: a recorrência é encerrada
e as contas pendentes, canceladas. Sem isso, a fatura somaria com as compras. A mesma tela lembra que entram
as faturas que vencem a partir da data de início, mesmo com compras feitas antes. A lista inclui faturas já pagas
no Jera: marcar uma delas também tira o lançamento do pagamento.

**Assentamento.** O mês passa a ser fechado no dia 6 do mês seguinte, para dar tempo de os últimos movimentos
chegarem. Pontos ganhos continuam sem diminuir, como hoje.

**Filtro por conta.** Receitas e Despesas ganham filtro por conta ou cartão, com a opção "Lançado à mão" para os
que não vieram do banco.

**Parcelas.** Cada uma conta no mês da sua fatura. O lançamento mostra "3 de 10". A tela Ciclo ganha "Já comprometido",
com a soma das parcelas dos próximos 6 meses e o total restante.

**Edições.** O que a pessoa editar (categoria, descrição, valor ou data) não é sobrescrito por novas buscas.
Excluir um lançamento importado marca o movimento como "não conta", e ele não volta.

**Categorias.** Cada categoria da Pluggy aponta para uma do Jera; a que faltar é criada no primeiro uso.
Correspondência inicial: Alimentação (restaurantes, delivery), Mercado, Transporte (aplicativos,
combustível, estacionamento), Moradia, Saúde (farmácia, médico, ótica), Academia e bem-estar, Compras (lojas,
eletrônicos, roupas), Casa, Pets, Lazer (ingressos), Viagem, Assinaturas e telefonia, Educação, Tarifas e
Outros. Categorias existentes são reaproveitadas ignorando acento e maiúsculas. Renomear não quebra a ligação.

### 4. Revisão, aprendizado e saldo

**Para revisar.** Lista com contador no menu e no painel. Cada item mostra a dúvida e respostas de um toque.

    Pix enviado para outra pessoa     R$ 50,00   12/01
    Categoria:  [Lazer] [Alimentação] [Outra...]   [Não é gasto]

**Aprendizado.** Cada resposta ensina o destino e a categoria: "é gasto com X", "é renda" ou "não conta". Vale
para os próximos movimentos do mesmo estabelecimento ou pessoa, no mesmo sentido (entrada ou saída), que então
**não voltam para a revisão**. A resposta pode valer "só desta vez". O app pergunta se deve aplicar aos já
importados. Para reconhecer o estabelecimento, o nome é normalizado (maiúsculas, espaços,
prefixos de intermediadores como `PG *`, `DL*`, `MP*`). A pessoa pode dar um apelido e juntar nomes
diferentes no mesmo estabelecimento. Pix usa o nome do recebedor.

**Saldo real.** Painel e Ciclo mostram "Saldo nas contas" (com o reservado à parte), "Fatura em aberto" e a
data dos dados, **ao lado** do "disponível" atual, que não muda de cálculo. Só aparece com banco conectado.

**Assinaturas.** Cobrança do mesmo estabelecimento, uma vez por mês em 3 meses seguidos, com variação de até
10% e sem parcelamento, gera a sugestão "Parece uma assinatura. Criar recorrência?". Aceitar cria a recorrência
já associada ao estabelecimento; recusar não pergunta de novo. Se já houver recorrência equivalente, não sugere.

## Falhas

- Pluggy fora do ar ou lenta: o app segue com os dados anteriores e avisa a data deles.
- Falha em um banco não impede os outros. Cada busca é gravada por conta, por inteiro ou nada.
- Autorização vencida ou revogada: aviso com o link do Meu Pluggy.
- Chave: aviso 15 dias antes de completar 180 dias de `PLUGGY_SECRET_CREATED_ON`, e mensagem própria se vencer.
- Repetir a mesma busca não cria nem altera nada.

## Segurança e privacidade

- Chaves só no servidor, nunca em logs, respostas ou no front.
- Logs trazem contagens e códigos de erro, sem descrição, nome ou valor.
- Testes usam dados inventados. Nenhum dado real entra no repositório.
- A API da Pluggy é usada só para leitura.

## Entregas

Cada entrega vai em um ou mais PRs de até cerca de 400 linhas e deixa o app funcionando.

1. **Preparação:** categorias editáveis; lista com paginação, busca, filtro e agrupamento.
2. **Extrato:** conexão, busca, contas, cartões, movimentos e tela Extrato, sem criar lançamentos.
3. **Lançamentos automáticos:** primeira ativação, regras, aprendizado do destino, ligação com o que já existe,
   parcelas, filtro por conta e ajuste do Assentamento.
4. **Revisão e saldo:** lista Para revisar, aplicar respostas ao que já foi importado, apelidos, saldo real e
   assinaturas.

A entrega 3 só é ligada junto com uma forma simples de resolver pendências pela tela Extrato; a 4 a melhora.

## Verificação

- Testes unitários das regras, uma por linha da tabela, e do reconhecimento entre buscas: descrição que muda,
  id que muda, compras iguais no mesmo dia, movimento que some e volta, busca repetida.
- Teste do caminho completo com API simulada: mês com salário, fatura, parcela, transferência própria e conta
  recorrente deve dar os mesmos totais no painel, ciclo, orçamentos e assentamento. Incluir conta que vence em um
  mês e é paga em outro, e fatura que existia como recorrência.
- Antes de ligar a entrega 3: rodar as regras com os dados reais sem gravar e a pessoa conferir o resultado de
  um mês contra o app do banco.

## Fica a cargo de quem constrói

Nomes de tabelas e rotas, formato da paginação, componentes visuais, cliente HTTP (preferir `fetch` nativo),
como garantir uma busca por vez e a divisão exata em PRs.
