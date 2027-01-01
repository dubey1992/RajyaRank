import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { isPaused } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { AiCreditsPanel } from '@/components/AiCreditsPanel';
import { AiCreditAutoTopUp } from '@/components/AiCreditAutoTopUp';
import { AiCreditLimits } from '@/components/AiCreditLimits';
import { AiCreditStatements } from '@/components/AiCreditStatements';
import { AiActivityLog } from '@/components/AiActivityLog';
import { TabbedSections } from '@/components/TabbedSections';
import type { AiCreditsBalanceView, AiCreditsUsageView, AiCreditNoticesView, AiCreditLimitsView, AiCreditAutoTopUpView, ProductView, AiCreditPurchaseView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

/** Academic Head: Inst-AI-Credits admin page (Phase 11) — same
 *  skipSubscriptionGate + role-check shape as admin/billing/page.tsx
 *  (reachable even with a lapsed subscription, since pausing the assistant
 *  from here is exactly the kind of thing an institute in that state still
 *  needs to be able to do). */
export default async function AiCreditsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale, { skipSubscriptionGate: true });
  if (!me.roleKeys.includes('ACADEMIC_HEAD')) {
    return (
      <Shell me={me} locale={locale} title={L('एआई क्रेडिट', 'AI Credits')}>
        <AccessDenied locale={locale} />
      </Shell>
    );
  }
  const cookieHeader = (await cookies()).toString();
  const [balance, usage, topUpPacks, purchases, notices, autoTopUp, limits] = await Promise.all([
    apiFetchServer<AiCreditsBalanceView>('/academic/ai-credits', cookieHeader),
    apiFetchServer<AiCreditsUsageView>('/academic/ai-credits/usage', cookieHeader),
    apiFetchServer<ProductView[]>('/academic/ai-credits/top-up-packs', cookieHeader),
    apiFetchServer<AiCreditPurchaseView[]>('/academic/ai-credits/purchases', cookieHeader),
    isPaused(me, 'ai_credit_notices') ? null : apiFetchServer<AiCreditNoticesView>('/academic/ai-credits/statements', cookieHeader),
    isPaused(me, 'ai_credit_auto_top_up') || isPaused(me, 'ai_credit_top_ups') ? null : apiFetchServer<AiCreditAutoTopUpView>('/academic/ai-credits/auto-top-up', cookieHeader),
    isPaused(me, 'ai_credit_person_limits') ? null : apiFetchServer<AiCreditLimitsView>('/academic/ai-credits/limits', cookieHeader),
  ]);

  const panel =
    balance && usage && topUpPacks ? (
      <>
        {autoTopUp ? <AiCreditAutoTopUp initial={autoTopUp} packs={topUpPacks} locale={locale} /> : null}
        <AiCreditsPanel initialBalance={balance} initialUsage={usage} topUpPacks={topUpPacks} purchases={purchases ?? []} topUpsPaused={isPaused(me, 'ai_credit_top_ups')} locale={locale} />
        {limits ? <AiCreditLimits initial={limits} myId={me.userId} locale={locale} /> : null}
        {notices ? <AiCreditStatements notices={notices} locale={locale} /> : null}
      </>
    ) : (
      <p className="text-sm text-muted">{L('लोड नहीं हो सका।', 'Could not load.')}</p>
    );

  return (
    <Shell me={me} locale={locale} title={L('एआई क्रेडिट', 'AI Credits')}>
      <p className="mb-4 text-sm text-muted">
        {L(
          'आपकी टीम के स्टाफ़-साइड एआई सहायक (सुझाव और सवाल ड्राफ़्ट) और आपके छात्रों के RajyaRank AI ट्यूटर उपयोग, दोनों की खपत यहाँ से ट्रैक करें और नियंत्रित करें।',
          "Track and control what your team's staff-side AI assistant (nudge and question drafts) and your students' RajyaRank AI Tutor usage are both using.",
        )}
      </p>
      {isPaused(me, 'ai_activity_log') ? (
        panel
      ) : (
        <TabbedSections
          sections={[
            { key: 'credits', label: L('क्रेडिट', 'Credits'), content: panel },
            { key: 'activity', label: L('गतिविधि लॉग', 'Activity log'), content: <AiActivityLog locale={locale} canSwitchOff={!isPaused(me, 'ai_credit_person_limits')} myId={me.userId} /> },
          ]}
        />
      )}
    </Shell>
  );
}
