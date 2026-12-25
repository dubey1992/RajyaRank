import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { StudentPaymentsManager } from '@/components/StudentPaymentsManager';
import type { AcademicOrderView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

export default async function StudentPaymentsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const me = await getMeOrRedirect(locale);
  const title = hi ? 'छात्र भुगतान' : 'Student Payments';

  // Role-checked, not permission-checked — course.manage alone is too broad
  // (Content Admin holds it too); see academic-payments.controller.ts's
  // matching backend gate.
  if (!me.roleKeys.includes('ACADEMIC_HEAD')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} />
      </Shell>
    );
  }

  const orders = await apiFetchServer<AcademicOrderView[]>('/academic/orders', (await cookies()).toString());

  if (!orders) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} />
      </Shell>
    );
  }

  return (
    <Shell me={me} locale={locale} title={title}>
      <p className="mb-4 max-w-2xl text-sm text-muted">
        {hi ? 'एक ही लेजर में आंतरिक, बाहरी और प्रायोजित पहुँच।' : 'Internal, external and sponsored access in a single ledger.'}
      </p>
      <StudentPaymentsManager orders={orders} locale={locale} />
    </Shell>
  );
}
