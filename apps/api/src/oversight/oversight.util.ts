import { Prisma } from '@prisma/client';
import { NO_INSTITUTE, type OversightInstitute } from '@rajyarank/contracts';
import { csvCell } from '../common/csv.util';

/** Attempts the student has handed in. */
export const FINISHED = ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] as const;
export const EXPORT_BATCH = 500;
const IST_MS = 5.5 * 3_600_000;

/** "ri•••@gmail.com": enough to tell two students apart, not to write to one. */
export function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const at = email.lastIndexOf('@');
  if (at < 1) return '•••';
  return `${email.slice(0, at > 3 ? 2 : 1)}•••${email.slice(at)}`;
}

/** Institute columns, for a query that joins `organizations o`. */
export const INSTITUTE = Prisma.sql`o.id AS org_id, o.name AS org_name, o.code AS org_code, o.status::text AS org_status, o.is_demo AS org_demo`;
export interface InstituteColumns { org_id: string | null; org_name: string | null; org_code: string | null; org_status: string | null; org_demo: boolean | null }
export const instituteOf = (r: InstituteColumns): OversightInstitute | null =>
  r.org_id ? { id: r.org_id, name: r.org_name ?? '', code: r.org_code ?? '', suspended: r.org_status === 'SUSPENDED', isDemo: Boolean(r.org_demo) } : null;

export const INSTITUTE_SELECT = { id: true, name: true, code: true, status: true, isDemo: true } as const;
export const toInstitute = (o: { id: string; name: string; code: string; status: string; isDemo: boolean } | null): OversightInstitute | null =>
  o && { id: o.id, name: o.name, code: o.code, suspended: o.status === 'SUSPENDED', isDemo: o.isDemo };

export const ofInstitute = (column: Prisma.Sql, org: string) => (org === NO_INSTITUTE ? Prisma.sql`${column} IS NULL` : Prisma.sql`${column} = ${org}`);

export const csvLine = (cells: (string | number | null)[]) => `${cells.map((c) => (typeof c === 'number' ? String(c) : csvCell(c ?? ''))).join(',')}\r\n`;
/** The date in India, so a spreadsheet shows the same day as the page. */
export const csvDate = (iso: string | null) => (iso ? new Date(Date.parse(iso) + IST_MS).toISOString().slice(0, 10) : '');
/** Excel needs the mark to read Hindi. */
export const CSV_START = '\uFEFF';
