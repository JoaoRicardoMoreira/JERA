// O Brasil não tem horário de verão desde 2019, então a diferença é fixa.
const UTC_OFFSET_HOURS = 3;

/** Dia civil em São Paulo, no formato AAAA-MM-DD. */
export const saoPauloDay = (date: Date): string =>
  new Date(date.getTime() - UTC_OFFSET_HOURS * 60 * 60 * 1000).toISOString().slice(0, 10);

/** Instante em que começa um dia (AAAA-MM-DD) de São Paulo. */
export const saoPauloDayStart = (day: string): Date =>
  new Date(`${day}T0${UTC_OFFSET_HOURS}:00:00.000Z`);
