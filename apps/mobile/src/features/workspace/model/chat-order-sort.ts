export function orderChatsByWorking<T extends { id: string }>(items: readonly T[], working: ReadonlySet<string>): T[] {
  const active: T[] = [];
  const idle: T[] = [];
  for (const item of items) (working.has(item.id) ? active : idle).push(item);
  return [...active, ...idle];
}

export function chatOrderFrom<T extends string>(orders: readonly T[], value: unknown): T | undefined {
  return orders.find((order) => order === value);
}
