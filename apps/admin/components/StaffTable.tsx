'use client';
import { useEffect, useState } from 'react';
import { Alert, Button, ConfirmDialog, Field, PasswordChecklist, Toast, formatDate } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { serverFieldErrors, validate } from '@/lib/form';
import { roleLabel } from '@/lib/labels';
import { SearchInput } from './SearchInput';
import { RowActionsMenu, type RowAction } from './RowActionsMenu';
import { PASSWORD_RULES, adminSetInvitePasswordSchema } from '@rajyarank/contracts';
import type { StaffListItem } from '@rajyarank/contracts';

type Status = StaffListItem['status'];

const STATUS_TONE: Record<Status, string> = {
  ACTIVE: 'bg-teal-100 text-success',
  INVITED: 'bg-orange-100 text-warning',
  PENDING_SETUP: 'bg-orange-100 text-warning',
  SUSPENDED: 'bg-orange-100 text-danger',
  DISABLED: 'bg-line text-muted',
};

const STATUS_ACTION_LABEL: Record<'ACTIVE' | 'SUSPENDED' | 'DISABLED', { hi: string; en: string }> = {
  ACTIVE: { hi: 'सक्रिय करें', en: 'Set Active' },
  SUSPENDED: { hi: 'निलंबित करें', en: 'Set Suspended' },
  DISABLED: { hi: 'अक्षम करें', en: 'Set Disabled' },
};

interface Pending {
  id: string;
  title: string;
  message: string;
  danger: boolean;
  run: () => Promise<void>;
}

// Same restricted set InviteStaff.tsx offers — never SUPER_ADMIN/STUDENT,
// matching the backend's STAFF_ASSIGNABLE_ROLES guard on the edit endpoint.
const EDITABLE_ROLES = ['CONTENT_ADMIN', 'ACADEMIC_REVIEWER', 'ACADEMIC_HEAD', 'TEACHER'] as const;

export function StaffTable({
  initial,
  locale,
  canDisable,
  canAssign,
}: {
  initial: StaffListItem[];
  locale: 'hi' | 'en';
  canDisable: boolean;
  canAssign: boolean;
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [rows, setRows] = useState<StaffListItem[]>(initial);
  // Re-sync when the server component re-fetches (e.g. InviteStaff calling
  // router.refresh() after sending a new invite) — a plain useState(initial)
  // only reads the prop once and would otherwise miss it.
  useEffect(() => setRows(initial), [initial]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  // Set-password modal state (testing-only bypass for when the invite email
  // can't be relied on — see InvitationsService.adminSetPasswordAndAccept).
  const [pwFor, setPwFor] = useState<StaffListItem | null>(null);
  const [pwValue, setPwValue] = useState('');
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  // Edit-profile modal state — name + roles only (see updateStaffSchema).
  const [editFor, setEditFor] = useState<StaffListItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editRoles, setEditRoles] = useState<Array<(typeof EDITABLE_ROLES)[number]>>(['CONTENT_ADMIN']);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});

  function toggleEditRole(r: (typeof EDITABLE_ROLES)[number]) {
    setEditRoles((keys) => (keys.includes(r) ? keys.filter((k) => k !== r) : [...keys, r]));
  }

  function report(e: unknown) {
    const err = e as ApiError;
    setError(
      err?.code === 'PERMISSION_DENIED'
        ? L('पहुँच अस्वीकृत — आपके पास यह क्रिया करने की अनुमति नहीं है।', 'Access denied — you do not have permission for this action.')
        : err?.code === 'AUTH_MFA_REQUIRED' || err?.code === 'MFA_REQUIRED'
          ? L('इस क्रिया के लिए MFA (AAL2) आवश्यक है।', 'This action requires MFA (AAL2).')
          : err?.message ?? L('क्रिया विफल रही।', 'Action failed.'),
    );
  }

  async function runSearch(q: string) {
    try {
      setError(null);
      const query = q ? `?search=${encodeURIComponent(q)}` : '';
      setRows(await apiFetch<StaffListItem[]>(`/admin/staff${query}`));
    } catch (e) {
      report(e);
    }
  }

  function confirmChangeStatus(id: string, status: Status) {
    setPending({
      id,
      title: L('स्थिति बदलें?', 'Change status?'),
      message: L(`इस स्टाफ़ की स्थिति "${status}" पर सेट करें।`, `Set this staff member's status to "${status}".`),
      danger: status !== 'ACTIVE',
      run: async () => {
        await apiFetch(`/admin/staff/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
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
        await apiFetch(`/admin/staff/${id}/${path}`, { method: 'POST' });
        setToast(ok);
      },
    });
  }

  function confirmResendInvite(id: string) {
    setPending({
      id,
      title: L('आमंत्रण फिर से भेजें?', 'Resend invitation?'),
      message: L('पुराना लिंक अब काम नहीं करेगा।', 'The previous link will stop working.'),
      danger: false,
      run: async () => {
        await apiFetch(`/admin/staff/invitations/${id}/resend`, { method: 'POST' });
        setToast(L('आमंत्रण फिर से भेजा गया।', 'Invitation resent.'));
      },
    });
  }

  function confirmRevokeInvite(id: string) {
    setPending({
      id,
      title: L('आमंत्रण रद्द करें?', 'Revoke invitation?'),
      message: L('यह व्यक्ति अब इस लिंक से खाता सेट नहीं कर सकेगा।', 'This person will no longer be able to set up an account with this link.'),
      danger: true,
      run: async () => {
        await apiFetch(`/admin/staff/invitations/${id}/revoke`, { method: 'POST' });
        setRows((r) => r.filter((row) => row.id !== id));
        setToast(L('आमंत्रण रद्द कर दिया गया।', 'Invitation revoked.'));
      },
    });
  }

  async function submitSetPassword() {
    if (!pwFor) return;
    const errs = validate(adminSetInvitePasswordSchema, { password: pwValue });
    setPwErrors(errs);
    if (Object.keys(errs).length) return;
    setBusyId(pwFor.id);
    try {
      const res = await apiFetch<{ userId: string; mfaSetupRequired: boolean }>(`/admin/staff/invitations/${pwFor.id}/set-password`, {
        method: 'POST',
        body: JSON.stringify({ password: pwValue }),
      });
      setRows((r) => r.map((row) => (row.id === pwFor.id ? { ...row, id: res.userId, status: 'ACTIVE' } : row)));
      setToast(
        res.mfaSetupRequired
          ? L('पासवर्ड सेट हो गया; पहली बार लॉगिन पर MFA सेटअप आवश्यक होगा।', 'Password set — this account will need MFA setup on its first login.')
          : L('पासवर्ड सेट हो गया; अब लॉगिन किया जा सकता है।', 'Password set — this account can log in now.'),
      );
      setPwFor(null); setPwValue(''); setPwErrors({});
    } catch (e) {
      setPwErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusyId(null);
    }
  }

  async function submitEdit() {
    if (!editFor) return;
    const errs: Record<string, string> = {};
    if (editName.trim().length < 2) errs.fullName = L('कृपया पूरा नाम दर्ज करें।', 'Please enter the full name.');
    if (!editFor.isPrimaryHead && editRoles.length === 0) errs.roleKeys = L('कम से कम एक भूमिका चुनें।', 'Select at least one role.');
    setEditErrors(errs);
    if (Object.keys(errs).length) return;
    setBusyId(editFor.id);
    try {
      const roleKeys: StaffListItem['roleKeys'] = editFor.isPrimaryHead ? ['ACADEMIC_HEAD'] : editRoles;
      await apiFetch(`/admin/staff/${editFor.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ fullName: editName.trim(), roleKeys }),
      });
      setRows((r) => r.map((row) => (row.id === editFor.id ? { ...row, fullName: editName.trim(), roleKeys } : row)));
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
    setError(null);
    try {
      await pending.run();
    } catch (e) {
      report(e);
    } finally {
      setBusyId(null);
      setPending(null);
    }
  }

  return (
    <section>
      <div className="mb-3">
        <SearchInput placeholder={L('नाम या ईमेल खोजें…', 'Search name or email…')} onSearch={(q) => void runSearch(q)} />
      </div>

      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}

      {rows.length === 0 ? (
        <p className="text-sm text-muted">{L('कोई स्टाफ़ सदस्य नहीं मिला।', 'No staff members found.')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-surface-soft text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2">{L('नाम', 'Name')}</th>
                <th className="px-3 py-2">{L('भूमिकाएँ', 'Roles')}</th>
                <th className="px-3 py-2">{L('स्थिति', 'Status')}</th>
                <th className="px-3 py-2">{L('अंतिम लॉगिन', 'Last login')}</th>
                <th className="px-3 py-2 text-right">{L('क्रियाएँ', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((s) => (
                <tr key={s.id} className={busyId === s.id ? 'opacity-50' : ''}>
                  <td className="px-3 py-2">
                    <div className="font-bold text-ink">{s.fullName || '—'}</div>
                    <div className="text-xs text-muted">{s.email}</div>
                    {s.phone ? <div className="text-xs text-muted">{s.phone}</div> : null}
                  </td>
                  <td className="px-3 py-2 text-xs text-muted">{s.roleKeys.map((k) => roleLabel(k, locale)).join(', ') || '—'}</td>
                  <td className="px-3 py-2">
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-extrabold ${STATUS_TONE[s.status]}`}>
                      {s.status}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-xs text-muted">
                    {s.lastLoginAt ? formatDate(s.lastLoginAt) : L('कभी नहीं', 'Never')}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <RowActionsMenu
                      locale={locale}
                      actions={
                        s.status === 'INVITED'
                          ? [
                              { key: 'resend', label: L('फिर से भेजें', 'Resend invite'), disabled: busyId === s.id, onClick: () => confirmResendInvite(s.id) },
                              { key: 'revoke-invite', label: L('आमंत्रण रद्द करें', 'Revoke invite'), disabled: busyId === s.id, tone: 'danger', onClick: () => confirmRevokeInvite(s.id) },
                              { key: 'set-password', label: L('पासवर्ड सेट करें', 'Set password'), disabled: busyId === s.id, onClick: () => { setPwFor(s); setPwValue(''); setPwErrors({}); } },
                            ]
                          : ([
                              {
                                key: 'edit',
                                label: L('संपादित करें', 'Edit'),
                                disabled: busyId === s.id,
                                onClick: () => {
                                  setEditFor(s);
                                  setEditName(s.fullName);
                                  setEditRoles(s.roleKeys.filter((k): k is (typeof EDITABLE_ROLES)[number] => (EDITABLE_ROLES as readonly string[]).includes(k)));
                                  setEditErrors({});
                                },
                              },
                              ...(canDisable && !s.isPrimaryHead
                                ? (['ACTIVE', 'SUSPENDED', 'DISABLED'] as const)
                                    .filter((st) => st !== s.status)
                                    .map((st) => ({
                                      key: `status-${st}`,
                                      label: hi ? STATUS_ACTION_LABEL[st].hi : STATUS_ACTION_LABEL[st].en,
                                      disabled: busyId === s.id,
                                      onClick: () => confirmChangeStatus(s.id, st),
                                    }))
                                : []),
                              ...(canAssign ? [{ key: 'assignments', label: L('असाइनमेंट', 'Assignments'), href: `/${locale}/admin/staff/${s.id}` }] : []),
                              {
                                key: 'reset-password',
                                label: L('पासवर्ड रीसेट', 'Reset password'),
                                disabled: busyId === s.id,
                                onClick: () =>
                                  confirmAction(
                                    s.id,
                                    'force-password-reset',
                                    L('पासवर्ड रीसेट?', 'Force password reset?'),
                                    L('यह उपयोगकर्ता को पासवर्ड रीसेट के लिए बाध्य करेगा।', 'This forces the user to reset their password.'),
                                    L('पासवर्ड रीसेट ईमेल भेजा गया।', 'Password-reset email sent.'),
                                    false,
                                  ),
                              },
                              ...(!s.isPrimaryHead
                                ? [{
                                    key: 'revoke-sessions',
                                    label: L('सभी सत्र रद्द करें', 'Revoke all sessions'),
                                    disabled: busyId === s.id,
                                    tone: 'danger' as const,
                                    onClick: () =>
                                      confirmAction(
                                        s.id,
                                        'revoke-sessions',
                                        L('सभी सत्र रद्द करें?', 'Revoke all sessions?'),
                                        L('यह उपयोगकर्ता के सभी सक्रिय सत्र समाप्त कर देगा।', 'This signs the user out of all active sessions.'),
                                        L('सत्र रद्द कर दिए गए।', 'Sessions revoked.'),
                                        true,
                                      ),
                                  }]
                                : []),
                            ] as RowAction[])
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Set-password modal — for when the invite email can't be relied on;
          activates the account immediately with a Head-chosen password
          instead of waiting on the emailed accept link. */}
      {pwFor ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" onClick={() => setPwFor(null)}>
          <div className="w-full max-w-md rounded-lg border border-line bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 text-lg font-black text-navy-900">{L('पासवर्ड सेट करें', 'Set password')}</h3>
            <p className="mb-3 text-xs text-muted">
              {pwFor.email} — {L('ईमेल भेजे बिना खाता तुरंत सक्रिय हो जाएगा। यह उपयोगकर्ता को दें ताकि वे साइन इन कर सकें।', "Activates the account immediately, no email sent. Share this password with them so they can sign in.")}
            </p>
            {pwErrors._form ? <div className="mb-3"><Alert tone="error">{pwErrors._form}</Alert></div> : null}
            <form noValidate onSubmit={(e) => { e.preventDefault(); void submitSetPassword(); }}>
              <Field label={L('नया पासवर्ड', 'New password')} name="password" type="password" autoComplete="new-password" value={pwValue} error={pwErrors.password} onChange={(e) => setPwValue(e.target.value)} />
              <PasswordChecklist rules={PASSWORD_RULES.map((r) => ({ label: hi ? r.labelHi : r.labelEn, met: r.test(pwValue) }))} />
              <div className="mt-2 flex justify-end gap-2">
                <button type="button" className="rounded-md border border-line px-3 py-2 text-sm font-bold" onClick={() => setPwFor(null)}>{L('रद्द करें', 'Cancel')}</button>
                <Button type="submit" loading={busyId === pwFor.id}>{L('पासवर्ड सेट करें', 'Set password')}</Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Edit-profile modal — name + role only, never email/phone (see
          updateStaffSchema's doc comment). Primary Head's role is locked to
          ACADEMIC_HEAD (backend rejects anything else for that row too). */}
      {editFor ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" onClick={() => setEditFor(null)}>
          <div className="w-full max-w-md rounded-lg border border-line bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 text-lg font-black text-navy-900">{L('स्टाफ़ संपादित करें', 'Edit staff member')}</h3>
            <p className="mb-3 text-xs text-muted">{editFor.email}</p>
            {editErrors._form ? <div className="mb-3"><Alert tone="error">{editErrors._form}</Alert></div> : null}
            <form noValidate onSubmit={(e) => { e.preventDefault(); void submitEdit(); }}>
              <Field label={L('पूरा नाम', 'Full name')} name="fullName" value={editName} error={editErrors.fullName} onChange={(e) => setEditName(e.target.value)} />
              <span className="mb-1 block text-sm font-extrabold text-ink">{L('भूमिकाएँ', 'Roles')}</span>
              {editFor.isPrimaryHead ? (
                <p className="mb-4 rounded-md border border-line bg-surface-soft px-3 py-2 text-xs text-muted">
                  {L(
                    'यह संस्थान का प्राथमिक प्रमुख है — भूमिका हमेशा "Academic Head" रहेगी।',
                    'This is the institution\'s primary Head — the role stays Academic Head.',
                  )}
                </p>
              ) : (
                <fieldset className="mb-4">
                  <div className="grid gap-1.5">
                    {EDITABLE_ROLES.map((r) => (
                      <label key={r} className="flex items-center gap-2 rounded-md border border-line p-2 text-sm">
                        <input type="checkbox" checked={editRoles.includes(r)} onChange={() => toggleEditRole(r)} />
                        {roleLabel(r, locale)}
                      </label>
                    ))}
                  </div>
                  {editErrors.roleKeys ? <p className="mt-1 text-xs text-danger">{editErrors.roleKeys}</p> : null}
                </fieldset>
              )}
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
    </section>
  );
}
