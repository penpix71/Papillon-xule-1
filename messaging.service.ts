import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThan, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { config } from '../../config';
import { Perm, requirePermission } from '../../common/permissions';
import { normalizeUgandaPhone } from '../../common/util';
import { SchoolService } from '../school/school.service';
import { Guardian, Learner } from '../learners/learner.entities';
import { Message, Share } from './message.entities';
import { smsProviderFromConfig, SmsProvider } from './sms.provider';
import { SendSmsDto, ShareDto } from './dto';

const MAX_ATTEMPTS = 5;
const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';

export interface QueueInput {
  to: string;
  body: string;
  reference?: string | null;
  learnerId?: string | null;
  guardianId?: string | null;
  createdByUserId?: string | null;
}

@Injectable()
export class MessagingService {
  private readonly log = new Logger('Messaging');
  private readonly provider: SmsProvider = smsProviderFromConfig();
  private busy = false;

  constructor(
    @InjectRepository(Message) private readonly messages: Repository<Message>,
    @InjectRepository(Share) private readonly shares: Repository<Share>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(Guardian) private readonly guardians: Repository<Guardian>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
  ) {}

  // Puts a text on the outbox. A repeated reference returns the first message and sends nothing new.
  async queue(schoolId: string, input: QueueInput): Promise<Message> {
    const to = normalizeUgandaPhone(input.to);
    if (!to) throw new BadRequestException('Recipient phone number is missing');
    if (input.reference) {
      const existing = await this.messages.findOne({ where: { schoolId, reference: input.reference } });
      if (existing) return existing;
    }
    try {
      return await this.messages.save(
        this.messages.create({
          schoolId,
          toPhone: to,
          body: input.body,
          status: 'queued',
          attempts: 0,
          reference: input.reference ?? null,
          learnerId: input.learnerId ?? null,
          guardianId: input.guardianId ?? null,
          createdByUserId: input.createdByUserId ?? null,
        }),
      );
    } catch (e) {
      // Two requests raced on the same reference. The unique index kept one; return that one.
      if (input.reference && isUnique(e)) {
        return this.messages.findOneOrFail({ where: { schoolId, reference: input.reference } });
      }
      throw e;
    }
  }

  // Messaging is its own permission. A role can message without being able to view or edit the page.
  async sendSms(actor: Actor, dto: SendSmsDto): Promise<Message> {
    requirePermission(actor, Perm.messages.message);
    const row = await this.queue(actor.schoolId, { to: dto.to, body: dto.body, createdByUserId: actor.userId });
    await this.audit.record(actor, { action: 'send', table: 'messages', recordId: row.id, newValue: { to: row.toPhone, length: row.body.length } });
    return row;
  }

  async broadcastToClass(actor: Actor, classId: string, body: string): Promise<{ recipients: number }> {
    requirePermission(actor, Perm.messages.message);
    await this.school.getClass(actor.schoolId, classId);
    const pupils = await this.learners.find({ where: { schoolId: actor.schoolId, classId, status: 'active' } });
    if (pupils.length === 0) throw new BadRequestException('No active learners in this class');
    const rows = await this.guardians.find({
      where: { schoolId: actor.schoolId, learnerId: In(pupils.map((p) => p.id)), receivesSms: true },
    });
    // Siblings share a phone. Send each number once.
    const sent = new Set<string>();
    for (const g of rows) {
      if (!g.phone || sent.has(g.phone)) continue;
      sent.add(g.phone);
      await this.queue(actor.schoolId, { to: g.phone, body, learnerId: g.learnerId, guardianId: g.id, createdByUserId: actor.userId });
    }
    await this.audit.record(actor, { action: 'send', table: 'messages', recordId: classId, newValue: { audience: 'class', recipients: sent.size, length: body.length } });
    return { recipients: sent.size };
  }

  async list(actor: Actor, limit = 100): Promise<Message[]> {
    requirePermission(actor, Perm.messages.view);
    return this.messages.find({ where: { schoolId: actor.schoolId }, order: { createdAt: 'DESC' }, take: Math.min(limit, 300) });
  }

  async recall(actor: Actor, id: string): Promise<Message> {
    requirePermission(actor, Perm.messages.delete);
    const row = await this.messages.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!row) throw new NotFoundException('Message not found');
    if (row.status !== 'queued') throw new BadRequestException('Only messages not yet sent can be recalled');
    row.status = 'recalled';
    await this.messages.save(row);
    await this.audit.record(actor, { action: 'delete', table: 'messages', recordId: id, oldValue: { status: 'queued' }, newValue: { status: 'recalled' } });
    return row;
  }

  // Sharing needs the page's share action. Sharing one record also needs that page's view action,
  // because the sharer can only pass on what they can see.
  async share(actor: Actor, dto: ShareDto): Promise<Share> {
    requirePermission(actor, `${dto.page}.share`);
    if (dto.recordId) requirePermission(actor, `${dto.page}.view`);
    const row = await this.shares.save(
      this.shares.create({
        schoolId: actor.schoolId,
        fromUserId: actor.userId,
        fromName: actor.name,
        page: dto.page,
        recordId: dto.recordId ?? null,
        toRoles: [...new Set(dto.toRoles)],
        title: dto.title,
        body: dto.body,
      }),
    );
    await this.audit.record(actor, { action: 'send', table: 'shares', recordId: row.id, newValue: { page: dto.page, recordId: dto.recordId ?? null, toRoles: row.toRoles } });
    return row;
  }

  // What has been shared with the roles you hold. No page permission needed: the sharer already decided.
  async inbox(actor: Actor): Promise<Share[]> {
    const rows = await this.shares.find({ where: { schoolId: actor.schoolId }, order: { createdAt: 'DESC' }, take: 300 });
    return rows.filter((r) => r.toRoles.some((role) => actor.roles.includes(role)));
  }

  // Sends queued texts in small batches. A message that fails five times is marked failed.
  @Interval(30_000)
  async processOutbox(): Promise<number> {
    if (!config.outboxEnabled || this.busy) return 0;
    this.busy = true;
    try {
      const batch = await this.messages.find({
        where: { status: 'queued', attempts: LessThan(MAX_ATTEMPTS) },
        order: { createdAt: 'ASC' },
        take: 20,
      });
      for (const m of batch) {
        try {
          const res = await this.provider.send(m.toPhone, m.body, config.sms.senderId);
          m.status = 'sent';
          m.providerRef = res.providerRef;
          m.sentAt = new Date();
          m.lastError = null;
        } catch (e) {
          m.attempts += 1;
          m.lastError = (e as Error).message.slice(0, 500);
          if (m.attempts >= MAX_ATTEMPTS) m.status = 'failed';
          this.log.warn(`Send failed for message ${m.id}: ${m.lastError}`);
        }
        await this.messages.save(m);
      }
      return batch.length;
    } finally {
      this.busy = false;
    }
  }

  async deliveryReport(providerRef: string, status: 'delivered' | 'failed', reason?: string): Promise<{ matched: boolean }> {
    const row = await this.messages.findOne({ where: { providerRef } });
    if (!row) return { matched: false };
    if (status === 'delivered') {
      row.status = 'delivered';
      row.deliveredAt = new Date();
    } else {
      row.status = 'failed';
      row.lastError = (reason ?? 'Delivery failed').slice(0, 500);
    }
    await this.messages.save(row);
    return { matched: true };
  }
}

