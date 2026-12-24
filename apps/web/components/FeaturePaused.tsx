import Link from 'next/link';

/** Shown in place of a page whose feature a Super Admin has switched off. */
export function FeaturePaused({ locale, title, backHref, backLabel, savedWork = true }: { locale: 'hi' | 'en'; title: string; savedWork?: boolean; backHref: string; backLabel: string }) {
  const hi = locale === 'hi';
  return (
    <div className="mx-auto max-w-md rounded-[18px] border border-line bg-white p-8 text-center">
      <h1 className="text-xl font-black text-navy-950">{hi ? `${title} अभी रुका हुआ है` : `${title} is paused right now`}</h1>
      <p className="mt-2 text-sm text-muted">
        {hi ? 'हम इसे थोड़ी देर में फिर चालू करेंगे।' : 'We’ll switch it back on soon.'}{savedWork ? (hi ? ' आपका पुराना काम सुरक्षित है।' : ' Your earlier work is safe.') : null}
      </p>
      <Link href={backHref} className="mt-5 inline-block rounded-lg bg-orange-500 px-5 py-2.5 text-sm font-black text-white">{backLabel}</Link>
    </div>
  );
}
