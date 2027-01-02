'use client';
import { useState } from 'react';
import { apiFetch } from '@/lib/api';
import { clearAllTutorDrafts } from '@/lib/tutor';

/** Revokes the current session server-side (clears auth cookies) then returns
 *  to the login page. Navigates regardless of the API outcome. */
export function LogoutButton({ locale, label, className = 'font-extrabold text-navy-900 hover:text-orange-600 disabled:opacity-60' }: { locale: 'hi' | 'en'; label?: string; className?: string }) {
  const hi = locale === 'hi';
  const [busy, setBusy] = useState(false);

  async function logout() {
    setBusy(true);
    // A shared family phone must never carry one student's unsent tutor
    // question to whoever signs in next (FX-02).
    clearAllTutorDrafts();
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      /* ignore — navigate home either way */
    } finally {
      window.location.assign(`/${locale}/login`);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void logout()}
      disabled={busy}
      className={className}
    >
      {busy ? (hi ? 'लॉगआउट…' : 'Logging out…') : label ?? (hi ? 'लॉगआउट' : 'Logout')}
    </button>
  );
}
