import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type { AgentFeedbackRequest, AgentFeedbackReviewView } from '@rajyarank/contracts';
import { AppError } from '../common/errors/app-error';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';

/** "This looks wrong" on every tutor answer, and the Super Admin's weekly
 *  review of what gets reported (OL-13 part 6). */
@Injectable()
export class AgentFeedbackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
  ) {}

  /** Only the student (or staff member) who asked may flag their own reply —
   *  same ownership check the chat endpoints themselves rely on. Reporting
   *  the same message again replaces the earlier report and reopens it,
   *  rather than piling up duplicates. */
  async submit(principal: Principal, messageId: string, dto: AgentFeedbackRequest): Promise<void> {
    await this.features.assertOn('tutor_feedback', principal);
    const message = await this.prisma.agentChatMessage.findFirst({
      where: { id: messageId, role: 'ASSISTANT', chat: { userId: principal.userId } },
      select: { id: true, chatId: true },
    });
    if (!message) throw AppError.notFound('That reply was not found.');
    await this.prisma.agentFeedback.upsert({
      where: { messageId: message.id },
      create: { chatId: message.chatId, messageId: message.id, rating: dto.rating, comment: dto.comment },
      update: { rating: dto.rating, comment: dto.comment ?? null, status: 'OPEN', reviewedAt: null, reviewedByUserId: null, addedToTestSet: false },
    });
  }

  /** The weekly review list. Deliberately carries only the flagged message's
   *  own text, never the student's identity or the rest of the chat. */
  async list(status?: 'OPEN' | 'REVIEWED'): Promise<AgentFeedbackReviewView[]> {
    const rows = await this.prisma.agentFeedback.findMany({
      where: status ? { status } : undefined,
      include: { message: { select: { bodyText: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      messageText: r.message.bodyText,
      rating: r.rating,
      comment: r.comment,
      createdAt: r.createdAt.toISOString(),
      status: r.status,
      reviewedAt: r.reviewedAt?.toISOString() ?? null,
      addedToTestSet: r.addedToTestSet,
    }));
  }

  async review(actor: Principal, id: string, addedToTestSet: boolean): Promise<AgentFeedbackReviewView> {
    const before = await this.prisma.agentFeedback.findUnique({ where: { id }, include: { message: { select: { bodyText: true } } } });
    if (!before) throw AppError.notFound('That report was not found.');
    const reviewedAt = new Date();
    const after = await this.prisma.agentFeedback.update({
      where: { id },
      data: { status: 'REVIEWED', reviewedAt, reviewedByUserId: actor.userId, addedToTestSet },
      include: { message: { select: { bodyText: true } } },
    });
    await this.audit.record({
      actorUserId: actor.userId, action: 'agent_feedback.reviewed', targetType: 'AgentFeedback', targetId: id, result: 'SUCCESS',
      before: { status: before.status, addedToTestSet: before.addedToTestSet }, after: { status: after.status, addedToTestSet: after.addedToTestSet },
    });
    return {
      id: after.id,
      messageText: after.message.bodyText,
      rating: after.rating,
      comment: after.comment,
      createdAt: after.createdAt.toISOString(),
      status: after.status,
      reviewedAt: after.reviewedAt?.toISOString() ?? null,
      addedToTestSet: after.addedToTestSet,
    };
  }
}
