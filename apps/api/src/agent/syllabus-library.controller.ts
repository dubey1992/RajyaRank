import { Body, Controller, Delete, Get, Param, Patch } from '@nestjs/common';
import type { SyllabusLibrary } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import { checkSyllabusSchema, type CheckSyllabus, type SyllabusLibraryView, type SyllabusTopic } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { RequirePermission } from '../authz/decorators';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { AppError } from '../common/errors/app-error';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PrismaService } from '../prisma/prisma.service';

const STAFF: { roles: 'CONTENT_ADMIN'[] } = { roles: ['CONTENT_ADMIN'] };
/** RajyaRank's own staff only: these are shared by students everywhere. */
function assertOurs(p: Principal): void {
  if (p.orgId) throw AppError.permissionDenied();
}

/** Syllabuses the tutor keeps for other students (OL-12). Staff can mark one
 *  checked or remove a wrong one. Students never wait for either. */
@Controller('admin/syllabus-library')
export class SyllabusLibraryController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('course.manage', STAFF)
  async list(@CurrentPrincipal() p: Principal): Promise<SyllabusLibraryView[]> {
    assertOurs(p);
    return (await this.prisma.syllabusLibrary.findMany({ orderBy: { builtAt: 'desc' }, take: 200 })).map(view);
  }

  @Patch(':id')
  @RequirePermission('course.manage', STAFF)
  async check(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(checkSyllabusSchema)) { checked }: CheckSyllabus): Promise<SyllabusLibraryView> {
    assertOurs(p);
    await this.find(id);
    const row = await this.prisma.syllabusLibrary.update({ where: { id }, data: checked ? { checkedAt: new Date(), checkedById: p.userId } : { checkedAt: null, checkedById: null } });
    await this.record(p, checked ? 'syllabus.checked' : 'syllabus.unchecked', row);
    return view(row);
  }

  @Delete(':id')
  @RequirePermission('course.manage', STAFF)
  async remove(@CurrentPrincipal() p: Principal, @Param('id') id: string): Promise<{ removed: true }> {
    assertOurs(p);
    const row = await this.find(id);
    await this.prisma.syllabusLibrary.delete({ where: { id } });
    await this.record(p, 'syllabus.removed', row);
    return { removed: true };
  }

  private async find(id: string): Promise<SyllabusLibrary> {
    const row = await this.prisma.syllabusLibrary.findUnique({ where: { id } });
    if (!row) throw AppError.notFound('Syllabus not found.');
    return row;
  }

  private record(p: Principal, action: string, row: SyllabusLibrary) {
    return this.audit.record({ actorUserId: p.userId, action, targetType: 'SyllabusLibrary', targetId: row.id, result: 'SUCCESS', after: { title: row.title, sourceUrl: row.sourceUrl } });
  }
}

const view = (s: SyllabusLibrary): SyllabusLibraryView => ({
  id: s.id,
  title: s.title,
  locale: s.locale === 'hi' ? 'hi' : 'en',
  sourceTitle: s.sourceTitle,
  sourceUrl: s.sourceUrl,
  builtAt: s.builtAt.toISOString(),
  checkedAt: s.checkedAt?.toISOString() ?? null,
  topics: s.topics as unknown as SyllabusTopic[],
});
