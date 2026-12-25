import type { ReactNode } from 'react';
import { Badge, Icon, type Status } from './ui';

/** Pictures of the product drawn in HTML and CSS, so they stay sharp, load
 *  instantly and need no image. Everything in them is an example. */
function Picture({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  return <div role="img" aria-label={label} className={className}>{children}</div>;
}
const ASKED = 'self-end rounded-[14px] rounded-br-[4px] bg-site-ink text-white';
const SAID = 'rounded-[14px] rounded-bl-[4px]';

export function HeroPhone({ hi }: { hi: boolean }) {
  const L = (h: string, e: string) => (hi ? h : e);
  return (
    <Picture
      label={L('नमूना: फ़ोन पर RajyaRank AI ट्यूटर प्रतिशत का सवाल संकेत देकर सिखाता है', 'Example: RajyaRank AI Tutor on a phone, teaching a percentage question in Hindi with a hint')}
      className="relative -mx-5 h-[540px] overflow-hidden sm:mx-auto sm:w-full sm:max-w-[460px] sm:overflow-visible lg:h-[600px]"
    >
      <div className="absolute left-1/2 top-1/2 h-[340px] w-[340px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-site-raised sm:h-[460px] sm:w-[460px]" />
      <div className="absolute left-1/2 top-1/2 h-[240px] w-[240px] -translate-x-[20px] -translate-y-1/2 rounded-full bg-site-saffron sm:h-[300px] sm:w-[300px] sm:-translate-x-[40px]" />
      <div className="absolute left-1/2 top-1/2 h-[510px] w-[266px] -translate-x-1/2 -translate-y-1/2 rounded-[44px] bg-site-deep p-3 shadow-lift lg:h-[560px] lg:w-[290px]">
        <div lang="hi" className="flex h-full flex-col gap-2.5 rounded-[34px] bg-site-mist px-3.5 py-5 text-[13px] leading-[1.5] text-site-ink lg:px-4 lg:py-[22px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-bold">RajyaRank AI ट्यूटर</span>
            <span className="whitespace-nowrap rounded-lg bg-site-mint px-1.5 py-0.5 text-[11px] font-semibold text-site-mint-ink">4 बाकी</span>
          </div>
          <div className={`${ASKED} max-w-[88%] px-3 py-2`}>₹400 से ₹500, कितने प्रतिशत बढ़ा?</div>
          <div className={`${SAID} bg-white px-3 py-2`}>संकेत: बढ़ोतरी ₹100 है। अब इसे ₹400 से तुलना करो।</div>
          <div className="grid grid-cols-2 gap-1.5 text-center font-semibold">
            {['20%', '25%', '80%', '100%'].map((v) => (
              <span key={v} className={`rounded-[10px] py-2 ${v === '25%' ? 'bg-site-mint font-bold text-site-mint-ink ring-2 ring-inset ring-site-mint-ink' : 'bg-white ring-1 ring-inset ring-site-rule'}`}>{v}</span>
            ))}
          </div>
          <div className={`${SAID} bg-white px-3 py-2 font-semibold text-site-mint-ink`}>सही! 100 ÷ 400 × 100 = 25%</div>
          <div className="mt-auto rounded-[14px] bg-white px-3 py-2.5 text-xs text-site-body">कुछ भी पूछें…</div>
        </div>
      </div>
      <Float className="left-4 top-[338px] sm:left-0" tone="text-site-saffron-deep" kicker={L('कमज़ोर टॉपिक', 'Weak topic')} title={L('गणित: प्रतिशत', 'Maths: Percentage')} note={L('3 दिन में री-टेस्ट', 'Re-test in 3 days')} />
      <Float className="bottom-[36px] right-4 sm:right-0 lg:bottom-[44px]" tone="text-site-mint-ink" kicker={L('आज का प्लान', 'Today’s plan')} title={L('4 में से 3 पूरे', '3 of 4 done')} note={L('पाठ · क्विज़ · रिवीज़न', 'Lesson · Quiz · Revision')} />
    </Picture>
  );
}
function Float({ className, tone, kicker, title, note }: { className: string; tone: string; kicker: string; title: string; note: string }) {
  return (
    <div className={`absolute flex flex-col gap-0.5 rounded-2xl bg-white px-3 py-2.5 text-site-ink shadow-float sm:px-3.5 sm:py-3 ${className}`}>
      <span className={`text-[11px] font-bold uppercase ${tone}`}>{kicker}</span>
      <span className="text-[13px] font-bold sm:text-sm">{title}</span>
      <span className="text-xs text-site-body">{note}</span>
    </div>
  );
}

export function PracticeCard({ hi }: { hi: boolean }) {
  const L = (h: string, e: string) => (hi ? h : e);
  const steps = [L('सीखें', 'Learn'), L('उदाहरण', 'Examples'), L('अभ्यास', 'Practice'), L('जाँच', 'Check')];
  return (
    <Picture
      label={L('नमूना अभ्यास प्रश्न, जवाब की जगह संकेत के साथ', 'Example practice question, with a hint instead of the answer')}
      className="flex flex-col gap-3.5 rounded-panel bg-white p-5 shadow-card sm:p-6"
    >
      <div className="flex gap-1.5 text-center text-[13px] font-semibold">
        {steps.map((s, i) => <span key={s} className={`min-w-0 flex-1 rounded-xl px-1 py-2.5 ${i === 2 ? 'bg-site-ink text-white' : 'bg-site-sky'}`}>{s}</span>)}
      </div>
      <div className="text-xs font-bold uppercase text-site-body">{L('प्रतिशत · 5 में से प्रश्न 2', 'Percentages · Question 2 of 5')}</div>
      <div className="text-lg font-bold leading-[1.45]">{L('20% छूट के बाद एक शर्ट ₹640 की है। छूट से पहले कीमत क्या थी?', 'A shirt costs ₹640 after a 20% discount. What was the price before?')}</div>
      <div className="rounded-[14px] bg-site-cream p-3.5 text-[15px] leading-[1.5]">
        <b>{L('संकेत:', 'Hint:')}</b> {L('20% छूट के बाद आप कीमत का 80% देते हैं। यानी 80% = ₹640। तो 1% कितना हुआ?', 'after 20% off you pay 80% of the price. So 80% is ₹640. What is 1%?')}
      </div>
      <span className="self-start rounded-full px-3.5 py-2.5 text-sm font-semibold ring-1 ring-inset ring-site-field">{L('एक और संकेत दें', 'Give me another hint')}</span>
    </Picture>
  );
}

export function DashboardCard({ hi }: { hi: boolean }) {
  const L = (h: string, e: string) => (hi ? h : e);
  const tiles: [string, string, string][] = [
    [L('छात्र', 'Students'), '248', 'bg-site-sky'],
    [L('जोखिम में', 'At risk'), '12', 'bg-site-cream [&>b]:text-site-saffron-deep'],
    [L('उपस्थिति', 'Attendance'), '91%', 'bg-site-mint [&>b]:text-site-mint-ink'],
  ];
  const bars: [string, string, string][] = [
    [L('SSC सुबह', 'SSC Morning'), 'w-[78%] bg-site-sky-ink', '78%'],
    [L('BPSC शाम', 'BPSC Evening'), 'w-[64%] bg-site-sky-ink', '64%'],
    [L('पुलिस SI', 'Police SI'), 'w-[52%] bg-site-saffron', '52%'],
    [L('बैंकिंग', 'Banking'), 'w-[71%] bg-site-sky-ink', '71%'],
  ];
  return (
    <Picture
      label={L('शैक्षणिक प्रमुख डैशबोर्ड, नमूना डेटा के साथ: छात्र, जोखिम वाले छात्र, उपस्थिति और बैच स्कोर', 'Academic Head dashboard with sample data: students, students at risk, attendance and batch scores')}
      className="flex flex-col gap-4 rounded-panel bg-white p-5 text-site-ink shadow-lift sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-display text-lg font-extrabold">{L('शैक्षणिक प्रमुख डैशबोर्ड', 'Academic Head dashboard')}</span>
        <span className="rounded-full bg-site-mist px-2.5 py-1 text-xs font-bold text-site-body">{L('नमूना डेटा', 'Sample data')}</span>
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        {tiles.map(([label, value, tone]) => (
          <div key={label} className={`flex flex-col rounded-[14px] p-3 ${tone}`}><span className="text-xs text-site-body">{label}</span><b className="text-2xl">{value}</b></div>
        ))}
      </div>
      <div className="flex flex-col gap-2 text-[13px]">
        <span className="font-bold">{L('इस हफ़्ते के बैच स्कोर', 'Batch scores this week')}</span>
        {bars.map(([name, bar, value]) => (
          <div key={name} className="flex items-center gap-2.5">
            <span className="w-[92px]">{name}</span>
            <span className="h-3 flex-1 rounded-md bg-site-rule"><span className={`block h-3 rounded-md ${bar}`} /></span>
            <span className="w-9 text-right font-bold">{value}</span>
          </div>
        ))}
      </div>
      <div className="rounded-[14px] bg-site-mist px-3.5 py-3 text-[13px] leading-[1.5]">
        <b>{L('AI सहायक:', 'AI assistant:')}</b> {L('12 छात्र लगातार 3 टेस्ट में नहीं आए। मैंने उनके बैच शिक्षक के देखने के लिए एक संदेश तैयार किया है।', '12 students missed 3 tests in a row. I’ve drafted a nudge for their batch teacher to review.')}
      </div>
    </Picture>
  );
}

/** The syllabus builder isn't built yet, so the picture says so. */
export function SyllabusChat({ hi, status }: { hi: boolean; status: Status }) {
  const L = (h: string, e: string) => (hi ? h : e);
  return (
    <div className="flex flex-col gap-3 rounded-panel bg-white p-5 text-sm leading-[1.5] text-site-ink shadow-lift sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-bold">
        {L('किसी भी परीक्षा का सिलेबस', 'Any exam, any syllabus')}
        <Badge status={status} hi={hi} />
      </div>
      <div className={`${ASKED} max-w-[85%] px-3.5 py-2.5`}>{L('मुझे SBI PO की तैयारी करनी है। सिलेबस दिखाओ और 4 महीने का प्लान बनाओ।', 'I’m preparing for SBI PO. Show me the syllabus and make me a 4-month plan.')}</div>
      <div className={`${SAID} flex flex-col gap-2 bg-site-mist p-3.5`}>
        <p>{L('यह रहा सिलेबस। जो नहीं चाहिए उसे हटाएँ, फिर सेव करें।', 'Here’s the syllabus. Untick anything you don’t need, then save it.')}</p>
        <span className="self-start rounded-lg bg-site-cream px-2 py-1 text-xs font-semibold text-site-saffron-deep">{L('AI ड्राफ़्ट: आधिकारिक सूचना से मिलाएँ', 'AI draft: check the official notice')}</span>
        <p><b>{L('प्रीलिम्स:', 'Prelims:')}</b> {L('अंग्रेज़ी, संख्यात्मक अभियोग्यता, रीज़निंग', 'English, Quantitative Aptitude, Reasoning')}</p>
        <p><b>{L('मेन्स:', 'Mains:')}</b> {L('रीज़निंग व कंप्यूटर, डेटा विश्लेषण, बैंकिंग जागरूकता, अंग्रेज़ी, वर्णनात्मक', 'Reasoning and Computer Aptitude, Data Analysis, Banking Awareness, English, Descriptive')}</p>
        <p className="text-site-body">{L('अगला: परीक्षा की तारीख और रोज़ के घंटे, फिर 16 हफ़्ते का प्लान।', 'Next: your exam date and hours a day, then a 16-week plan.')}</p>
      </div>
    </div>
  );
}

export function AppPhone({ hi }: { hi: boolean }) {
  const L = (h: string, e: string) => (hi ? h : e);
  const rows: [Parameters<typeof Icon>[0]['name'], string, string, string][] = [
    ['play', L('भारतीय संविधान', 'Indian Constitution'), L('पाठ 8 · 24 मिनट', 'Lesson 8 · 24 min'), 'bg-site-cream'],
    ['pencil', L('दैनिक क्विज़', 'Daily quiz'), L('10 प्रश्न', '10 questions'), 'bg-site-sky'],
    ['chart', L('कमज़ोर टॉपिक', 'Weak topic'), L('गणित: प्रतिशत', 'Maths: Percentage'), 'bg-site-mint'],
  ];
  return (
    <Picture label={L('नमूना: ऐप में आज का अध्ययन प्लान', 'Example: today’s study plan in the app')} className="mx-auto w-full max-w-[270px] rounded-[40px] bg-site-deep p-3 shadow-card">
      <div className="flex flex-col gap-2.5 rounded-[30px] bg-site-mist px-3.5 pb-7 pt-5 text-site-ink">
        <span className="font-display text-base font-extrabold">RajyaRank</span>
        <div className="rounded-2xl bg-site-ink p-3.5 text-white">
          <span className="text-xs text-site-soft">{L('साप्ताहिक प्रगति', 'Weekly progress')}</span>
          <div className="mt-2 h-2 rounded-full bg-site-line"><div className="h-2 w-[64%] rounded-full bg-site-saffron" /></div>
        </div>
        {rows.map(([icon, title, note, tint]) => (
          <div key={title} className="flex items-center gap-2.5 rounded-2xl bg-white p-2.5">
            <span className={`grid h-9 w-9 place-items-center rounded-xl ${tint}`}><Icon name={icon} size={18} /></span>
            <span className="flex flex-col"><b className="text-[13px]">{title}</b><span className="text-xs text-site-body">{note}</span></span>
          </div>
        ))}
      </div>
    </Picture>
  );
}
