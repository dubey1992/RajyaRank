import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { resolveLocale, getT } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, isPaused } from '@/lib/student';
import { getPlanExams, getSiteFacts } from '@/lib/site';
import { WaitingForParent } from '@/components/WaitingForParent';
import { PlanShop } from '@/components/PlanShop';
import { BuyButton } from '@/components/BuyButton';
import { PublicHeader } from '@/components/PublicHeader';
import { SiteFooter } from '@/components/site/ui';
import type { EntitlementView, MyStudentSubscriptionView, ProductView } from '@rajyarank/contracts';
import { formatDate } from '@rajyarank/ui';

export const dynamic = 'force-dynamic';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const title = hi ? 'मूल्य निर्धारण' : 'Pricing';
  const description = hi
    ? 'कोर्स और परीक्षा प्लान की कीमतें — पारदर्शी, बिना छुपे शुल्क के।'
    : 'Course and exam plan pricing — transparent, no hidden fees.';
  return {
    title,
    description,
    alternates: {
      canonical: `/${locale}/pricing`,
      languages: { 'hi-IN': '/hi/pricing', 'en-IN': '/en/pricing', 'x-default': '/en/pricing' },
    },
    openGraph: { type: 'website', title, description, url: `${SITE}/${locale}/pricing`, images: [`${SITE}/opengraph-image`] },
    twitter: { card: 'summary_large_image', title, description },
  };
}

function isLive(e: EntitlementView): boolean {
  return e.status === 'ACTIVE' && (!e.endsAt || new Date(e.endsAt) > new Date());
}

export default async function PricingPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const t = getT(locale);
  const cookie = (await cookies()).toString();
  const [me, products, facts] = await Promise.all([
    getMe(cookie),
    apiFetchServer<ProductView[]>('/products', cookie),
    getSiteFacts(),
  ]);
  const loggedIn = !!me && me.kind === 'STUDENT';
  const entitlements = loggedIn ? ((await apiFetchServer<EntitlementView[]>('/student/entitlements', cookie)) ?? []) : [];
  const activeByProductId = new Map(entitlements.filter(isLive).map((e) => [e.productId, e]));

  // Signed-out answers can be a minute old; a student's own list is current.
  const sellsPlans = (me && facts.plans.every((p) => p.examAccess) ? !isPaused(me, 'one_student_plan') : facts.onePlanList) && facts.selfLearning && facts.plans.length > 0;
  const [exams, mine] = sellsPlans
    ? await Promise.all([getPlanExams(), loggedIn ? apiFetchServer<MyStudentSubscriptionView | null>('/self-learning/plans/mine', cookie) : null])
    : [[], null];

  const allProducts = products ?? [];
  const plans = allProducts.filter((p) => p.kind === 'SUBSCRIPTION');
  const courses = allProducts.filter((p) => p.kind !== 'SUBSCRIPTION');

  function ProductGrid({ items }: { items: ProductView[] }) {
    return (
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((p) => {
          const active = activeByProductId.get(p.id);
          return (
            <article
              key={p.id}
              className={`flex flex-col rounded-xl border bg-white p-5 shadow-[0_10px_28px_rgba(15,23,42,0.05)] ${active ? 'border-site-mint-soft ring-1 ring-site-mint-soft/40' : 'border-site-rule'}`}
            >
              <div className="flex items-start justify-between gap-2">
                {p.kind === 'SUBSCRIPTION' ? (
                  <span className="inline-block w-fit rounded-full bg-site-cream px-2.5 py-1 text-xs font-extrabold text-site-saffron-deep">
                    {p.examId ? (hi ? 'Plus · एक परीक्षा' : 'Plus · one exam') : (hi ? 'Pro · सभी परीक्षाएँ' : 'Pro · all exams')}
                  </span>
                ) : <span />}
                {active ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-site-mint px-2.5 py-1 text-xs font-extrabold text-site-mint-ink">
                    ✓ {hi ? 'सक्रिय' : 'Active'}
                  </span>
                ) : null}
              </div>
              <h2 className="mt-3 text-lg font-bold text-site-ink">{hi ? p.titleHi : p.titleEn}</h2>
              <div className="my-3 flex items-end gap-2">
                {p.priceMinor === 0 ? (
                  <span className="font-display text-3xl font-extrabold text-site-ink">{hi ? 'नि:शुल्क' : 'Free'}</span>
                ) : (
                  <>
                    <span className="font-display text-3xl font-extrabold text-site-ink">₹{(p.priceMinor / 100).toLocaleString('en-IN')}</span>
                    {p.originalPriceMinor && p.originalPriceMinor > p.priceMinor ? (
                      <span className="mb-1 text-sm text-site-body line-through">₹{(p.originalPriceMinor / 100).toLocaleString('en-IN')}</span>
                    ) : null}
                  </>
                )}
              </div>
              <p className="mb-4 text-xs text-site-body">
                {p.validityDays ? `${p.validityDays} ${hi ? 'दिन वैधता' : 'days validity'}` : hi ? 'आजीवन' : 'Lifetime'} · {p.accessType}
              </p>
              <div className="mt-auto border-t border-site-rule pt-4">
                {active ? (
                  <p className="text-center text-sm font-bold text-site-ink">
                    {active.endsAt
                      ? `${hi ? 'तक मान्य' : 'Valid till'} ${formatDate(active.endsAt)}`
                      : hi ? 'आजीवन मान्य' : 'Valid for life'}
                  </p>
                ) : (
                  // Coupons aren't a supported concept for SUBSCRIPTION-kind
                  // products (Coupon is scoped to a course) — showing the
                  // "Have a coupon code?" field here would offer something
                  // that can't actually apply to a plan purchase.
                  <BuyButton productId={p.id} locale={locale} loggedIn={loggedIn} next={`/${locale}/pricing`} showCoupon={p.kind !== 'SUBSCRIPTION'} />
                )}
              </div>
            </article>
          );
        })}
      </div>
    );
  }

  return (
    <>
      <PublicHeader locale={locale} me={me} />
      <main id="main" className="mx-auto max-w-5xl px-4 py-10 md:py-14">
        <div className="mx-auto mb-9 max-w-2xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-site-mint-soft/60 bg-site-mint px-3 py-1.5 text-[13px] font-extrabold text-site-mint-ink">
            {hi ? 'सरल मूल्य' : 'Simple pricing'}
          </span>
          <h1 className="font-display mt-3 text-3xl font-extrabold tracking-tight text-site-ink md:text-[40px]">{t('nav.pricing')}</h1>
          <p className="mt-2 text-site-body">{hi ? 'पारदर्शी मूल्य — कोई छिपा शुल्क नहीं।' : 'Transparent pricing — no hidden charges.'}</p>
        </div>

        <WaitingForParent me={me} locale={locale} />
        {sellsPlans ? (
          <section className="mb-12">
            <h2 className="mb-1 text-xl font-extrabold text-site-ink">{hi ? 'छात्र प्लान' : 'Student plans'}</h2>
            <p className="mb-4 text-sm text-site-body">{hi ? 'स्कूल और परीक्षा, दोनों के लिए एक ही सूची।' : 'One list for school and exams.'}</p>
            <PlanShop plans={facts.plans} exams={exams} mine={mine} access={me?.planAccess} locale={locale} loggedIn={loggedIn} isMinor={me?.isMinor} />
          </section>
        ) : null}
        {allProducts.length === 0 ? sellsPlans ? null : (
          <p className="text-center text-sm text-site-body">{hi ? 'अभी कोई प्लान उपलब्ध नहीं है।' : 'No plans available yet.'}</p>
        ) : (
          <div className="grid gap-12">
            {plans.length > 0 ? (
              <section>
                <h2 className="mb-1 text-xl font-extrabold text-site-ink">{hi ? 'प्लान' : 'Plans'}</h2>
                <p className="mb-4 text-sm text-site-body">
                  {hi ? 'एक बार भुगतान करें, तय दिनों तक पहुँच पाएं — कोई ऑटो-रिन्यू नहीं।' : 'Pay once, get access for a fixed number of days — no auto-renewal.'}
                </p>
                <ProductGrid items={plans} />
              </section>
            ) : null}
            {courses.length > 0 ? (
              <section>
                <h2 className="mb-1 text-xl font-extrabold text-site-ink">{hi ? 'कोर्स और टेस्ट सीरीज़' : 'Courses & Test Series'}</h2>
                <p className="mb-4 text-sm text-site-body">{hi ? 'एक विशिष्ट कोर्स या टेस्ट सीरीज़ खरीदें।' : 'Buy access to one specific course or test series.'}</p>
                <ProductGrid items={courses} />
              </section>
            ) : null}
          </div>
        )}
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
