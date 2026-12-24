// The clock is an outside service like any other, so it sits behind an interface.
// Tests and the simulation use TestClock to run a whole night in seconds.

export interface Clock {
  now(): Date;
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

export class TestClock implements Clock {
  private t: number;

  constructor(start: Date | string) {
    const ms = new Date(start).getTime();
    if (Number.isNaN(ms)) throw new Error(`TestClock: "${String(start)}" is not a valid time`);
    this.t = ms;
  }

  now(): Date {
    return new Date(this.t);
  }

  /** Move to a later moment. Time never runs backwards. */
  set(to: Date | string): void {
    const ms = new Date(to).getTime();
    if (Number.isNaN(ms)) throw new Error(`TestClock: "${String(to)}" is not a valid time`);
    if (ms < this.t) throw new Error('TestClock: time cannot run backwards');
    this.t = ms;
  }

  advanceMinutes(minutes: number): void {
    if (!(minutes >= 0)) throw new Error('TestClock: can only advance by zero or more minutes');
    this.t += Math.round(minutes * 60_000);
  }
}
