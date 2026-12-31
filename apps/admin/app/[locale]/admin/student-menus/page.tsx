import { cookies } from 'next/headers';
import type { StudentMenuGridView } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { StudentMenuGridManager } from '@/components/StudentMenuGridManager';

export const dynamic = 'force-dynamic';

/** RV-09: which age group sees which student menu item — Super Admin only,
 *  matching the role check on the API routes. */
export default async function StudentMenusPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('छात्र मेनू', 'Student menus');

  if (!me.roleKeys.includes('SUPER_ADMIN')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const grid = await apiFetchServer<StudentMenuGridView>('/admin/student-menu-grid', cookie);

  return (
    <Shell me={me} locale={locale} title={title}>
      <p className="mb-4 max-w-2xl text-sm text-muted">
        {L(
          'जब तक "उम्र-समूह मेनू" फ़ीचर स्विच बंद है, हर छात्र को आज जैसा पूरा मेनू दिखता रहेगा। चालू होने पर, नीचे दी गई ग्रिड तय करती है कि हर उम्र-समूह के छात्र को कौन-से मेनू आइटम दिखें। होम, मैं और सहायता कभी नहीं छिपाए जा सकते।',
          'While the "Age-group menu" feature switch is off, every student keeps seeing today\'s full menu. When on, the grid below decides which menu items each age group sees. Home, Me and Help can never be hidden.',
        )}
      </p>
      {grid ? (
        <StudentMenuGridManager initial={grid} locale={locale} />
      ) : (
        <p className="text-sm text-muted">{L('ग्रिड लोड नहीं हो सकी। पेज फिर से खोलें।', 'Could not load the grid. Reload the page.')}</p>
      )}
    </Shell>
  );
}
