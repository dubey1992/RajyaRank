import { cookies } from 'next/headers';
import type { AgentFeedbackReviewView, FeatureFlagView, OfficialSiteView, OrganizationView, TutorHealthView } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { TutorHealthPanel } from '@/components/TutorHealthPanel';
import { OfficialSitesPanel } from '@/components/OfficialSitesPanel';
import { AgentFeedbackPanel } from '@/components/AgentFeedbackPanel';
import { FeatureSwitchesManager } from '@/components/FeatureSwitchesManager';

export const dynamic = 'force-dynamic';

/** Super Admin only, matching the role check on the API routes. */
export default async function FeatureSwitchesPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('फ़ीचर स्विच', 'Feature Switches');

  if (!me.roleKeys.includes('SUPER_ADMIN')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const [flags, orgs, health, sites, feedback] = await Promise.all([
    apiFetchServer<FeatureFlagView[]>('/admin/feature-flags', cookie),
    apiFetchServer<OrganizationView[]>('/admin/organizations', cookie),
    apiFetchServer<TutorHealthView>('/admin/tutor-health', cookie),
    apiFetchServer<OfficialSiteView[]>('/admin/official-sites', cookie),
    apiFetchServer<AgentFeedbackReviewView[]>('/admin/agent-feedback?status=OPEN', cookie),
  ]);

  return (
    <Shell me={me} locale={locale} title={title}>
      {health ? <TutorHealthPanel initial={health} locale={locale} /> : null}
      <p className="mb-4 max-w-2xl text-sm text-muted">
        {L(
          'किसी सुविधा में गड़बड़ी हो तो उसे यहाँ से बंद करें, या पहले कुछ ही संस्थानों या छात्रों को दें। बदलाव 30 सेकंड के अंदर लागू होता है और हाल की गतिविधियों में दर्ज होता है।',
          'Turn a feature off here if it misbehaves, or give it to a few institutes or students first. Changes apply within 30 seconds and are recorded in Recent Activities.',
        )}
      </p>
      {flags ? (
        <FeatureSwitchesManager initial={flags} institutes={(orgs ?? []).map((o) => ({ id: o.id, name: o.name }))} locale={locale} />
      ) : (
        <p className="text-sm text-muted">{L('स्विच लोड नहीं हो सके। पेज फिर से खोलें।', 'Could not load the switches. Reload the page.')}</p>
      )}
      {sites ? <OfficialSitesPanel initial={sites} locale={locale} /> : null}
      {feedback ? <AgentFeedbackPanel initial={feedback} locale={locale} /> : null}
    </Shell>
  );
}
