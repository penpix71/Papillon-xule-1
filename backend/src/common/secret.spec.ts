import { secretsMatch } from './secret';

describe('secretsMatch', () => {
  it('accepts the exact secret', () => {
    expect(secretsMatch('callback-secret-123', 'callback-secret-123')).toBe(true);
  });

  it('rejects a wrong secret, including one that is only a prefix', () => {
    expect(secretsMatch('callback-secret-12', 'callback-secret-123')).toBe(false);
    expect(secretsMatch('callback-secret-124', 'callback-secret-123')).toBe(false);
  });

  it('rejects a missing header and an unset expected secret', () => {
    expect(secretsMatch(undefined, 'abc')).toBe(false);
    expect(secretsMatch('', 'abc')).toBe(false);
    expect(secretsMatch('abc', '')).toBe(false);
  });
});
