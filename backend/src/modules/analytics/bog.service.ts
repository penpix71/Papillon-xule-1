import { Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { Perm, requirePermission } from '../../common/permissions';
import { MessagingService } from '../messaging/messaging.service';
import { AnalyticsService } from './analytics.service';
import { ShareSummaryDto } from './analytics.dto';
import { renderOverviewPdf } from './reporting.pdf';
import { BOARD_BASIS, csvRows, headlines, toCsv } from './reporting';

// The Board of Governors pack: the same figures as analytics, with the headline sentences and the basis of each figure.
@Injectable()
export class BogService {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
  ) {}

  async pack(actor: Actor, termId?: string) {
    requirePermission(actor, Perm.bog.view);
    const ov = await this.analytics.figures(actor, termId);
    await this.audit.record(actor, { action: 'read', table: 'bog_pack', recordId: ov.term.id, newValue: { view: 'pack' } });
    return { ...ov, headlines: headlines(ov), basis: BOARD_BASIS };
  }

  async pdf(actor: Actor, termId?: string): Promise<Buffer> {
    requirePermission(actor, Perm.bog.print);
    const ov = await this.analytics.figures(actor, termId);
    const buf = await renderOverviewPdf({ title: 'Board of Governors pack', overview: ov, basis: BOARD_BASIS });
    await this.audit.record(actor, { action: 'generate', table: 'bog_pack', recordId: ov.term.id, newValue: { print: 'pack.pdf' } });
    return buf;
  }

  async csv(actor: Actor, termId?: string): Promise<string> {
    requirePermission(actor, Perm.bog.save);
    const ov = await this.analytics.figures(actor, termId);
    const rows = csvRows(ov);
    await this.audit.record(actor, { action: 'generate', table: 'bog_pack', recordId: ov.term.id, newValue: { save: 'csv', rows: rows.length - 1 } });
    return toCsv(rows);
  }

  // Share = a note to other roles through the messaging inbox. The text is the headline figures only.
  async shareSummary(actor: Actor, dto: ShareSummaryDto) {
    requirePermission(actor, Perm.bog.share);
    const ov = await this.analytics.figures(actor, dto.termId);
    return this.messaging.share(actor, {
      page: 'bog',
      recordId: ov.term.id,
      toRoles: dto.toRoles,
      title: dto.title,
      body: headlines(ov).join('\n').slice(0, 2000),
    });
  }
}
