'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Field, Toast } from '@rajyarank/ui';
import { updatePhoneSchema } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { serverFieldErrors, validate } from '@/lib/form';

/** A plain, direct phone number update — saved in one call, no OTP step. */
export function ChangePhoneForm({ currentPhone, locale }: { currentPhone: string | null; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [savedPhone, setSavedPhone] = useState(currentPhone);

  async function save() {
    const errs = validate(updatePhoneSchema, { phone: phone.trim() });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await apiFetch('/auth/me/phone', { method: 'PATCH', body: JSON.stringify({ phone: phone.trim() }) });
      setSavedPhone(phone.trim());
      setToast(L('फ़ोन नंबर अपडेट किया गया।', 'Phone number updated.'));
      setPhone('');
      setErrors({});
      router.refresh(); // re-fetches the server-rendered profile (ProfileForm's static phone line)
    } catch (e) {
      setErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-md">
      <p className="mb-3 text-xs text-muted">
        {L('मौजूदा फ़ोन', 'Current phone')}: <span className="text-ink">{savedPhone ?? '—'}</span>
      </p>
      {errors._form ? <div className="mb-3"><Alert tone="error">{errors._form}</Alert></div> : null}
      <form noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field
          label={L('नया फ़ोन नंबर', 'New phone number')}
          name="phone"
          type="tel"
          value={phone}
          error={errors.phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <Button type="submit" loading={busy}>{L('सहेजें', 'Save')}</Button>
      </form>
      <Toast message={toast} tone="success" onDismiss={() => setToast(null)} />
    </div>
  );
}
