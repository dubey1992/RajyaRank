import Link from 'next/link';

/** What a student with no institute sees on a tests link. */
export function InstituteTestsOnly({ locale }: { locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  return (
    <div className="mx-auto max-w-2xl rounded-[20px] border border-line bg-white p-8 text-center">
      <p className="text-base font-black text-navy-950">{L('टेस्ट आपके संस्थान से मिलते हैं। उन्हें देने के लिए किसी संस्थान से जुड़ें।', 'Tests come from your institute. Join one to take them.')}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2.5">
        <Link href={`/${locale}/dashboard`} className="inline-flex min-h-[44px] items-center rounded-xl bg-orange-500 px-5 text-sm font-black text-white">{L('डैशबोर्ड पर जाएँ', 'Go to your dashboard')}</Link>
        <Link href={`/${locale}/my-quizzes`} className="inline-flex min-h-[44px] items-center rounded-xl border border-line px-5 text-sm font-extrabold text-navy-900">{L('मेरे प्रैक्टिस टेस्ट', 'My Practice Tests')}</Link>
      </div>
    </div>
  );
}
