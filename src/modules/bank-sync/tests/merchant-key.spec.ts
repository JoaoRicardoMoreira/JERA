import { merchantKey } from '../entries/merchant-key';

describe('merchantKey', () => {
  it.each([
    ['Pix enviado Pessoa Exemplo', 'pessoa exemplo'],
    ['Pix recebido  PESSOA Exemplo', 'pessoa exemplo'],
    ['Pagamento com Pix Loja Ágil', 'loja agil'],
    ['Transferência enviada Pessoa Exemplo', 'pessoa exemplo'],
    ['Pagamento Farmácia Exemplo', 'farmacia exemplo'],
    ['LOJA*EXEMPLO', 'loja*exemplo'],
    ['Pagamentos Exemplo', 'pagamentos exemplo'],
    ['Pix enviado', ''],
  ])('reads %s as "%s"', (description, expected) => {
    expect(merchantKey(description)).toBe(expected);
  });
});
