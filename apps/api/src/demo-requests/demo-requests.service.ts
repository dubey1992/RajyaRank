import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import type { DemoRequestReplyInput, DemoRequestReplyView, DemoRequestView, SubmitDemoRequest } from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { NotifierService } from '../notifications/notifier.service';
import { demoRequestNotifyEmail } from '../notifications/email-templates/internal-notifications';
import { demoReplyEmail } from '../notifications/email-templates/sales';
import { ENV } from '../config/config.module';
import { AppError } from '../common/errors/app-error';
import { AuditService } from '../audit/audit.service';

type DemoRequestRow = {
  id: string;
  institutionName: string;
  contactName: string;
  email: string;
  phone: string;
  role: string | null;
  city: string | null;
  studentCount: number | null;
  message: string | null;
  status: string;
  createdAt: Date;
  resolvedAt: Date | null;
  lastRepliedAt: Date | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  referrerHost: string | null;
  landingPath: string | null;
  replies?: DemoRequestReplyRow[];
};

type DemoRequestReplyRow = {
  id: string;
  authorUserId: string;
  toEmail: string;
  ccEmails: string[];
  subject: string;
  bodyText: string;
  status: string;
  error: string | null;
  createdAt: Date;
  sentAt: Date | null;
};

@Injectable()
export class DemoRequestsService {
  private readonly logger = new Logger('DemoRequests');

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: NotifierService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  private toView(row: DemoRequestRow): DemoRequestView {
    return {
      id: row.id,
      institutionName: row.institutionName,
      contactName: row.contactName,
      email: row.email,
      phone: row.phone,
      role: row.role,
      city: row.city,
      studentCount: row.studentCount,
      message: row.message,
      status: row.status as DemoRequestView['status'],
      createdAt: row.createdAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      lastRepliedAt: row.lastRepliedAt?.toISOString() ?? null,
      utmSource: row.utmSource,
      utmMedium: row.utmMedium,
      utmCampaign: row.utmCampaign,
      referrerHost: row.referrerHost,
      landingPath: row.landingPath,
      replies: (row.replies ?? []).map((r) => this.toReplyView(r)),
    };
  }

  private toReplyView(r: DemoRequestReplyRow): DemoRequestReplyView {
    return {
      id: r.id,
      authorUserId: r.authorUserId,
      toEmail: r.toEmail,
      ccEmails: r.ccEmails,
      subject: r.subject,
      bodyText: r.bodyText,
      status: r.status as DemoRequestReplyView['status'],
      error: r.error,
      createdAt: r.createdAt.toISOString(),
      sentAt: r.sentAt?.toISOString() ?? null,
    };
  }

  private async queueReplyEmail(demoRequest: { contactName: string; email: string; message: string | null }, reply: { id: string; subject: string; bodyText: string; ccEmails: string[] }) {
    await this.notifier.sendEmail({
      to: demoRequest.email,
      subject: reply.subject,
      html: demoReplyEmail({ contactName: demoRequest.contactName, bodyText: reply.bodyText, originalMessage: demoRequest.message }),
      locale: 'en',
      cc: reply.ccEmails.length ? reply.ccEmails : undefined,
      sender: 'sales',
      track: { demoRequestReplyId: reply.id },
    });
  }

  /** A filled honeypot field means a bot, not a real visitor — silently
   *  no-op instead of a 400, matching ContactService.submit()'s pattern. */
  async submit(dto: SubmitDemoRequest): Promise<{ ok: true }> {
    if (dto.hp) return { ok: true };

    await this.prisma.demoRequest.create({
      data: {
        institutionName: dto.institutionName.trim(),
        contactName: dto.contactName.trim(),
        email: dto.email.trim(),
        phone: dto.phone.trim(),
        role: dto.role?.trim() || null,
        city: dto.city?.trim() || null,
        studentCount: dto.studentCount ?? null,
        message: dto.message?.trim() || null,
        utmSource: dto.utmSource?.trim() || null,
        utmMedium: dto.utmMedium?.trim() || null,
        utmCampaign: dto.utmCampaign?.trim() || null,
        referrerHost: dto.referrerHost?.trim() || null,
        landingPath: dto.landingPath?.trim() || null,
      },
    });

    if (this.env.DEMO_NOTIFY_EMAIL) {
      const { subject, html } = demoRequestNotifyEmail({
        institutionName: dto.institutionName.trim(),
        contactName: dto.contactName.trim(),
        email: dto.email.trim(),
        phone: dto.phone.trim(),
        role: dto.role?.trim() || null,
        city: dto.city?.trim() || null,
        studentCount: dto.studentCount ?? null,
        message: dto.message?.trim() || null,
        adminUrl: `${this.env.ADMIN_PUBLIC_URL}/en/admin/support`,
      });
      await this.notifier.sendEmail({ to: this.env.DEMO_NOTIFY_EMAIL, subject, html, locale: 'en' });
    } else {
      this.logger.warn('DEMO_NOTIFY_EMAIL not set — demo request persisted but no email sent.');
    }

    return { ok: true };
  }

  async list(): Promise<DemoRequestView[]> {
    const rows = await this.prisma.demoRequest.findMany({
      orderBy: { createdAt: 'desc' },
      include: { replies: { orderBy: { createdAt: 'asc' } } },
    });
    return rows.map((r) => this.toView(r));
  }

  async resolve(principal: Principal, id: string): Promise<DemoRequestView> {
    const existing = await this.prisma.demoRequest.findUnique({ where: { id } });
    if (!existing) throw AppError.notFound('Demo request not found.');
    const row = await this.prisma.demoRequest.update({
      where: { id },
      data: { status: 'RESOLVED', resolvedBy: principal.userId, resolvedAt: new Date() },
      include: { replies: { orderBy: { createdAt: 'asc' } } },
    });
    return this.toView(row);
  }

  /** Staff writing back to a lead — sent through the `sales` SMTP transport
   *  (rajyarank@gmail.com) so it threads in that inbox, not the usual
   *  no-reply transactional sender. Queues the email and marks the request
   *  CONTACTED (or RESOLVED, if the staff member ticked that box) right
   *  away; the worker updates the reply row to SENT/FAILED once delivered. */
  async reply(principal: Principal, id: string, input: DemoRequestReplyInput): Promise<DemoRequestView> {
    const demoRequest = await this.prisma.demoRequest.findUnique({ where: { id } });
    if (!demoRequest) throw AppError.notFound('Demo request not found.');

    const reply = await this.prisma.demoRequestReply.create({
      data: {
        demoRequestId: id,
        authorUserId: principal.userId,
        toEmail: demoRequest.email,
        ccEmails: input.ccEmails ?? [],
        subject: input.subject.trim(),
        bodyText: input.bodyText.trim(),
      },
    });
    const nextStatus = input.markResolved ? 'RESOLVED' : 'CONTACTED';
    await this.prisma.demoRequest.update({
      where: { id },
      data: {
        status: nextStatus,
        lastRepliedAt: new Date(),
        ...(input.markResolved ? { resolvedBy: principal.userId, resolvedAt: new Date() } : {}),
      },
    });
    await this.queueReplyEmail(demoRequest, reply);
    await this.audit.record({
      actorUserId: principal.userId,
      action: 'demo_request.reply',
      targetType: 'DemoRequest',
      targetId: id,
      result: 'SUCCESS',
      after: { replyId: reply.id, markResolved: !!input.markResolved },
    });

    const row = await this.prisma.demoRequest.findUniqueOrThrow({
      where: { id },
      include: { replies: { orderBy: { createdAt: 'asc' } } },
    });
    return this.toView(row);
  }

  /** Re-sends a FAILED reply exactly as originally composed — the worker
   *  already recorded why it failed on the reply row, so there's nothing
   *  more to validate here beyond the reply actually being in that state. */
  async retryReply(principal: Principal, id: string, replyId: string): Promise<DemoRequestView> {
    const demoRequest = await this.prisma.demoRequest.findUnique({ where: { id } });
    if (!demoRequest) throw AppError.notFound('Demo request not found.');
    const reply = await this.prisma.demoRequestReply.findFirst({ where: { id: replyId, demoRequestId: id } });
    if (!reply) throw AppError.notFound('Reply not found.');
    if (reply.status !== 'FAILED') throw AppError.conflict('Only a failed reply can be retried.');

    const retried = await this.prisma.demoRequestReply.update({
      where: { id: replyId },
      data: { status: 'QUEUED', error: null },
    });
    await this.queueReplyEmail(demoRequest, retried);
    await this.audit.record({
      actorUserId: principal.userId,
      action: 'demo_request.reply_retry',
      targetType: 'DemoRequest',
      targetId: id,
      result: 'SUCCESS',
      after: { replyId },
    });

    const row = await this.prisma.demoRequest.findUniqueOrThrow({
      where: { id },
      include: { replies: { orderBy: { createdAt: 'asc' } } },
    });
    return this.toView(row);
  }
}
