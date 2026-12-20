'use client';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartCard, SEMANTIC } from '@rajyarank/ui';
import type { AttendanceReportRow } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';

/** percentPresent is a status-coded magnitude (>=75% healthy, below needs
 *  attention) rather than a plain sequential measure, so bars are colored by
 *  the same threshold the "Under 75%" list below uses — good green / critical
 *  red, per the house status palette, with the percent value itself as a
 *  direct label so color never carries the meaning alone. */
function toneFor(pct: number): string {
  return pct >= 75 ? SEMANTIC.success : SEMANTIC.danger;
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-line bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-extrabold text-navy-900">{label}</div>
      <div>{payload[0]!.value}%</div>
    </div>
  );
}

export function AttendanceReportChart({ rows, locale }: { rows: AttendanceReportRow[]; locale: Locale }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const data = rows.map((r) => ({ name: r.studentName, percentPresent: r.percentPresent }));
  const height = Math.max(220, data.length * 32);

  return (
    <ChartCard title={L('छात्र-वार उपस्थिति %', 'Attendance % by student')} height={height}>
      {data.length === 0 ? (
        <p className="text-xs text-muted">{L('अभी कोई डेटा नहीं।', 'No data yet.')}</p>
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 32, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#dfe8ee" horizontal={false} />
            <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: '#607286' }} axisLine={false} tickLine={false} tickFormatter={(v: number) => `${v}%`} />
            <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 11, fill: '#102235' }} axisLine={false} tickLine={false} />
            <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
            <Bar dataKey="percentPresent" name={L('उपस्थिति', 'Attendance')} radius={[0, 4, 4, 0]} label={{ position: 'right', fontSize: 11, formatter: (v: number) => `${v}%` }}>
              {data.map((d, i) => (
                <Cell key={i} fill={toneFor(d.percentPresent)} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}
