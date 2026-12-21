'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { serverFieldErrors } from '@/lib/form';

export const TICKET_CATEGORY_LABEL: Record<string, { hi: string; en: string }> = {
  LOGIN_OTP: { hi: 'लॉगिन / OTP समस्या', en: 'Login / OTP issue' },
  PAYMENT: { hi: 'भुगतान समस्या', en: 'Payment issue' },
  ACCESS_ENTITLEMENT: { hi: 'कोर्स एक्सेस समस्या', en: 'Course access issue' },
  VIDEO_PDF: { hi: 'वीडियो / PDF समस्या', en: 'Video / PDF issue' },
  TEST: { hi: 'टेस्ट संबंधी समस्या', en: 'Test issue' },
  CONTENT_CORRECTION: { hi: 'कंटेंट सुधार सुझाव', en: 'Content correction' },
  REFUND: { hi: 'रिफंड अनुरोध', en: 'Refund request' },
  ACCOUNT: { hi: 'खाता संबंधी', en: 'Account' },
  ACCOUNT_DELETION: { hi: 'खाता हटाने का अनुरोध', en: 'Account deletion request' },
  OTHER: { hi: 'अन्य', en: 'Other' },
};

export function SupportTicketComposer({ locale }: { locale: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [category, setCategory] = useState('OTHER');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function validate(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (subject.trim().length < 3) errs.subject = L('कृपया विषय दर्ज करें (कम से कम 3 अक्षर)।', 'Please enter a subject (at least 3 characters).');
    if (body.trim().length < 3) errs.bodyText = L('कृपया अपनी समस्या बताएं (कम से कम 3 अक्षर)।', 'Please describe your issue (at least 3 characters).');
    return errs;
  }

  async function submit() {
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await apiFetch('/student/support-tickets', { method: 'POST', body: JSON.stringify({ category, subject, bodyText: body }) });
      setSubject('');
      setBody('');
      setCategory('OTHER');
      router.refresh();
    } catch (e) {
      setErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="rounded-lg border border-line bg-white p-4">
      {errors._form ? <div className="mb-3"><Alert tone="error">{errors._form}</Alert></div> : null}

      <label className="mb-1 block text-xs font-extrabold text-ink">{L('श्रेणी', 'Category')}</label>
      <select
        className="mb-3 w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-orange-500"
        value={category}
        onChange={(e) => setCategory(e.target.value)}
      >
        {Object.entries(TICKET_CATEGORY_LABEL).map(([c, label]) => (
          <option key={c} value={c}>{hi ? label.hi : label.en}</option>
        ))}
      </select>

      <label className="mb-1 block text-xs font-extrabold text-ink">{L('विषय', 'Subject')}</label>
      <input
        aria-invalid={errors.subject ? true : undefined}
        className="mb-1 w-full rounded-md border border-line p-2.5 text-sm outline-none focus:border-orange-500"
        placeholder={L('संक्षेप में अपनी समस्या बताएं', 'A short summary of your issue')}
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        maxLength={160}
      />
      {errors.subject ? <p role="alert" className="mb-2 text-sm text-danger">{errors.subject}</p> : <div className="mb-2" />}

      <label className="mb-1 block text-xs font-extrabold text-ink">{L('विवरण', 'Details')}</label>
      <textarea
        aria-invalid={errors.bodyText ? true : undefined}
        className="h-28 w-full rounded-md border border-line p-3 text-sm outline-none focus:border-orange-500"
        placeholder={L('समस्या को विस्तार से बताएं…', 'Describe the issue in detail…')}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={4000}
      />
      {errors.bodyText ? <p role="alert" className="mt-1 text-sm text-danger">{errors.bodyText}</p> : null}

      <Button type="submit" loading={busy} className="mt-3 w-full">
        {L('टिकट भेजें', 'Submit ticket')}
      </Button>
    </form>
  );
}
