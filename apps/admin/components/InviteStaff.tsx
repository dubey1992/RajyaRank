'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Field, Toast } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { serverFieldErrors } from '@/lib/form';
import { roleLabel } from '@/lib/labels';

// An institution can have more than one Academic Head — an existing Head can
// invite a co-Head for their own institution (backend still blocks inviting
// SUPER_ADMIN, and always forces the invite into the actor's own org).
// UserRole is a proper M:N join, so more than one of these may be checked at
// once (e.g. Teacher + Academic Reviewer) — see StaffAdminService.updateStaff.
const ROLES = ['CONTENT_ADMIN', 'ACADEMIC_REVIEWER', 'ACADEMIC_HEAD', 'TEACHER'] as const;
const ROLE_HELP: Record<(typeof ROLES)[number], { hi: string; en: string }> = {
  CONTENT_ADMIN: { hi: 'कंटेंट, कोर्स व प्रश्न बना/संपादित कर सकता है — प्रकाशित नहीं कर सकता।', en: 'Creates/edits content, courses & questions — cannot publish.' },
  ACADEMIC_REVIEWER: { hi: 'दूसरों के काम की समीक्षा कर सकता है, लेकिन स्वयं बनाए गए पाठ/टेस्ट की नहीं।', en: "Can review others' work, but not lessons or tests they made themselves." },
  ACADEMIC_HEAD: { hi: 'इस संस्थान के स्टाफ़, कोर्स व कंटेंट का पूर्ण प्रबंधन।', en: 'Full management of this institution\'s staff, courses & content.' },
  TEACHER: { hi: 'बैच पढ़ाता है और उपस्थिति दर्ज करता है।', en: 'Teaches a batch and marks attendance.' },
};

/** Super Admin / Content Admin invites staff. Backend re-checks user.invite. */
export function InviteStaff({ locale = 'en' }: { locale?: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [roleKeys, setRoleKeys] = useState<Array<(typeof ROLES)[number]>>(['CONTENT_ADMIN']);
  const [batchId, setBatchId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);

  function toggleRole(r: (typeof ROLES)[number]) {
    setRoleKeys((keys) => (keys.includes(r) ? keys.filter((k) => k !== r) : [...keys, r]));
  }

  function validate(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (fullName.trim().length < 2) errs.fullName = L('कृपया पूरा नाम दर्ज करें।', 'Please enter the full name.');
    if (!email.trim()) errs.email = L('कृपया कार्य ईमेल दर्ज करें।', 'Please enter the work email.');
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.email = L('कृपया मान्य ईमेल दर्ज करें।', 'Please enter a valid email address.');
    if (!/^[6-9]\d{9}$/.test(phone)) errs.phone = L('कृपया मान्य 10-अंकीय मोबाइल नंबर दर्ज करें।', 'Enter a valid 10-digit mobile number.');
    if (roleKeys.length === 0) errs.roleKeys = L('कम से कम एक भूमिका चुनें।', 'Select at least one role.');
    return errs;
  }

  async function submit() {
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const assignments = roleKeys.includes('TEACHER') && (batchId.trim() || subjectId.trim())
        ? [{ scope: 'BATCH' as const, batchId: batchId.trim() || undefined, subjectId: subjectId.trim() || undefined }]
        : [];
      await apiFetch('/admin/staff/invitations', {
        method: 'POST',
        body: JSON.stringify({ fullName: fullName.trim(), email: email.trim(), phone, roleKeys, assignments }),
      });
      setToast(L('आमंत्रण भेजा गया।', 'Invitation sent.'));
      setFullName('');
      setEmail('');
      setPhone('');
      setBatchId('');
      setSubjectId('');
      setErrors({});
      // The invited person now shows in the staff list (as INVITED, no
      // account yet) — refresh the server-rendered list to pick it up.
      router.refresh();
    } catch (e) {
      setErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="max-w-md rounded-lg border border-line bg-white p-5">
      <h2 className="mb-3 text-lg font-extrabold text-navy-900">{L('स्टाफ़ आमंत्रित करें', 'Invite staff')}</h2>
      {errors._form ? <div className="mb-3"><Alert tone="error">{errors._form}</Alert></div> : null}
      <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label={L('पूरा नाम', 'Full name')} name="fullName" value={fullName} error={errors.fullName} onChange={(e) => setFullName(e.target.value)} />
        <Field label={L('कार्य ईमेल', 'Work email')} name="email" type="email" value={email} error={errors.email} onChange={(e) => setEmail(e.target.value)} />
        <Field
          label={L('मोबाइल नंबर', 'Mobile number')}
          name="phone"
          inputMode="numeric"
          maxLength={10}
          value={phone}
          error={errors.phone}
          onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
        />
        <fieldset className="mb-4">
          <legend className="mb-1 text-sm font-extrabold text-ink">{L('भूमिकाएँ', 'Roles')}</legend>
          <div className="grid gap-2">
            {ROLES.map((r) => (
              <label key={r} className="flex items-start gap-2 rounded-md border border-line p-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={roleKeys.includes(r)} onChange={() => toggleRole(r)} />
                <span>
                  <span className="block font-bold text-ink">{roleLabel(r, locale === 'hi' ? 'hi' : 'en')}</span>
                  <span className="block text-xs text-muted">{hi ? ROLE_HELP[r].hi : ROLE_HELP[r].en}</span>
                </span>
              </label>
            ))}
          </div>
          {errors.roleKeys ? <p className="mt-1 text-xs text-danger">{errors.roleKeys}</p> : null}
        </fieldset>
        {roleKeys.includes('TEACHER') ? (
          <div className="mb-4 grid gap-2 rounded-md border border-line bg-surface-soft p-3">
            <p className="text-xs text-muted">{L('शिक्षक को कौन सा बैच/विषय सौंपें? (वैकल्पिक, बाद में भी जोड़ा जा सकता है)', 'Which batch/subject should this teacher be assigned? (optional, can be added later)')}</p>
            <input
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
              placeholder={L('बैच का नाम या ID', 'Batch name or ID')}
              className="rounded-md border border-line px-2 py-1.5 text-sm"
            />
            <input
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              placeholder={L('विषय का नाम या ID', 'Subject name or ID')}
              className="rounded-md border border-line px-2 py-1.5 text-sm"
            />
          </div>
        ) : null}
        <Button type="submit" variant="secondary" loading={busy} className="w-full">
          {L('आमंत्रण भेजें', 'Send invitation')}
        </Button>
      </form>
      <Toast message={toast} tone="success" onDismiss={() => setToast(null)} />
    </section>
  );
}
