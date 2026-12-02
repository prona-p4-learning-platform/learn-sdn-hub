// Runs async operations one at a time per key, in the order they arrive.
// The lobby takes a world's key for every request on that world, so a
// request reads, checks and writes the world's metadata without another
// request in between (the main thread replaces whole lists, Store.ts), and
// a user's key where it counts the worlds a user owns. Keys are taken in the
// order world, then user, never the other way round.
export class KeyedSerial {
  private readonly tails = new Map<string, Promise<void>>();

  run<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const result = previous.then(operation);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return result;
  }
}

export const worldKey = (worldId: string): string => `world:${worldId}`;
export const userKey = (userId: string): string => `user:${userId}`;
