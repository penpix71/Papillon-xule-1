import { HttpException, HttpStatus } from '@nestjs/common';

// Counts failed attempts per key (an email, an IP address) inside a time window.
// The counts live in memory: one API instance keeps them, and a restart clears them.
export class FailureLimiter {
  private readonly counts = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  isBlocked(key: string, now = Date.now()): boolean {
    const hit = this.live(key, now);
    return !!hit && hit.count >= this.max;
  }

  recordFailure(key: string, now = Date.now()): void {
    if (this.counts.size > 10_000) this.prune(now);
    const hit = this.live(key, now);
    if (hit) hit.count += 1;
    else this.counts.set(key, { count: 1, resetAt: now + this.windowMs });
  }

  clear(key: string): void {
    this.counts.delete(key);
  }

  private live(key: string, now: number) {
    const hit = this.counts.get(key);
    if (hit && hit.resetAt <= now) {
      this.counts.delete(key);
      return undefined;
    }
    return hit;
  }

  private prune(now: number): void {
    for (const [key, hit] of this.counts) {
      if (hit.resetAt <= now) this.counts.delete(key);
    }
  }
}

export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export function tooManyAttempts(): HttpException {
  return new HttpException('Too many attempts. Wait 15 minutes, then try again.', HttpStatus.TOO_MANY_REQUESTS);
}
