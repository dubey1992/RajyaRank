import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { BatchesManager } from '@/components/BatchesManager';
import type { BatchView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

export default async function BatchesPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const me = await getMeOrRedirect(locale);
  const title = hi ? 'बैच प्रबंधन' : 'Manage Batches';

  if (!can(me, 'batch.manage')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="batch.manage" />
      </Shell>
    );
  }

  const batches = (await apiFetchServer<BatchView[]>('/admin/batches', (await cookies()).toString())) ?? [];

  return (
    <Shell me={me} locale={locale} title={title}>
      <BatchesManager initial={batches} locale={locale} />
    </Shell>
  );
}
