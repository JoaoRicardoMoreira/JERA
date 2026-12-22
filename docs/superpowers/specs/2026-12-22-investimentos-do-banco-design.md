# Investimentos do banco: desenho

## Por que

A tela Investimentos estima o patrimônio aplicando a Selic sobre aportes digitados. O banco já informa os
saldos reais. A pessoa quer parar de digitar aportes e ver o valor de verdade, também no Painel, no Ciclo e
no Assentamento.

## O que os bancos entregam

Conferido em três bancos reais, só com leitura:

| Formato                              | De onde vem                 | O que traz                                                                              |
| ------------------------------------ | --------------------------- | --------------------------------------------------------------------------------------- |
| Cofrinho dentro da conta             | `bankData.reservedBalances` | Nome, saldo e taxa. Não traz quanto foi aplicado                                        |
| Renda fixa (inclui cofrinhos em CDB) | `GET /investments`          | Saldo líquido (`balance`), valor aplicado (`amountOriginal`), taxa. Um CDB por depósito |
| Ações e fundos de bolsa              | `GET /investments`          | Código e saldo. Não traz o valor aplicado                                               |
| Aplicações e resgates                | Movimentos da conta         | Data, valor e descrição                                                                 |

- CDB resgatado continua na lista, com saldo zero.
- Criptomoeda não vem como investimento, só como movimento de compra e venda.
- Compra de ações chega com a categoria "Shopping"; pagamento de cartão de loja por boleto ou Pix chega como
  "Mutual funds". A operação separa os dois casos.

## Decisões

1. **Escolha da pessoa:** todo investimento do banco começa como investimento e pode ser ligado a uma meta.
   O mesmo dinheiro conta em um lugar só. Uma meta pode seguir vários; cada um segue no máximo uma meta.
2. **Meta ligada mostra o saldo do banco** no lugar do valor digitado, e não aceita aporte à mão. O valor
   digitado fica guardado e volta se a ligação for desfeita.
3. **Agrupar:** depósitos com o mesmo banco, nome e taxa viram uma linha. Assim um CDB novo a cada depósito
   não desfaz a ligação com a meta.
4. **Aportes automáticos:** aplicação e resgate que saem da conta contam como aporte do mês, pelo valor
   líquido, a partir da data em que os lançamentos automáticos foram ligados. O destino do movimento passa a
   ser "não conta", com o motivo `INVESTMENT`. Resgate devolve o dinheiro ao saldo do mês.
5. **Aportes digitados:** havendo investimento do banco, deixam de somar no patrimônio, porque quase sempre são o
   mesmo dinheiro. Um botão volta a somá-los, para quem tem dinheiro em banco não conectado. No saldo dos meses
   anteriores aos lançamentos automáticos, continuam valendo. No saldo do mês, um aporte digitado com o mesmo
   valor de um movimento do extrato, a até 5 dias dele, é o mesmo dinheiro e sai uma vez só. Se foi digitado em
   uma meta, o movimento conta para ela.
6. **Histórico:** cada busca guarda o saldo do mês. Antes do primeiro mês guardado, o gráfico usa os aportes digitados.
7. **Sumiço:** o que deixa de vir mantém o saldo por um dia; se faltar de novo em outro dia, vai a zero.
   É a mesma regra dos movimentos. Isso só vale quando o banco respondeu: lista vazia de cofrinhos é resposta;
   lista ausente, cofrinho sem valor, dado atrasado e lista vazia de investimentos não são. Nesses casos o saldo
   fica como estava, e o app avisa que o banco não atualizou.
8. Saldo é o líquido, já sem imposto. Só reais.

## Abordagens consideradas

- **A. Criar aportes a partir do banco e manter a estimativa.** Menor mudança, mas o valor continua errado.
- **B. Guardar posições do banco e usar o saldo real (escolhida).** Tabelas próprias; o cálculo à mão continua
  para quem não tem banco conectado.
- **C. Trocar tudo pelo banco e apagar os aportes digitados.** Mais simples, mas perde histórico e deixa de fora
  bancos não conectados.

## Fora

Rendimento de cofrinhos e ações (o banco não informa o valor aplicado), compra e venda por ativo,
criptomoeda, metas por rentabilidade, app mobile.
