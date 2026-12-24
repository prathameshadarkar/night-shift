// A small rate limit for the public demo. Plain code, kept in memory.
//
// It counts requests in a sliding window, per client address and overall. The demo
// never calls a real model, so there is nothing to spend: the limit only stops one
// visitor (or a script) from keeping the server busy re-running nights.

export class RateLimit {
  private readonly byClient = new Map<string, number[]>();
  private all: number[] = [];

  constructor(
    private readonly perClient: number,
    private readonly overall: number,
    private readonly windowMs: number,
  ) {}

  /** True when this request may go ahead. A refused request is not counted. */
  allow(client: string, now: number = Date.now()): boolean {
    const since = now - this.windowMs;
    this.all = this.all.filter((t) => t > since);
    const mine = (this.byClient.get(client) ?? []).filter((t) => t > since);
    if (mine.length >= this.perClient || this.all.length >= this.overall) {
      this.byClient.set(client, mine);
      return false;
    }
    mine.push(now);
    this.all.push(now);
    this.byClient.set(client, mine);
    // Forget clients that have gone quiet, so the map can't grow for ever.
    if (this.byClient.size > 5_000) {
      for (const [key, times] of this.byClient) if (times.every((t) => t <= since)) this.byClient.delete(key);
    }
    return true;
  }
}
