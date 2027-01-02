import { NOT_APPROVED_MESSAGE, WAITING_APPROVAL_MESSAGE } from '@rajyarank/contracts';
import { instituteLinkOpens, newApproval } from './sign-up-approval.util';

const real = { id: 'i1', status: 'ACTIVE' as const, isDemo: false };

it('lets in only by the link of a real, active institute', () => {
  expect(instituteLinkOpens(real)).toBe(true);
  expect(instituteLinkOpens(null)).toBe(false);
  expect(instituteLinkOpens({ ...real, isDemo: true })).toBe(false);
  expect(instituteLinkOpens({ ...real, status: 'SUSPENDED' })).toBe(false);
});

it('saves how the student came in, or that they wait', () => {
  const now = new Date();
  expect(newApproval(real, '9876512345', now)).toEqual({ status: 'APPROVED', decidedHow: 'INSTITUTE_LINK', requestedAt: now, decidedAt: now, contactPhone: '9876512345' });
  expect(newApproval(null, null, now)).toEqual({ status: 'WAITING', requestedAt: now, contactPhone: null });
});

it('says it in both languages with the number, for apps with no waiting screen', () => {
  expect(WAITING_APPROVAL_MESSAGE).toBe(
    'आपका खाता अप्रूवल में है। जल्दी शुरू करने के लिए +91 92053 13831 पर कॉल या WhatsApp करें।  Your account is waiting for approval. To start sooner, call or WhatsApp +91 92053 13831.',
  );
  expect(NOT_APPROVED_MESSAGE).toBe(
    "आपका खाता अभी चालू नहीं हुआ है। मदद के लिए +91 92053 13831 पर कॉल या WhatsApp करें।  Your account hasn't been opened. For help, call or WhatsApp +91 92053 13831.",
  );
});
