import type { Principal } from '@rajyarank/auth';
import { AppError } from './errors/app-error';

/** For what belongs to RajyaRank itself, such as sales leads and contact
 *  messages. Institute staff share some of the same permissions, so holding
 *  the permission is not enough. */
export function rajyaRankStaffOnly(actor: Principal): void {
  if (actor.orgId) throw AppError.permissionDenied('Only RajyaRank staff can do this.');
}
