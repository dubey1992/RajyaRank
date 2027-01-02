import { Prisma, type PrismaClient } from '@prisma/client';

/** The institute the server found for a ?ref= code. */
export type LinkInstitute = { id: string; status: 'ACTIVE' | 'SUSPENDED'; isDemo: boolean };

/** Whether a new student comes in without waiting: only by the link of a real,
 *  active institute. The demo institute's code is known to many people. */
export function instituteLinkOpens(institute: LinkInstitute | null): boolean {
  return !!institute && institute.status === 'ACTIVE' && !institute.isDemo;
}

/** The approval row to save with a new student. */
export function newApproval(institute: LinkInstitute | null, contactPhone: string | null, now = new Date()): Prisma.StudentSignUpApprovalCreateWithoutUserInput {
  return instituteLinkOpens(institute)
    ? { status: 'APPROVED', decidedHow: 'INSTITUTE_LINK', requestedAt: now, decidedAt: now, contactPhone }
    : { status: 'WAITING', requestedAt: now, contactPhone };
}

/** A student who isn't approved has no free days and no plan. */
export const NOT_APPROVED: Prisma.UserWhereInput = { signUpApproval: { is: { status: { in: ['WAITING', 'REJECTED'] } } } };

/** Approves everyone who still waits, for when the switch is off. One statement,
 *  so nobody is approved but still kept out by a cached sign-in. `olderThan`
 *  leaves out a student who has only just signed up. */
export function openEveryoneWaiting(prisma: Pick<PrismaClient, '$executeRaw'>, decidedBy: string | null, olderThanSeconds = 0): Promise<number> {
  return prisma.$executeRaw(Prisma.sql`
    WITH opened AS (
      UPDATE student_sign_up_approvals SET status = 'APPROVED', decided_how = 'SWITCH_OFF', decided_by = ${decidedBy}, decided_at = (NOW() AT TIME ZONE 'UTC')
      WHERE status = 'WAITING' AND requested_at <= (NOW() AT TIME ZONE 'UTC') - ${olderThanSeconds}::int * INTERVAL '1 second' RETURNING user_id
    )
    UPDATE users SET perm_version = perm_version + 1 FROM opened WHERE users.id = opened.user_id`);
}
