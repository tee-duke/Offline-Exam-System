import { randomInt } from 'crypto';

export function selectRandomUnique<T extends { id: string }>(
  values: T[],
  count: number,
  nextIndex: (upperExclusive: number) => number = randomInt,
) {
  const shuffled = [...new Map(values.map((value) => [value.id, value])).values()];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = nextIndex(index + 1);
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled.slice(0, count);
}
