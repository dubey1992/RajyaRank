import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { MAX_OFFICIAL_SITES, type AddOfficialSite, type OfficialSiteView } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { PrismaService } from '../prisma/prisma.service';
import type { Site } from './official-lookup';

const VIEW = { id: true, domain: true, nameHi: true, nameEn: true, active: true };

/** The sites the tutor may read exam facts from (OL-13). */
@Injectable()
export class OfficialSitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  active(): Promise<Site[]> {
    return this.prisma.officialSite.findMany({ where: { active: true }, orderBy: { domain: 'asc' }, take: MAX_OFFICIAL_SITES, select: { domain: true, nameHi: true, nameEn: true } });
  }

  list(): Promise<OfficialSiteView[]> {
    return this.prisma.officialSite.findMany({ orderBy: { domain: 'asc' }, select: VIEW });
  }

  async add(actor: Principal, dto: AddOfficialSite): Promise<OfficialSiteView> {
    if ((await this.prisma.officialSite.count()) >= MAX_OFFICIAL_SITES) throw AppError.conflict(`The list can hold ${MAX_OFFICIAL_SITES} sites. Remove one first.`);
    if (await this.prisma.officialSite.findUnique({ where: { domain: dto.domain } })) throw AppError.conflict('This site is already on the list.');
    const site = await this.prisma.officialSite.create({ data: dto, select: VIEW });
    await this.record(actor, 'official_site.added', site.id, null, dto);
    return site;
  }

  async setActive(actor: Principal, id: string, active: boolean): Promise<OfficialSiteView> {
    const before = await this.find(id);
    const site = await this.prisma.officialSite.update({ where: { id }, data: { active }, select: VIEW });
    await this.record(actor, 'official_site.updated', id, { domain: before.domain, active: before.active }, { domain: site.domain, active });
    return site;
  }

  async remove(actor: Principal, id: string): Promise<{ removed: true }> {
    const { domain, nameHi, nameEn } = await this.find(id);
    await this.prisma.officialSite.delete({ where: { id } });
    await this.record(actor, 'official_site.removed', id, { domain, nameHi, nameEn }, null);
    return { removed: true };
  }

  private async find(id: string): Promise<OfficialSiteView> {
    const site = await this.prisma.officialSite.findUnique({ where: { id }, select: VIEW });
    if (!site) throw AppError.notFound('Site not found.');
    return site;
  }

  private record(actor: Principal, action: string, targetId: string, before: object | null, after: object | null) {
    return this.audit.record({ actorUserId: actor.userId, action, targetType: 'OfficialSite', targetId, result: 'SUCCESS', before: before ?? undefined, after: after ?? undefined });
  }
}
