import { HttpStatus } from '@nestjs/common';
import {
  checkDemoEmail,
  checkDemoQuick,
  checkDemoStepOne,
  phoneError,
  submitDemoRequestSchema,
  updateDemoRequestSchema,
  type DemoStepOne,
} from '@rajyarank/contracts';
import { demoRequestNotifyEmail } from '../notifications/email-templates/internal-notifications';
import { DEMO_TOKEN_TTL_MS, readDemoToken, signDemoToken } from './demo-token';
import { DemoRequestsService } from './demo-requests.service';

const SECRET = 's'.repeat(40);
const LEAD = { institutionName: 'Vidya Classes', contactName: 'Asha', phone: '+919876543210' };
const FORM: DemoStepOne = { contactName: 'Asha', institutionName: 'Vidya Classes', dial: '91', phone: '98765 43210', city: 'Pune', studentRange: '50_200' };

describe('demo form checks', () => {
  it('accepts a complete step 1', () => expect(checkDemoStepOne(FORM)).toEqual({}));

  it('asks for every missing field, and only three on the quick form', () => {
    const empty = { contactName: ' ', institutionName: '', dial: '91', phone: '', city: '', studentRange: '' };
    expect(checkDemoStepOne(empty)).toEqual({ contactName: 'required', institutionName: 'required', phone: 'required', city: 'required', studentRange: 'required' });
    expect(checkDemoQuick(empty)).toEqual({ contactName: 'required', institutionName: 'required', phone: 'required' });
  });

  it.each([
    ['91', '9876543210', null],
    ['91', '+91 98765-43210', null],
    ['91', '919876543210', null],
    ['91', '09876543210', null],
    ['91', '98765 4321', 'phoneDigits'],
    ['91', '5876543210', 'phoneInvalid'],
    ['91', 'abc', 'phoneInvalid'],
    ['977', '9841234567', null],
    ['971', '501234567', null],
    ['971', '050 123 4567', null],
    ['971', '50123', 'phoneDigits'],
    ['971', '9876543210', 'phoneDigits'],
    ['971', '401234567', 'phoneInvalid'],
    ['974', '33123456', null],
    ['60', '123456789', null],
    ['60', '1123456789', null],
    ['977', '1234567890123', 'phoneDigits'],
  ])('+%s %s gives %s', (dial, phone, error) => expect(phoneError(dial, phone)).toBe(error));

  it('checks an email only when one is given', () => {
    expect(checkDemoEmail('')).toBeNull();
    expect(checkDemoEmail('a@b.co')).toBeNull();
    expect(checkDemoEmail('a@b')).toBe('emailInvalid');
  });
});

describe('what the API accepts', () => {
  it('takes a lead with no email, and still takes the old website’s form', () => {
    expect(submitDemoRequestSchema.safeParse(LEAD).success).toBe(true);
    expect(submitDemoRequestSchema.safeParse({ ...LEAD, email: 'a@b.co', studentCount: '120', role: 'Owner', message: 'Hi', hp: '' }).success).toBe(true);
  });
  it('refuses made-up choices and an update with no token', () => {
    expect(submitDemoRequestSchema.safeParse({ ...LEAD, studentRange: '51' }).success).toBe(false);
    expect(updateDemoRequestSchema.safeParse({ token: 'x', interests: ['FREE_MONEY'] }).success).toBe(false);
    expect(updateDemoRequestSchema.safeParse({ city: 'Pune' }).success).toBe(false);
  });
});

describe('the update token', () => {
  const token = signDemoToken('lead-1', SECRET, 1_000);
  it('names its own lead until it expires', () => {
    expect(readDemoToken(token, SECRET, 1_000 + DEMO_TOKEN_TTL_MS - 1)).toEqual({ status: 'ok', id: 'lead-1' });
    expect(readDemoToken(token, SECRET, 1_000 + DEMO_TOKEN_TTL_MS)).toEqual({ status: 'expired' });
  });
  it('refuses a lead id alone, another lead, a longer life and another secret', () => {
    const [, expires, sig] = token.split('.');
    for (const bad of ['lead-1', `lead-2.${expires}.${sig}`, `lead-1.${Number(expires) + 1}.${sig}`, `${token}.x`, '', '..']) {
      expect(readDemoToken(bad, SECRET, 1_000)).toEqual({ status: 'invalid' });
    }
    expect(readDemoToken(token, 'other'.repeat(8), 1_000)).toEqual({ status: 'invalid' });
  });
});

describe('DemoRequestsService', () => {
  const row = { id: 'lead-1', ...LEAD, email: null, role: null, city: null, studentCount: null, message: null, studentRange: null, preferredCallTime: null, interests: [], whatsappOptIn: false };
  function setup(found: object | null = row) {
    const demoRequest = {
      create: jest.fn(async ({ data }) => ({ ...row, ...data })),
      update: jest.fn(async ({ data }) => ({ ...row, ...data })),
      findUnique: jest.fn(async () => found),
    };
    const sendEmail = jest.fn(async (_: { subject: string; html: string }) => undefined);
    const env = { JWT_ACCESS_SECRET: SECRET, DEMO_NOTIFY_EMAIL: 'sales@example.com', ADMIN_PUBLIC_URL: 'http://admin' };
    return { demoRequest, sendEmail, service: new DemoRequestsService({ demoRequest } as never, { sendEmail } as never, { record: jest.fn() } as never, env as never) };
  }

  it('saves a lead with only a phone and answers with a working token', async () => {
    const { service, demoRequest, sendEmail } = setup();
    const { updateToken } = await service.submit(LEAD);
    expect(demoRequest.create.mock.calls[0]![0].data).toMatchObject({ ...LEAD, email: null, whatsappOptIn: false, interests: [] });
    expect(readDemoToken(updateToken!, SECRET)).toEqual({ status: 'ok', id: 'lead-1' });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('saves nothing for a bot', async () => {
    const { service, demoRequest } = setup();
    expect(await service.submit({ ...LEAD, hp: 'x' })).toEqual({ ok: true });
    expect(demoRequest.create).not.toHaveBeenCalled();
  });

  it('changes only what step 2 sends, never the token, and tells staff', async () => {
    const { service, demoRequest, sendEmail } = setup();
    expect(await service.update({ token: signDemoToken('lead-1', SECRET), preferredCallTime: 'TODAY', interests: ['AI_TUTOR'] })).toEqual({ ok: true });
    expect(demoRequest.update).toHaveBeenCalledWith({ where: { id: 'lead-1' }, data: { preferredCallTime: 'TODAY', interests: ['AI_TUTOR'] } });
    expect(sendEmail.mock.calls[0]![0].subject).toBe('More details for a demo request: Vidya Classes');
  });

  it('adds the city and student count with no second email', async () => {
    const { service, sendEmail } = setup();
    await service.update({ token: signDemoToken('lead-1', SECRET), city: 'Pune', studentRange: '50_200' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it.each([
    ['a forged token', 'lead-1.9999999999999.abc', 'DEMO_TOKEN_INVALID', HttpStatus.FORBIDDEN],
    ['an expired token', signDemoToken('lead-1', SECRET, Date.now() - DEMO_TOKEN_TTL_MS - 1), 'DEMO_TOKEN_EXPIRED', HttpStatus.GONE],
  ])('refuses %s', async (_, token, code, status) => {
    const { service, demoRequest } = setup();
    const err = await service.update({ token, city: 'Pune' }).catch((e) => e);
    expect(err.code).toBe(code);
    expect(err.getStatus()).toBe(status);
    expect(demoRequest.update).not.toHaveBeenCalled();
  });

  it('refuses a token for a lead that is gone', async () => {
    const err = await setup(null).service.update({ token: signDemoToken('lead-1', SECRET), city: 'Pune' }).catch((e) => e);
    expect(err.code).toBe('DEMO_TOKEN_INVALID');
  });

  it('won’t email a lead who gave no address', async () => {
    const err = await setup().service.reply({ userId: 'u' } as never, 'lead-1', { subject: 'Hi', bodyText: 'Hi' }).catch((e) => e);
    expect(err.code).toBe('CONFLICT');
  });
});

describe('the staff email', () => {
  it('says what they chose in words and escapes what they typed', () => {
    const { html } = demoRequestNotifyEmail({
      ...LEAD, contactName: '<b>Asha</b>', email: null, role: null, city: null, studentCount: null, message: null, adminUrl: 'http://admin', updated: true,
      studentRange: 'OVER_1000', preferredCallTime: 'EVENINGS', interests: ['AI_TUTOR'], whatsappOptIn: true,
    });
    for (const text of ['Over 1,000', 'Evenings', 'RajyaRank AI Tutor for my students', '&lt;b&gt;Asha']) expect(html).toContain(text);
    expect(html).not.toContain('>Email<');
  });
});
