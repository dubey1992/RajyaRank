'use client';
import { usePathname } from 'next/navigation';
import { API_BASE, csrfHeader } from '@/lib/api';

/** Explicit language switch — sets NEXT_LOCALE and (if logged in) persists via API. */
export function LanguageSwitch({ locale, tone = 'light' }: { locale: 'hi' | 'en'; /** 'ink' suits the public website's navy header. */ tone?: 'light' | 'ink' }) {
  const ink = tone === 'ink';
  const pathname = usePathname();

  function switchTo(next: 'hi' | 'en') {
    if (next === locale) return;
    document.cookie = `NEXT_LOCALE=${next}; path=/; max-age=31536000; samesite=lax`;
    // Persist to profile when authenticated (ignored if not).
    void fetch(`${API_BASE}/api/v1/auth/locale`, {
      method: 'POST',
      credentials: 'include',
      keepalive: true, // the page is left on the next line
      headers: { 'content-type': 'application/json', ...csrfHeader() },
      body: JSON.stringify({ locale: next }),
    }).catch(() => undefined);
    // Swap the leading locale segment and do a full navigation so the server
    // component re-renders in the new language reliably (no push/refresh race).
    const rest = pathname.replace(/^\/(hi|en)(?=\/|$)/, '');
    window.location.assign(`/${next}${rest || ''}`);
  }

  return (
    <div role="group" aria-label="Language" className={ink ? 'inline-flex rounded-full border border-site-edge' : 'inline-flex gap-1 rounded-md border border-line p-1'}>
      {(['en', 'hi'] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={locale === l}
          onClick={() => switchTo(l)}
          lang={l}
          className={ink ? `h-[42px] min-w-[34px] rounded-full px-1.5 text-[13px] min-[380px]:min-w-[42px] min-[380px]:px-2.5 font-bold ${locale === l ? 'bg-white text-site-ink' : 'text-white hover:bg-site-raised'}` : `rounded px-2 py-1 text-xs font-extrabold ${locale === l ? 'bg-navy-900 text-white' : 'text-muted'}`}
        >
          {l === 'en' ? 'EN' : 'हिं'}
        </button>
      ))}
    </div>
  );
}
