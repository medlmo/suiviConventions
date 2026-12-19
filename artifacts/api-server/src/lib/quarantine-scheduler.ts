// The legacy queue has no producer in this version. A null delay means drained.
// Only the next cycle owns a timer, so long operations cannot overlap.
export function createQuarantineWorker(
  cycle: () => Promise<number | null>,
  onFailure: (error: unknown, retryMs: number) => void,
  onDrained: () => void,
): () => void {
  let active = false;
  let retryMs = 60_000;

  async function tick(): Promise<void> {
    let delay: number | null;
    try {
      delay = await cycle();
      retryMs = 60_000;
    } catch (error) {
      delay = retryMs;
      retryMs = Math.min(2 * retryMs, 15 * 60_000);
      onFailure(error, delay);
    }
    if (delay === null) {
      active = false;
      onDrained();
      return;
    }
    // Bound long waits to avoid Node's timeout overflow on distant deadlines.
    setTimeout(() => void tick(), Math.min(delay, 24 * 60 * 60_000)).unref();
  }

  return function start(): void {
    if (active) return;
    active = true;
    void tick();
  };
}
