/** One browser can be signed in to the student site and the admin portal. */
import { accessTokenFrom, refreshCookieFrom } from './access-token';

const WEB = 'https://web.test';
const env = { WEB_PUBLIC_URL: WEB } as never;
const from = (origin: string | undefined, cookies: Record<string, string>, authorization?: string) =>
  ({ header: (h: string) => ({ origin, authorization })[h], cookies }) as never;
const student = { rr_at: 'student', rr_rt: 'student-refresh' };
const staff = { rr_admin_at: 'staff', rr_admin_rt: 'staff-refresh' };

describe('which session a request uses', () => {
  it.each([
    ['website, both signed in', WEB, { ...student, ...staff }, 'student'],
    ['admin, both signed in', 'https://admin.test', { ...student, ...staff }, 'staff'],
    ['no origin, both signed in', undefined, { ...student, ...staff }, 'staff'],
    ['website, student cookie ran out', WEB, { rr_rt: 'student-refresh', ...staff }, null],
    ['admin, staff cookie ran out', 'https://admin.test', { ...student, rr_admin_rt: 'staff-refresh' }, null],
    ['website, only staff signed in', WEB, staff, 'staff'],
    ['no origin, only a student', undefined, student, 'student'],
    ['nobody', WEB, {}, null],
  ])('%s', (_name, origin, cookies, want) => {
    expect(accessTokenFrom(from(origin, cookies), env)).toBe(want);
  });
  it('the app’s bearer token always wins', () => {
    expect(accessTokenFrom(from(WEB, { ...student, ...staff }, 'Bearer app'), env)).toBe('app');
  });
});

describe('which session is renewed', () => {
  it.each([
    ['website, both', WEB, { ...student, ...staff }, { kind: 'STUDENT', token: 'student-refresh' }],
    ['admin, both', 'https://admin.test', { ...student, ...staff }, { kind: 'STAFF', token: 'staff-refresh' }],
    ['no origin (admin’s own server)', undefined, { ...student, ...staff }, { kind: 'STAFF', token: 'staff-refresh' }],
    ['website, only staff', WEB, staff, { kind: 'STAFF', token: 'staff-refresh' }],
    ['the app, no cookies', undefined, {}, null],
  ])('%s', (_name, origin, cookies, want) => {
    expect(refreshCookieFrom(from(origin, cookies), env)).toEqual(want);
  });
});
