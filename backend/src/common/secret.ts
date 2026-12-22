import { createHash, timingSafeEqual } from 'crypto';

// Compares a shared secret in constant time. Both sides are hashed first, so the length of the secret does not leak either.
export function secretsMatch(given: string | undefined | null, expected: string): boolean {
  if (!given || !expected) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}
