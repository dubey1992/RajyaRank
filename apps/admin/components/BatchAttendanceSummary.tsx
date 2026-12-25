'use client';
import Link from 'next/link';

/** Attendance tab (BatchDetail) — deliberately light: just links out to the
 *  dedicated attendance screens (Today / Register / Report), which are a
 *  separate piece of this feature. Not the register/report/mark UI itself. */
export function BatchAttendanceSummary({ batchId, locale }: { batchId: string; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const links = [
    { href: `/${locale}/admin/attendance/today?batchId=${batchId}`, label: L('आज की उपस्थिति', "Today's attendance") },
    { href: `/${locale}/admin/batches/${batchId}/attendance/register`, label: L('उपस्थिति रजिस्टर', 'Attendance register') },
    { href: `/${locale}/admin/batches/${batchId}/attendance/report`, label: L('उपस्थिति रिपोर्ट', 'Attendance report') },
    { href: `/${locale}/admin/batches/${batchId}/tutor-insights`, label: L('RajyaRank AI ट्यूटर उपयोग (साप्ताहिक)', 'RajyaRank AI Tutor use (weekly)') },
  ];
  return (
    <div className="grid gap-2">
      <p className="mb-1 text-sm text-muted">
        {L('रोल कॉल लेने, साप्ताहिक रजिस्टर देखने या रिपोर्ट खोलने के लिए नीचे चुनें।', 'Pick one below to take roll call, view the weekly register, or open the report.')}
      </p>
      {links.map((l) => (
        <Link key={l.href} href={l.href} className="rounded-md border border-line bg-white px-4 py-3 text-sm font-bold text-navy-900 hover:border-orange-500">
          {l.label} →
        </Link>
      ))}
    </div>
  );
}
