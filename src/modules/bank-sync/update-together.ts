/** Uma escrita para todos os que recebem os mesmos dados, em vez de uma ida ao banco por linha. */
export async function updateTogether<T extends object>(
  changes: { id: string; data: T }[],
  update: (ids: string[], data: T) => Promise<unknown>,
): Promise<void> {
  const groups = new Map<string, { ids: string[]; data: T }>();

  for (const { id, data } of changes) {
    const key = JSON.stringify(data);
    const group = groups.get(key);

    if (group) {
      group.ids.push(id);
    } else {
      groups.set(key, { ids: [id], data });
    }
  }

  for (const { ids, data } of groups.values()) {
    await update(ids, data);
  }
}
