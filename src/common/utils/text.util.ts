/** Forma usada para comparar textos sem diferenciar maiúsculas, acentos e espaços repetidos. */
export const normalizeText = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
