import { ROLE_PERMISSIONS } from '@rajyarank/auth';
import { FEATURES, oversightStudentsQuerySchema, oversightTestsQuerySchema } from '@rajyarank/contracts';
import { csvDate, csvLine, maskEmail } from './oversight.util';

describe('All Students and All Tests', () => {
  it('hides most of an email but keeps where it is', () => {
    expect(maskEmail('riya.sharma@gmail.com')).toBe('ri•••@gmail.com');
    expect(maskEmail('abc@gmail.com')).toBe('a•••@gmail.com');
    expect(maskEmail('a@b.in')).toBe('a•••@b.in');
    expect(maskEmail('not-an-email')).toBe('•••');
    expect(maskEmail(null)).toBeNull();
  });

  it('writes CSV a spreadsheet will not run, with the day in India', () => {
    expect(csvLine(['=1+1', 'a "b"', 5, null])).toBe(`"'=1+1","a ""b""",5,""\r\n`);
    expect(csvDate('2027-01-01T20:00:00.000Z')).toBe('2027-01-02');
    expect(csvDate(null)).toBe('');
  });

  it('gives the permission to Super Admin only, and starts switched off', () => {
    expect(Object.entries(ROLE_PERMISSIONS).filter(([, codes]) => codes.includes('oversight.view')).map(([role]) => role)).toEqual(['SUPER_ADMIN']);
    expect(FEATURES.super_admin_oversight).toMatchObject({ defaultOn: false, orgs: false, percent: false });
  });

  it('accepts only filters it knows', () => {
    expect(oversightStudentsQuerySchema.parse({ study: 'class:7', page: '3' })).toEqual({ study: 'class:7', page: 3 });
    expect(oversightStudentsQuerySchema.parse({ study: 'exam:OTHER' }).page).toBe(1);
    for (const bad of [{ study: 'class:99' }, { study: '7' }, { status: 'GONE' }, { page: '0' }, { plan: "x'" }]) expect(oversightStudentsQuerySchema.safeParse(bad).success).toBe(false);
    for (const bad of [{ status: 'LIVE' }, { type: 'QUIZ' }]) expect(oversightTestsQuerySchema.safeParse(bad).success).toBe(false);
  });
});
