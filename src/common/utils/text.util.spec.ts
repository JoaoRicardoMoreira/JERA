import { normalizeText } from './text.util';

describe('normalizeText', () => {
  it.each([
    ['  Alimentação ', 'alimentacao'],
    ['FARMÁCIA   São  João', 'farmacia sao joao'],
    ['99% Off_', '99% off_'],
  ])('normalizes %p', (input, expected) => {
    expect(normalizeText(input)).toBe(expected);
  });
});
