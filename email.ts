import { Logger } from '@nestjs/common';
import { config } from '../config';

export interface EmailProvider {
  send(to: string, subject: string, text: string): Promise<void>;
}

const log = new Logger('Email');

// Development. Writes the email to the log instead of sending it.
export class ConsoleEmailProvider implements EmailProvider {
  async send(to: string, subject: string, text: string) {
    log.log(`to ${to} | ${subject} | ${text}`);
  }
}

// Generic HTTP gateway, the same shape as the SMS adapter. The real email service is still to be chosen.
export class HttpEmailProvider implements EmailProvider {
  constructor(private readonly url: string, private readonly key: string, private readonly from: string) {}

  async send(to: string, subject: string, text: string) {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.key}` },
      body: JSON.stringify({ from: this.from, to, subject, text }),
    });
    if (!res.ok) throw new Error(`Email gateway answered ${res.status}`);
  }
}

export function emailProviderFromConfig(): EmailProvider {
  if (config.email.provider === 'http' && config.email.apiUrl) {
    return new HttpEmailProvider(config.email.apiUrl, config.email.apiKey, config.email.from);
  }
  return new ConsoleEmailProvider();
}
