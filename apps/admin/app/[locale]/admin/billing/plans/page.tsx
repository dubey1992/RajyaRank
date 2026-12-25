import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can, isPaused } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { SubscriptionPlansManager } from '@/components/SubscriptionPlansManager';
import { StudentPlanSettings } from '@/components/StudentPlanSettings';
import { StudentPlansManager } from '@/components/StudentPlansManager';
import { InstitutionBillingManager } from '@/components/InstitutionBillingManager';
import { AiCreditPacksManager } from '@/components/AiCreditPacksManager';
import { AiCreditTransactionsTable } from '@/components/AiCreditTransactionsTable';
import { TabbedSections, type TabSection } from '@/components/TabbedSections';
import type {
  SubscriptionPlanView,
  OrganizationSubscriptionView,
  InstitutionInvoiceView,
  OrganizationView,
  StudentPlanView,
  StudentSubscriptionPlanView,
  Exam,
  AiCreditPackView,
  AiCreditTransactionAdminView,
} from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

export default async function ManagePlansPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const me = await getMeOrRedirect(locale);
  const title = hi ? 'योजना प्रबंधन' : 'Manage Plans';

  const canInstitute = can(me, 'org.manage');
  const canStudent = can(me, 'payment.manage');
  if (!canInstitute && !canStudent) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="org.manage" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const [plans, subscriptions, invoices, orgs, studentPlans, exams, aiCreditPacks, aiCreditTransactions, planSettings] = await Promise.all([
    apiFetchServer<SubscriptionPlanView[]>('/admin/billing/plans', cookie),
    apiFetchServer<OrganizationSubscriptionView[]>('/admin/billing/subscriptions', cookie),
    apiFetchServer<InstitutionInvoiceView[]>('/admin/billing/invoices', cookie),
    apiFetchServer<OrganizationView[]>('/admin/organizations', cookie),
    apiFetchServer<StudentPlanView[]>('/admin/student-plans', cookie),
    apiFetchServer<Exam[]>('/exams', cookie),
    apiFetchServer<AiCreditPackView[]>('/admin/ai-credits/packs', cookie),
    apiFetchServer<AiCreditTransactionAdminView[]>('/admin/ai-credits/transactions', cookie),
    canStudent ? apiFetchServer<StudentSubscriptionPlanView[]>('/admin/student-plans/settings', cookie) : null,
  ]);

  // Matches BillingService.provisionSubscription's actual conflict rule —
  // only ACTIVE and TRIALING (checkout already pending) block a fresh
  // subscribe call. A TRIAL org still needs to appear here so Super Admin can
  // grant it a paid plan directly (e.g. a Head paying by bank transfer who
  // wants to skip the rest of their trial) — every institution auto-starts a
  // TRIAL subscription on Head acceptance now, so this would otherwise go
  // permanently empty for every institution that's ever had one.
  const blockedOrgIds = new Set((subscriptions ?? []).filter((s) => s.status === 'ACTIVE' || s.status === 'TRIALING').map((s) => s.orgId));
  // Only institutions whose invited Academic Head has actually accepted — a
  // still-pending invite means there's no one to run the institution yet.
  const unsubscribedOrgs = (orgs ?? [])
    .filter((o) => !blockedOrgIds.has(o.id) && o.headName)
    .map((o) => ({ id: o.id, name: o.name }));
  const activePlans = (plans ?? []).filter((p) => p.active);

  const sections: TabSection[] = [];

  if (canInstitute) {
    sections.push({
      key: 'institute-plans',
      label: hi ? 'संस्थान योजनाएँ' : 'Institute Plans',
      content: (
        <>
          <p className="mb-4 max-w-2xl text-sm text-muted">
            {hi
              ? 'यह संस्थान की सदस्यता योजनाओं की सूची है — छात्र/स्टाफ सीमा और छात्र लेन-देन पर मंच का हिस्सा।'
              : 'The institution subscription catalog — student/staff limits and the platform’s cut of student transactions.'}
          </p>
          <SubscriptionPlansManager initial={plans ?? []} locale={locale} />
        </>
      ),
    });
  }

  if (canStudent) {
    sections.push({
      key: 'student-plans',
      label: hi ? 'छात्र योजनाएँ' : 'Student Plans',
      content: (
        <>
          <p className="mb-4 max-w-2xl text-sm text-muted">
            {hi
              ? 'छात्रों को सीधे बेची जाने वाली सदस्यता योजनाएँ — पूरी तरह मंच का राजस्व, कोई संस्थान हिस्सा नहीं लेता।'
              : 'Subscription plans sold directly to students — 100% platform revenue, no institution is ever party to this.'}
          </p>
          {planSettings?.length ? <StudentPlanSettings initial={planSettings} locale={locale} /> : null}
          {isPaused(me, 'one_student_plan') ? null : <p className="mb-4 max-w-2xl text-sm text-ink">{hi ? 'नीचे के Plus और Pro प्लान अब नहीं बिकते। जिन्होंने खरीदा है, उनकी पहुँच बनी रहेगी।' : 'The Plus and Pro plans below are no longer sold. Students who bought them keep their access.'}</p>}
          <StudentPlansManager initial={studentPlans ?? []} exams={exams ?? []} locale={locale} />
        </>
      ),
    });
  }

  if (canInstitute) {
    sections.push({
      key: 'billing',
      label: hi ? 'बिलिंग' : 'Billing',
      content: (
        <>
          <p className="mb-4 max-w-2xl text-sm text-muted">
            {hi ? 'सदस्यता, चालान और भुगतान स्वास्थ्य।' : 'Subscriptions, invoices, and payment health.'}
          </p>
          <InstitutionBillingManager
            initialSubscriptions={subscriptions ?? []}
            initialInvoices={invoices ?? []}
            plans={activePlans}
            unsubscribedOrgs={unsubscribedOrgs}
            locale={locale}
          />
        </>
      ),
    });
  }

  if (canInstitute) {
    sections.push({
      key: 'ai-credits',
      label: hi ? 'एआई क्रेडिट' : 'AI Credits',
      content: (
        <>
          <p className="mb-4 max-w-2xl text-sm text-muted">
            {hi
              ? 'संस्थानों के लिए टॉप-अप पैक मूल्य निर्धारित करें और हर संस्थान के एआई-क्रेडिट लेन-देन देखें।'
              : 'Set top-up pack pricing for institutions and review every institution’s AI-credit transactions.'}
          </p>
          <div className="grid gap-4">
            <AiCreditPacksManager initial={aiCreditPacks ?? []} locale={locale} />
            <AiCreditTransactionsTable rows={aiCreditTransactions ?? []} locale={locale} />
          </div>
        </>
      ),
    });
  }

  return (
    <Shell me={me} locale={locale} title={title}>
      <TabbedSections sections={sections} />
    </Shell>
  );
}
