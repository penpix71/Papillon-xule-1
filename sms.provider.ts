import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { config } from '../../config';

export interface SmsProvider {
  send(to: string, body: string, from: string): Promise<{ providerRef: string }>;
}

const log = new Logger('Sms');

// Development. Writes the text to the log instead of sending it.
export class ConsoleSmsProvider implements SmsProvider {
  async send(to: string, body: string, from: string) {
    log.log(`[${from}] to ${to}: ${body}`);
    return { providerRef: `console-${randomUUID()}` };
  }
}

// Generic HTTP gateway. The real Ugandan provider is still to be chosen; this is the adapter point.
export class HttpSmsProvider implements SmsProvider {
  constructor(private readonly url: string, private readonly key: string) {}

  async send(to: string, body: string, from: string) {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.key}` },
      body: JSON.stringify({ to, from, message: body }),
    });
    if (!res.ok) throw new Error(`SMS gateway answered ${res.status}`);
    const data = (await res.json()) as { messageId?: string };
    return { providerRef: data.messageId ?? randomUUID() };
  }
}

export function smsProviderFromConfig(): SmsProvider {
  if (config.sms.provider === 'http' && config.sms.apiUrl) {
    return new HttpSmsProvider(config.sms.apiUrl, config.sms.apiKey);
  }
  return new ConsoleSmsProvider();
}
