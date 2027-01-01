import type { Principal } from '@rajyarank/auth';
import { AppError } from './errors/app-error';
import type { PrismaService } from '../prisma/prisma.service';

/** For what belongs to RajyaRank itself, such as sales leads and contact
 *  messages. Institute staff share some of the same permissions, so holding
 *  the permission is not enough. */
export function rajyaRankStaffOnly(actor: Principal): void {
  if (actor.orgId) throw AppError.permissionDenied('Only RajyaRank staff can do this.');
}

/** True when the row belongs to a different institute from the actor's. Rows
 *  with no institute are RajyaRank's own and shared with every institute. */
export function ofOtherInstitute(actor: Principal, orgId: string | null | undefined): boolean {
  return !actor.isSuperAdmin && !!actor.orgId && !!orgId && orgId !== actor.orgId;
}

/** Answers "not found", so nobody learns that another institute's row exists. */
export function notOtherInstitutes(actor: Principal, orgId: string | null | undefined, what: string): void {
  if (ofOtherInstitute(actor, orgId)) throw AppError.notFound(`${what} not found.`);
}

export const SHARED_COURSE_LOCKED = 'This course belongs to RajyaRank and is shared with every institute. Only the RajyaRank team can change it.';

/** RajyaRank's own rows (no institute on them) are shared: other institutes'
 *  students and buyers rely on them. Institute staff, Heads included, can see
 *  and use them but not change, delete, price or publish them. The policy
 *  engine lets an institute's assignment cover shared rows, so every change
 *  must ask this too. */
export function sharedAndLocked(actor: Principal, orgId: string | null | undefined): boolean {
  return !actor.isSuperAdmin && !!actor.orgId && !orgId;
}

export function notSharedCourse(actor: Principal, orgId: string | null | undefined, message = SHARED_COURSE_LOCKED): void {
  if (sharedAndLocked(actor, orgId)) throw AppError.permissionDenied(message);
}

/** The same rule as a database filter, for a table with an `orgId` column. */
export function ownOrShared(actor: Principal): { OR?: ({ orgId: string } | { orgId: null })[] } {
  return !actor.isSuperAdmin && actor.orgId ? { OR: [{ orgId: actor.orgId }, { orgId: null }] } : {};
}

/** For batches and live classes, which show students' names. Unlike a course,
 *  one with no institute is RajyaRank's own and not shared. */
export function ownInstituteOnly(actor: Principal): { orgId?: string } {
  return !actor.isSuperAdmin && actor.orgId ? { orgId: actor.orgId } : {};
}

/** The same rule for a row already read. Answers "not found". */
export function notOutsideInstitute(actor: Principal, orgId: string | null | undefined, what: string): void {
  if (!actor.isSuperAdmin && actor.orgId && orgId !== actor.orgId) throw AppError.notFound(`${what} not found.`);
}

/** Refuses a request that names a staff member of another institute. */
export async function checkStaff(prisma: PrismaService, actor: Principal, ...ids: (string | null | undefined)[]): Promise<void> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return;
  const found = await prisma.user.count({ where: { id: { in: wanted }, kind: 'STAFF', ...ownOrShared(actor) } });
  if (found < wanted.length) throw AppError.notFound('Staff member not found.');
}
