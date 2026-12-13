export async function* repeatAsync<T>(step: () => Promise<T>): AsyncGenerator<T> {
  while (true) yield step()
}

export async function forEachSequentially<T>(
  items: Iterable<T> | AsyncIterable<T>,
  step: (item: T) => Promise<void>,
): Promise<void> {
  for await (const item of items) {
    await step(item)
  }
}
