'use client';
import { useMemo, useState } from 'react';
import { Card } from '@rajyarank/ui';

// Pure client-side estimate, no backend call — kept intentionally in sync
// with apps/api/prisma/seed.ts's seedBillingPlans()/seedAiCreditPacks()
// numbers by hand. If those seed values change, update these too.
const PLAN_TIERS = [
  { code: 'STARTER', nameHi: 'स्टार्टर', nameEn: 'Starter', aiCreditsMonthly: 0 },
  { code: 'GROWTH', nameHi: 'ग्रोथ', nameEn: 'Growth', aiCreditsMonthly: 5000 },
  { code: 'PRO', nameHi: 'प्रो', nameEn: 'Pro', aiCreditsMonthly: 15000 },
] as const;

const TOP_UP_PACKS = [
  { priceMinor: 899900, credits: 25000, nameHi: 'बड़ा पैक', nameEn: 'Large pack' },
  { priceMinor: 249900, credits: 6000, nameHi: 'मध्यम पैक', nameEn: 'Medium pack' },
  { priceMinor: 49900, credits: 1000, nameHi: 'छोटा पैक', nameEn: 'Small pack' },
].sort((a, b) => b.credits - a.credits);
const SMALLEST_PACK = TOP_UP_PACKS[TOP_UP_PACKS.length - 1]!;

function rupees(minor: number) {
  return `₹${(minor / 100).toLocaleString('en-IN')}`;
}

/** Greedy purchase of the fewest packs (largest first) covering at least
 *  `credits` — a reasonable approximation of how an institute would
 *  actually buy top-ups, not a literal cheapest-combination solver. */
function estimateTopUpCost(creditsNeeded: number) {
  let remaining = creditsNeeded;
  let costMinor = 0;
  for (const pack of TOP_UP_PACKS) {
    const count = Math.floor(remaining / pack.credits);
    if (count > 0) {
      costMinor += count * pack.priceMinor;
      remaining -= count * pack.credits;
    }
  }
  if (remaining > 0) {
    // Top it off with one more of the smallest pack.
    costMinor += SMALLEST_PACK.priceMinor;
  }
  return costMinor;
}

export default function AiPricingCalculator({ locale }: { locale: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [tierCode, setTierCode] = useState<(typeof PLAN_TIERS)[number]['code']>('GROWTH');
  const [monthlyTurns, setMonthlyTurns] = useState(5000);

  const tier = PLAN_TIERS.find((t) => t.code === tierCode) ?? PLAN_TIERS[0];
  const overage = Math.max(0, monthlyTurns - tier.aiCreditsMonthly);
  const topUpCostMinor = useMemo(() => (overage > 0 ? estimateTopUpCost(overage) : 0), [overage]);

  return (
    <div className="grid gap-5">
      <Card>
        <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-muted">{L('संस्थान प्लान', 'Institute plan')}</label>
        <div className="grid grid-cols-3 gap-2">
          {PLAN_TIERS.map((t) => (
            <button
              key={t.code}
              type="button"
              onClick={() => setTierCode(t.code)}
              className={`rounded-lg border px-3 py-2 text-xs font-extrabold ${
                tierCode === t.code ? 'border-orange-500 bg-orange-100 text-orange-600' : 'border-line bg-white text-navy-900'
              }`}
            >
              {hi ? t.nameHi : t.nameEn}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">
          {L(
            `${hi ? tier.nameHi : tier.nameEn} में हर महीने ${tier.aiCreditsMonthly.toLocaleString('en-IN')} AI क्रेडिट शामिल हैं।`,
            `${tier.nameEn} includes ${tier.aiCreditsMonthly.toLocaleString('en-IN')} AI credits every month.`,
          )}
        </p>
      </Card>

      <Card>
        <label className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wide text-muted">
          <span>{L('अनुमानित मासिक स्टाफ़-असिस्टेंट बातचीत', 'Estimated monthly staff-assistant turns')}</span>
          <span className="text-sm font-black text-navy-950">{monthlyTurns.toLocaleString('en-IN')}</span>
        </label>
        <input
          type="range"
          min={0}
          max={30000}
          step={500}
          value={monthlyTurns}
          onChange={(e) => setMonthlyTurns(Number(e.target.value))}
          className="w-full accent-orange-500"
        />
        <p className="mt-1 text-[11px] text-muted">{L('1 बातचीत = 1 AI क्रेडिट, चाहे वह किसी भी टूल का उपयोग करे।', '1 turn = 1 AI credit, regardless of which tool it calls.')}</p>
      </Card>

      <Card className={overage > 0 ? 'border-orange-500/50 bg-orange-50' : 'border-teal-500/50 bg-teal-50'}>
        <h2 className="text-sm font-black text-navy-950">{L('अनुमान', 'Estimate')}</h2>
        {overage > 0 ? (
          <>
            <p className="mt-1 text-sm text-navy-900">
              {L(
                `आपके शामिल क्रेडिट से ${overage.toLocaleString('en-IN')} क्रेडिट ज़्यादा चाहिए होंगे।`,
                `You'd need ${overage.toLocaleString('en-IN')} credits beyond what's included.`,
              )}
            </p>
            <p className="mt-1 text-lg font-black text-orange-600">
              {L('लगभग ', '≈ ')}
              {rupees(topUpCostMinor)}
              {L('/माह टॉप-अप में', '/mo in top-ups')}
            </p>
          </>
        ) : (
          <p className="mt-1 text-sm text-success">{L('आपका प्लान पर्याप्त है — कोई टॉप-अप ज़रूरत नहीं।', "Your plan's bundled credits cover this — no top-up needed.")}</p>
        )}
        <p className="mt-2 text-[11px] text-muted">
          {L(
            'यह एक अनुमान है, असल कीमत उपयोग पैटर्न पर निर्भर करती है। सटीक टॉप-अप पैक AI Credits पेज पर उपलब्ध हैं।',
            'This is an estimate — actual cost depends on usage patterns. Exact top-up packs are available on the AI Credits page in the admin portal.',
          )}
        </p>
      </Card>
    </div>
  );
}
