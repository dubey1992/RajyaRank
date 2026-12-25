'use client';
import { useState } from 'react';
import { Alert, Button, ConfirmDialog, Field, PasswordChecklist, Toast, formatDate } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { serverFieldErrors } from '@/lib/form';
import { SearchInput } from './SearchInput';
import { RowActionsMenu } from './RowActionsMenu';
import { CONSENT_LABEL } from '@/lib/consent';
import { PASSWORD_RULES, type StudentConsentView, type StudentListItem } from '@rajyarank/contracts';

type Status = StudentListItem['status'];

const STATUS_TONE: Record<string, string> = {
  ACTIVE: 'bg-teal-100 text-success',
  SUSPENDED: 'bg-orange-100 text-danger',
  DISABLED: 'bg-line text-muted',
};

function statusActionLabel(status: Status, hi: boolean): string {
  switch (status) {
    case 'ACTIVE': return hi ? 'सक्रिय करें' : 'Set Active';
    case 'SUSPENDED': return hi ? 'निलंबित करें' : 'Set Suspended';
    case 'DISABLED': return hi ? 'अक्षम करें' : 'Set Disabled';
    // status is z.string() in the contract, not a narrow enum — an
    // unrecognised value still needs a label instead of crashing.
    default: return status;
  }
}

interface Pending {
  id: string;
  title: string;
  message: string;
  danger: boolean;
  run: () => Promise<void>;
}

export function StudentsManager({
  initial,
  locale,
  canDisable,
  canRecordConsent = false,
}: {
  initial: StudentListItem[];
  locale: 'hi' | 'en';
  canDisable: boolean;
  canRecordConsent?: boolean;
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [rows, setRows] = useState<StudentListItem[]>(initial);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);

  const [rowError, setRowError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  // Edit-name modal state — name only (see updateStudentSchema).
  const [editFor, setEditFor] = useState<StudentListItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});

  function reportRow(e: unknown) {
    const err = e as ApiError;
    setRowError(
      err?.code === 'PERMISSION_DENIED'
        ? L('पहुँच अस्वीकृत — आपके पास यह क्रिया करने की अनुमति नहीं है।', 'Access denied — you do not have permission for this action.')
        : err?.code === 'AUTH_MFA_REQUIRED' || err?.code === 'MFA_REQUIRED'
          ? L('इस क्रिया के लिए MFA (AAL2) आवश्यक है।', 'This action requires MFA (AAL2).')
          : err?.message ?? L('क्रिया विफल रही।', 'Action failed.'),
    );
  }

  async function search(q: string) {
    try {
      const query = q ? `?search=${encodeURIComponent(q)}` : '';
      setRows(await apiFetch<StudentListItem[]>(`/admin/students${query}`));
    } catch (e) {
      setToast((e as ApiError).message ?? 'Search failed');
    }
  }

  async function enroll() {
    const errs: Record<string, string> = {};
    if (fullName.trim().length < 2) errs.fullName = L('कृपया छात्र का नाम दर्ज करें।', 'Please enter the student’s name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.email = L('कृपया मान्य ईमेल पता दर्ज करें।', 'Please enter a valid email address.');
    if (!/^[6-9]\d{9}$/.test(phone)) errs.phone = L('कृपया मान्य 10-अंकीय मोबाइल नंबर दर्ज करें।', 'Enter a valid 10-digit mobile number.');
    if (!PASSWORD_RULES.every((r) => r.test(password))) {
      errs.password = L(
        'पासवर्ड कम से कम 10 अक्षर का हो और उसमें एक बड़ा अक्षर, एक छोटा अक्षर, एक अंक और एक विशेष चिह्न शामिल हो।',
        'Password must be at least 10 characters and include an uppercase letter, a lowercase letter, a number and a special character.',
      );
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const created = await apiFetch<StudentListItem>('/admin/students', {
        method: 'POST',
        body: JSON.stringify({ fullName: fullName.trim(), email: email.trim(), phone, password }),
      });
      setRows((r) => [created, ...r.filter((x) => x.id !== created.id)]);
      setFullName(''); setEmail(''); setPhone(''); setPassword(''); setErrors({});
      setToast(
        created.reattached
          ? L(
              'यह फ़ोन नंबर पहले से एक बिना-संस्थान वाले खाते में था — अब उसे आपके संस्थान से जोड़ दिया गया है।',
              'This phone number already had an account (not linked to any institution) — it has now been linked to your institution.',
            )
          : L('छात्र नामांकित। वे ईमेल व पासवर्ड से लॉगिन कर सकते हैं।', 'Student enrolled. They can log in with their email & password.'),
      );
    } catch (e) {
      setErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusy(false);
    }
  }

  function confirmChangeStatus(id: string, status: Status) {
    setPending({
      id,
      title: L('स्थिति बदलें?', 'Change status?'),
      message: L(`इस छात्र की स्थिति "${status}" पर सेट करें।`, `Set this student's status to "${status}".`),
      danger: status !== 'ACTIVE',
      run: async () => {
        await apiFetch(`/admin/students/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
        setRows((r) => r.map((row) => (row.id === id ? { ...row, status } : row)));
        setToast(L('स्थिति अपडेट हो गई।', 'Status updated.'));
      },
    });
  }

  function confirmAction(id: string, path: string, title: string, message: string, ok: string, danger: boolean) {
    setPending({
      id,
      title,
      message,
      danger,
      run: async () => {
        await apiFetch(`/admin/students/${id}/${path}`, { method: 'POST' });
        setToast(ok);
      },
    });
  }

  function confirmConsent(s: StudentListItem) {
    setPending({
      id: s.id,
      title: L('क्या आपके पास अभिभावक की सहमति है?', 'Do you have the parent’s consent?'),
      message:
        (s.consent === 'WITHDRAWN' ? L('इस छात्र की सहमति पहले वापस ली गई थी। अभिभावक से दोबारा पूछने के बाद ही आगे बढ़ें। ', 'Consent for this student was withdrawn earlier. Continue only if you have asked the parent again. ') : '') +
        L(`आप पुष्टि कर रहे हैं कि ${s.fullName || s.phone} के अभिभावक ने आपके संस्थान को RajyaRank AI ट्यूटर के लिए सहमति दी है। यह आपके नाम से दर्ज होगा।`, `You confirm that a parent of ${s.fullName || s.phone} agreed, to your institute, that their child may use RajyaRank AI Tutor. This is saved with your name.`),
      danger: s.consent === 'WITHDRAWN',
      run: async () => {
        const res = await apiFetch<StudentConsentView>(`/admin/students/${s.id}/parent-consent`, { method: 'POST' });
        setRows((r) => r.map((row) => (row.id === s.id ? { ...row, consent: res.state } : row)));
        setToast(L('सहमति दर्ज हुई।', 'Consent recorded.'));
      },
    });
  }

  // Fulfils an ACCOUNT_DELETION support ticket (or a direct staff decision) —
  // scrubs the student's identifying info server-side and marks the row
  // deleted here too, so it's clear in the UI this isn't just a status flip.
  function confirmDeleteAccount(id: string) {
    setPending({
      id,
      title: L('खाता स्थायी रूप से हटाएं?', 'Permanently delete this account?'),
      message: L(
        'यह छात्र का ईमेल, फ़ोन और नाम स्थायी रूप से हटा देगा और उसे लॉग आउट कर देगा। ऑर्डर व भुगतान रिकॉर्ड कानूनी/लेखा कारणों से बने रहेंगे। यह वापस नहीं किया जा सकता।',
        "This permanently removes the student's email, phone, and name, and signs them out. Order and payment records are kept for legal/accounting reasons. This cannot be undone.",
      ),
      danger: true,
      run: async () => {
        await apiFetch(`/admin/students/${id}/delete`, { method: 'POST' });
        setRows((r) =>
          r.map((row) =>
            row.id === id ? { ...row, status: 'DISABLED', fullName: L('हटाया गया उपयोगकर्ता', 'Deleted user'), email: null, phone: '' } : row,
          ),
        );
        setToast(L('खाता हटा दिया गया।', 'Account deleted.'));
      },
    });
  }

  async function submitEdit() {
    if (!editFor) return;
    const errs: Record<string, string> = {};
    if (editName.trim().length < 2) errs.fullName = L('कृपया छात्र का नाम दर्ज करें।', 'Please enter the student’s name.');
    setEditErrors(errs);
    if (Object.keys(errs).length) return;
    setBusyId(editFor.id);
    try {
      await apiFetch(`/admin/students/${editFor.id}`, { method: 'PATCH', body: JSON.stringify({ fullName: editName.trim() }) });
      setRows((r) => r.map((row) => (row.id === editFor.id ? { ...row, fullName: editName.trim() } : row)));
      setToast(L('विवरण अपडेट हो गया।', 'Details updated.'));
      setEditFor(null);
    } catch (e) {
      setEditErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmRun() {
    if (!pending) return;
    setBusyId(pending.id);
    setRowError(null);
    try {
      await pending.run();
    } catch (e) {
      reportRow(e);
    } finally {
      setBusyId(null);
      setPending(null);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <section>
        <div className="mb-3">
          <SearchInput placeholder={L('नाम या फ़ोन खोजें…', 'Search name or phone…')} onSearch={(q) => void search(q)} />
        </div>
        <h2 className="mb-3 text-lg font-extrabold text-navy-900">{L('छात्र', 'Students')} ({rows.length})</h2>
        {rowError ? <div className="mb-3"><Alert tone="error">{rowError}</Alert></div> : null}
        {rows.length === 0 ? (
          <p className="text-sm text-muted">{L('अभी कोई छात्र नामांकित नहीं।', 'No students enrolled yet.')}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-surface-soft text-xs uppercase text-muted">
                <tr>
                  <th className="px-3 py-2">{L('नाम', 'Name')}</th>
                  <th className="px-3 py-2">{L('फ़ोन', 'Phone')}</th>
                  <th className="px-3 py-2">{L('ईमेल', 'Email')}</th>
                  <th className="px-3 py-2">{L('स्थिति', 'Status')}</th>
                  <th className="px-3 py-2">{L('अंतिम लॉगिन', 'Last login')}</th>
                  <th className="px-3 py-2 text-right">{L('क्रियाएँ', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((s) => (
                  <tr key={s.id} className={busyId === s.id ? 'opacity-50' : ''}>
                    <td className="px-3 py-2 font-bold text-ink">
                      {s.fullName || '—'}
                      {s.consent && s.consent !== 'NOT_NEEDED' ? (
                        <div className="whitespace-nowrap text-xs font-normal text-muted">
                          {L('अभिभावक की सहमति', 'Parent consent')}: <span className={`font-bold ${CONSENT_LABEL[s.consent].tone}`}>{hi ? CONSENT_LABEL[s.consent].hi : CONSENT_LABEL[s.consent].en}</span>
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-muted">{s.phone}</td>
                    <td className="px-3 py-2 text-muted">{s.email ?? '—'}</td>
                    <td className="px-3 py-2">
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-extrabold ${STATUS_TONE[s.status] ?? 'bg-line text-muted'}`}>
                        {s.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs text-muted">{s.lastLoginAt ? formatDate(s.lastLoginAt) : L('कभी नहीं', 'Never')}</td>
                    <td className="px-3 py-2 text-right">
                      <RowActionsMenu
                        locale={locale}
                        actions={[
                          {
                            key: 'edit',
                            label: L('संपादित करें', 'Edit'),
                            disabled: busyId === s.id,
                            onClick: () => { setEditFor(s); setEditName(s.fullName); setEditErrors({}); },
                          },
                          ...(canRecordConsent && (s.consent === 'MISSING' || s.consent === 'WITHDRAWN')
                            ? [{
                                key: 'record-consent',
                                label: L('अभिभावक की सहमति दर्ज करें', 'Record parent consent'),
                                disabled: busyId === s.id,
                                onClick: () => confirmConsent(s),
                              }]
                            : []),
                          ...(canDisable
                            ? (['ACTIVE', 'SUSPENDED', 'DISABLED'] as const)
                                .filter((st) => st !== s.status)
                                .map((st) => ({
                                  key: `status-${st}`,
                                  label: statusActionLabel(st, hi),
                                  disabled: busyId === s.id,
                                  onClick: () => confirmChangeStatus(s.id, st),
                                }))
                            : []),
                          ...(s.email
                            ? [{
                                key: 'reset-password',
                                label: L('पासवर्ड रीसेट', 'Reset password'),
                                disabled: busyId === s.id,
                                onClick: () =>
                                  confirmAction(
                                    s.id,
                                    'force-password-reset',
                                    L('पासवर्ड रीसेट?', 'Force password reset?'),
                                    L('यह छात्र को पासवर्ड रीसेट के लिए बाध्य करेगा।', 'This forces the student to reset their password.'),
                                    L('पासवर्ड रीसेट ईमेल भेजा गया।', 'Password-reset email sent.'),
                                    false,
                                  ),
                              }]
                            : []),
                          {
                            key: 'revoke-sessions',
                            label: L('सभी सत्र रद्द करें', 'Revoke all sessions'),
                            disabled: busyId === s.id,
                            tone: 'danger',
                            onClick: () =>
                              confirmAction(
                                s.id,
                                'revoke-sessions',
                                L('सभी सत्र रद्द करें?', 'Revoke all sessions?'),
                                L('यह छात्र के सभी सक्रिय सत्र समाप्त कर देगा।', 'This signs the student out of all active sessions.'),
                                L('सत्र रद्द कर दिए गए।', 'Sessions revoked.'),
                                true,
                              ),
                          },
                          ...(canDisable
                            ? [{
                                key: 'delete-account',
                                label: L('खाता स्थायी रूप से हटाएं', 'Delete account permanently'),
                                disabled: busyId === s.id,
                                tone: 'danger' as const,
                                onClick: () => confirmDeleteAccount(s.id),
                              }]
                            : []),
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-lg border border-line bg-white p-5">
        <h2 className="mb-1 text-lg font-extrabold text-navy-900">{L('छात्र नामांकित करें', 'Enroll student')}</h2>
        <p className="mb-3 text-xs text-muted">{L('छात्र ईमेल व पासवर्ड से लॉगिन करेगा। मोबाइल नंबर सूचनाओं और खाता पुनर्प्राप्ति के लिए रखा जाता है।', 'The student will log in with email & password. The mobile number is kept for notifications and account recovery.')}</p>
        {errors._form ? <div className="mb-3"><Alert tone="error">{errors._form}</Alert></div> : null}
        <form noValidate onSubmit={(e) => { e.preventDefault(); void enroll(); }}>
          <Field label={L('पूरा नाम', 'Full name')} name="fullName" value={fullName} error={errors.fullName} onChange={(e) => setFullName(e.target.value)} />
          <Field label={L('ईमेल', 'Email')} name="email" type="email" value={email} error={errors.email} onChange={(e) => setEmail(e.target.value)} placeholder="student@example.com" />
          <Field label={L('मोबाइल नंबर', 'Mobile number')} name="phone" inputMode="numeric" maxLength={10} value={phone} error={errors.phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} />
          <Field
            label={L('पासवर्ड सेट करें', 'Set a password')}
            name="password"
            type="password"
            value={password}
            error={errors.password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <PasswordChecklist rules={PASSWORD_RULES.map((r) => ({ label: hi ? r.labelHi : r.labelEn, met: r.test(password) }))} />
          <p className="-mt-2 mb-3 text-xs text-muted">{L('यह पासवर्ड छात्र को बताएँ।', 'Share this password with the student.')}</p>

          <Button type="submit" loading={busy} className="w-full">{L('नामांकित करें', 'Enroll student')}</Button>
        </form>
      </section>

      {/* Edit-name modal — name only, never email/phone (login credentials). */}
      {editFor ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" onClick={() => setEditFor(null)}>
          <div className="w-full max-w-md rounded-lg border border-line bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 text-lg font-black text-navy-900">{L('छात्र संपादित करें', 'Edit student')}</h3>
            <p className="mb-3 text-xs text-muted">{editFor.email ?? editFor.phone}</p>
            {editErrors._form ? <div className="mb-3"><Alert tone="error">{editErrors._form}</Alert></div> : null}
            <form noValidate onSubmit={(e) => { e.preventDefault(); void submitEdit(); }}>
              <Field label={L('पूरा नाम', 'Full name')} name="fullName" value={editName} error={editErrors.fullName} onChange={(e) => setEditName(e.target.value)} />
              <div className="mt-2 flex justify-end gap-2">
                <button type="button" className="rounded-md border border-line px-3 py-2 text-sm font-bold" onClick={() => setEditFor(null)}>{L('रद्द करें', 'Cancel')}</button>
                <Button type="submit" loading={busyId === editFor.id}>{L('सहेजें', 'Save')}</Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={!!pending}
        title={pending?.title ?? ''}
        message={pending?.message}
        confirmLabel={L('पुष्टि करें', 'Confirm')}
        cancelLabel={L('रद्द करें', 'Cancel')}
        tone={pending?.danger ? 'danger' : 'default'}
        busy={!!busyId}
        onConfirm={() => void confirmRun()}
        onCancel={() => setPending(null)}
      />
      <Toast message={toast} tone="success" onDismiss={() => setToast(null)} />
    </div>
  );
}
