import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { PendingRefundApprovalsManager } from '@/components/PendingRefundApprovalsManager';
import { RefundsToSend } from '@/components/RefundsToSend';
import type { PendingRefundView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

/** Super Admin only — Academic Heads request refunds inline from the Student
 *  Payments page; approving/rejecting across every institute is a
 *  platform-oversight action, so this screen (and its institute filter)
 *  lives only here, not duplicated into each Head's own panel. */
export default async function RefundsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const me = await getMeOrRedirect(locale);
  const title = hi ? 'धनवापसी प्रबंधन' : 'Refund Management';

  if (!can(me, 'payment.manage')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="payment.manage" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const [pending, toSend] = await Promise.all([
    apiFetchServer<PendingRefundView[]>('/admin/refunds/pending', cookie),
    apiFetchServer<PendingRefundView[]>('/admin/refunds/to-send', cookie),
  ]);

  return (
    <Shell me={me} locale={locale} title={title}>
      <div className="space-y-5">
        <PendingRefundApprovalsManager initial={pending ?? []} locale={locale} />
        {/* Missing while the API is older than this page: say nothing rather than "none". */}
        {toSend ? <RefundsToSend refunds={toSend} locale={locale} /> : null}
      </div>
    </Shell>
  );
}
