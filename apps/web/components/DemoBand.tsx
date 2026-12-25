'use client';
import { useState } from 'react';
import { checkDemoQuick, demoPhoneDigits, type DemoFormErrors } from '@rajyarank/contracts';
import type { ApiError } from '@/lib/api';
import { EMPTY_DRAFT, demoFieldMessage, demoSaveMessage, keepDraft, saveLead } from '@/lib/demo-lead';
import { Honeypot, PhoneField, TextField, focusFirstError } from './site/form';
import { BTN_INK } from './site/ui';

/** The home page's three-field demo form. It saves the lead, then opens
 *  /request-demo with these answers filled in. */
export function DemoBand({ locale }: { locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [form, setForm] = useState(EMPTY_DRAFT);
  const [hp, setHp] = useState('');
  const [errors, setErrors] = useState<DemoFormErrors<'contactName' | 'institutionName' | 'phone'>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const digits = demoPhoneDigits(form.dial, form.phone);
  const set = (part: Partial<typeof form>) => setForm((f) => ({ ...f, ...part }));

  async function submit(el: HTMLFormElement) {
    const found = checkDemoQuick(form);
    setErrors(found);
    setFailed(null);
    if (Object.keys(found).length) return focusFirstError(el);
    setBusy(true);
    const go = (token?: string) => {
      keepDraft({ ...form, token });
      window.location.assign(`/${locale}/request-demo`);
    };
    try {
      go(await saveLead({ contactName: form.contactName.trim(), institutionName: form.institutionName.trim(), phone: `+${form.dial}${digits}` }, undefined, 'home_band', hp));
    } catch (e) {
      // An API older than this page still wants an email: ask on the full form.
      if ((e as ApiError).fieldErrors?.some((f) => f.path === 'email')) return go();
      setFailed(demoSaveMessage(e, hi));
      setBusy(false);
    }
  }

  return (
    <form method="post" noValidate onSubmit={(e) => { e.preventDefault(); void submit(e.currentTarget); }} className="rr-on-white relative grid gap-3 rounded-card bg-white p-[18px] text-site-ink md:grid-cols-2 xl:grid-cols-[1fr_1.7fr_1fr_auto]">
      <TextField id="band-name" name="name" label={L('आपका नाम', 'Your name')} autoComplete="name" value={form.contactName} onChange={(e) => set({ contactName: e.target.value })} error={demoFieldMessage(errors.contactName, 0, hi)} />
      <PhoneField id="band-phone" hi={hi} dial={form.dial} phone={form.phone} onDial={(dial) => set({ dial })} onPhone={(phone) => set({ phone })} error={demoFieldMessage(errors.phone, digits.length, hi)} />
      <TextField id="band-institute" name="institute" label={L('संस्थान का नाम', 'Institute name')} autoComplete="organization" value={form.institutionName} onChange={(e) => set({ institutionName: e.target.value })} error={demoFieldMessage(errors.institutionName, 0, hi)} />
      <Honeypot value={hp} onChange={setHp} />
      <button type="submit" disabled={busy} className={`${BTN_INK} self-start whitespace-nowrap !rounded-xl disabled:opacity-70 md:mt-[26px] md:!min-h-[50px] md:!py-0`}>
        {busy ? L('सेव हो रहा है…', 'Saving…') : L('मेरा डेमो बुक करें', 'Book my demo')}
      </button>
      {failed ? <p role="alert" className="text-sm font-medium text-site-error md:col-span-full">{failed}</p> : null}
    </form>
  );
}
