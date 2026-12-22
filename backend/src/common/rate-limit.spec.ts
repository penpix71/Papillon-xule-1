import { FailureLimiter } from './rate-limit';

describe('FailureLimiter', () => {
  const WINDOW = 1000;

  it('blocks after the allowed number of failures', () => {
    const limiter = new FailureLimiter(3, WINDOW);
    limiter.recordFailure('a@x.test', 0);
    limiter.recordFailure('a@x.test', 0);
    expect(limiter.isBlocked('a@x.test', 0)).toBe(false);
    limiter.recordFailure('a@x.test', 0);
    expect(limiter.isBlocked('a@x.test', 0)).toBe(true);
  });

  it('unblocks when the window passes', () => {
    const limiter = new FailureLimiter(2, WINDOW);
    limiter.recordFailure('k', 0);
    limiter.recordFailure('k', 0);
    expect(limiter.isBlocked('k', WINDOW - 1)).toBe(true);
    expect(limiter.isBlocked('k', WINDOW)).toBe(false);
  });

  it('keeps keys separate', () => {
    const limiter = new FailureLimiter(1, WINDOW);
    limiter.recordFailure('one', 0);
    expect(limiter.isBlocked('one', 0)).toBe(true);
    expect(limiter.isBlocked('two', 0)).toBe(false);
  });

  it('clears on success', () => {
    const limiter = new FailureLimiter(1, WINDOW);
    limiter.recordFailure('k', 0);
    limiter.clear('k');
    expect(limiter.isBlocked('k', 0)).toBe(false);
  });
});
