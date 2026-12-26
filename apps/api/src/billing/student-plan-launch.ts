import type { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';

/** What each plan costs and is called from launch day. Only a value that is
 *  still the old one changes, so nothing a Super Admin has edited is lost. */
const LAUNCH: { code: string; field: keyof Prisma.StudentSubscriptionPlanUncheckedUpdateManyInput; from: number | string; to: number | string | null }[] = [
  { code: 'CLASS', field: 'priceMonthlyMinor', from: 34900, to: 49900 },
  { code: 'CLASS', field: 'priceAnnualMinor', from: 279900, to: 399900 },
  // Everyone gets 30 free days instead.
  { code: 'CLASS', field: 'trialDays', from: 7, to: null },
  { code: 'CLASS', field: 'nameEn', from: 'Class', to: 'Class or Exam' },
  { code: 'CLASS', field: 'nameHi', from: 'कक्षा', to: 'कक्षा या परीक्षा' },
  { code: 'FAMILY', field: 'priceMonthlyMinor', from: 54900, to: 79900 },
  { code: 'FAMILY', field: 'priceAnnualMinor', from: 449900, to: 639900 },
  { code: 'SUBJECT', field: 'nameEn', from: 'Subject', to: 'Subject or One Exam' },
  { code: 'SUBJECT', field: 'nameHi', from: 'विषय', to: 'विषय या एक परीक्षा' },
];
const ACTION = 'student_plan.launch_prices';

/** Runs the first time `one_student_plan` is turned on, never again. Until then
 *  the old prices are live, so a migration must not do this. */
export async function applyLaunchPrices(prisma: Pick<PrismaService, 'auditLog' | 'studentSubscriptionPlan'>, audit: Pick<AuditService, 'record'>, actor: Pick<Principal, 'userId' | 'roleKeys'>): Promise<void> {
  if (await prisma.auditLog.count({ where: { action: ACTION } })) return;
  const changed: typeof LAUNCH = [];
  for (const c of LAUNCH) {
    const { count } = await prisma.studentSubscriptionPlan.updateMany({ where: { code: c.code, [c.field]: c.from }, data: { [c.field]: c.to } });
    if (count) changed.push(c);
  }
  const list = (key: 'from' | 'to') => Object.fromEntries(changed.map((c) => [`${c.code}.${c.field}`, c[key]]));
  await audit.record({ actorUserId: actor.userId, actorRole: actor.roleKeys.join(','), action: ACTION, targetType: 'StudentSubscriptionPlan', result: 'SUCCESS', before: list('from'), after: list('to') });
}
