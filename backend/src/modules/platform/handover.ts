import { randomInt } from 'crypto';

// No look-alike characters (0 and O, 1 and l and I), so a password can be read out or copied from a phone.
const PASSWORD_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function pick(alphabet: string, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[randomInt(alphabet.length)];
  return out;
}

// For example Kd7m-Qp3x-R8tn. Long enough for the change-password rule (at least 8 characters).
export function temporaryPassword(): string {
  return `${pick(PASSWORD_CHARS, 4)}-${pick(PASSWORD_CHARS, 4)}-${pick(PASSWORD_CHARS, 4)}`;
}

// For example 7KQ3-HM9P. Staff enter it to ask the school for an account.
export function signupCodeCandidate(): string {
  return `${pick(CODE_CHARS, 4)}-${pick(CODE_CHARS, 4)}`;
}

// Letters from the school's name, used at the start of receipt numbers. "Papillon Secondary School" gives "PSS".
export function receiptPrefixFor(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter((word) => /^[A-Za-z]/.test(word))
    .map((word) => word[0].toUpperCase())
    .join('')
    .slice(0, 4);
  return letters || 'RCT';
}

export interface HandoverInput {
  schoolName: string;
  adminName: string;
  email: string;
  password: string;
  signupCode: string;
  appUrl: string;
}

// The one message the school admin receives. It is sent by WhatsApp or email from the application admin's own phone or mailbox.
export function handoverMessage(p: HandoverInput): string {
  return [
    `Papillon Xule: account for ${p.schoolName}`,
    '',
    `Hello ${p.adminName}, your school account is ready.`,
    '',
    `Sign in: ${p.appUrl}`,
    `Email: ${p.email}`,
    `Temporary password: ${p.password}`,
    '',
    'Sign in and choose your own password straight away. Keep it private.',
    '',
    `Staff who want an account ask for one with this sign-up code: ${p.signupCode}`,
  ].join('\n');
}
