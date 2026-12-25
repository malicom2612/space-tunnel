/** Fixed set of reusable objects. Removing swaps with the last one, so nothing is allocated. */
export class Pool<T> {
  private readonly items: T[];
  count = 0;

  constructor(size: number, make: () => T) {
    this.items = Array.from({ length: size }, make);
  }

  get capacity(): number {
    return this.items.length;
  }

  at(i: number): T {
    return this.items[i]!;
  }

  /** A stale object to fill in, or null when the pool is used up. */
  take(): T | null {
    return this.count < this.items.length ? this.items[this.count++]! : null;
  }

  /** Iterate backwards when removing. */
  remove(i: number): void {
    const last = --this.count;
    const gone = this.items[i]!;
    this.items[i] = this.items[last]!;
    this.items[last] = gone;
  }

  clear(): void {
    this.count = 0;
  }
}
