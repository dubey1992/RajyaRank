'use client';
import { useState } from 'react';
import { Button, Field, Alert, Toast } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import type { AtRiskFlag, AtRiskStudentView, MistakeType } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';

const RISK_TONE: Record<AtRiskStudentView['riskLevel'], string> = {
  HIGH: 'bg-[#fff1f2] text-danger',
  MEDIUM: 'bg-orange-100 text-orange-600',
  LOW: 'bg-teal-100 text-teal-600',
};

const FLAG_LABEL: Record<AtRiskFlag, { hi: string; en: string }> = {
  INACTIVE: { hi: 'निष्क्रिय', en: 'Inactive' },
  PLAN_BEHIND: { hi: 'योजना में पीछे', en: 'Behind plan' },
  SCORE_DECLINE: { hi: 'स्कोर में गिरावट', en: 'Score decline' },
  MISTAKE_CONCENTRATION: { hi: 'दोहराई जा रही ग़लती', en: 'Repeated mistake' },
  LOW_ATTENDANCE: { hi: 'कम उपस्थिति', en: 'Low attendance' },
};

const MISTAKE_LABEL: Record<MistakeType, { hi: string; en: string }> = {
  CONCEPT_GAP: { hi: 'कॉन्सेप्ट गैप', en: 'Concept gap' },
  MISREAD: { hi: 'गलत पढ़ाई', en: 'Misread' },
  SLOW_CALCULATION: { hi: 'धीमी गणना', en: 'Slow calculation' },
  GUESSING: { hi: 'अंदाज़ा', en: 'Guessing' },
};

export function AtRiskStudentsTable({ students, locale, aiDrafts = true }: { students: AtRiskStudentView[]; locale: Locale; aiDrafts?: boolean }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [messageFor, setMessageFor] = useState<AtRiskStudentView | null>(null);
  const [bodyHi, setBodyHi] = useState('');
  const [bodyEn, setBodyEn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [aiDrafting, setAiDrafting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Draft-only — the assistant never sends anything itself. It's fed exactly
  // the same signal facts already shown in this row (nothing it has to go
  // looking for), and the draft lands back in the editable fields above,
  // which still go through the human "Send" action.
  async function aiDraft() {
    if (!messageFor) return;
    setAiDrafting(true);
    setAiError(null);
    try {
      const flagsText = messageFor.flags.map((f) => (hi ? FLAG_LABEL[f].hi : FLAG_LABEL[f].en)).join(', ');
      const facts = [
        `Student: ${messageFor.name || messageFor.phone}`,
        `Risk level: ${messageFor.riskLevel}`,
        `Flags: ${flagsText}`,
        messageFor.inactiveDays != null ? `Inactive days: ${messageFor.inactiveDays}` : null,
        messageFor.planAdherencePercent != null ? `Study plan adherence: ${messageFor.planAdherencePercent}%` : null,
        messageFor.attendancePercent != null ? `Attendance: ${messageFor.attendancePercent}%` : null,
        messageFor.avgScorePriorPercent != null && messageFor.avgScoreRecentPercent != null
          ? `Score trend: ${messageFor.avgScorePriorPercent}% to ${messageFor.avgScoreRecentPercent}%`
          : null,
        messageFor.dominantMistakeType ? `Dominant mistake: ${messageFor.dominantMistakeType}` : null,
      ].filter(Boolean).join('; ');
      const prompt = `Draft a short, caring nudge message (2-3 sentences) to send this student, based on these facts: ${facts}. Reply in EXACTLY this format and nothing else:\nHI: <the message in Hindi>\nEN: <the same message in English>`;
      const res = await apiFetch<{ reply: string }>('/agent/chat', { method: 'POST', body: JSON.stringify({ message: prompt }) });
      const hiMatch = res.reply.match(/HI:\s*([\s\S]*?)(?:\nEN:|$)/i);
      const enMatch = res.reply.match(/EN:\s*([\s\S]*)/i);
      setBodyHi(hiMatch?.[1]?.trim() || res.reply.trim());
      setBodyEn(enMatch?.[1]?.trim() || res.reply.trim());
    } catch (e) {
      setAiError((e as ApiError).message);
    } finally {
      setAiDrafting(false);
    }
  }

  async function send() {
    if (!messageFor) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/analytics/at-risk-students/${messageFor.studentId}/message`, {
        method: 'POST',
        body: JSON.stringify({ bodyHi, bodyEn }),
      });
      setMessageFor(null);
      setBodyHi('');
      setBodyEn('');
      setToast(L('संदेश भेजा गया', 'Message sent'));
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  if (students.length === 0) {
    return (
      <p className="rounded-xl border border-line bg-white p-6 text-center text-sm text-muted">
        {L('अभी कोई छात्र जोखिम में चिह्नित नहीं है।', 'No students are currently flagged at risk.')}
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-white">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-line bg-surface-soft text-xs font-extrabold uppercase text-muted">
            <th className="px-4 py-3">{L('छात्र', 'Student')}</th>
            <th className="px-4 py-3">{L('जोखिम', 'Risk')}</th>
            <th className="px-4 py-3">{L('कारण', 'Flags')}</th>
            <th className="px-4 py-3">{L('निष्क्रिय दिन', 'Inactive days')}</th>
            <th className="px-4 py-3">{L('योजना पालन', 'Plan adherence')}</th>
            <th className="px-4 py-3">{L('उपस्थिति', 'Attendance')}</th>
            <th className="px-4 py-3">{L('स्कोर रुझान', 'Score trend')}</th>
            <th className="px-4 py-3">{L('प्रमुख ग़लती', 'Dominant mistake')}</th>
            <th className="px-4 py-3"></th>
          </tr>
        </thead>
        <tbody>
          {students.map((s) => (
            <tr key={s.studentId} className="border-b border-line last:border-0">
              <td className="px-4 py-3">
                <div className="font-extrabold text-navy-900">{s.name || s.phone}</div>
                <div className="text-xs text-muted">{s.phone}</div>
              </td>
              <td className="px-4 py-3">
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-black ${RISK_TONE[s.riskLevel]}`}>{s.riskLevel}</span>
              </td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-1.5">
                  {s.flags.map((f) => (
                    <span key={f} className="rounded-full bg-line px-2 py-0.5 text-[9.5px] font-bold text-ink">
                      {hi ? FLAG_LABEL[f].hi : FLAG_LABEL[f].en}
                    </span>
                  ))}
                </div>
              </td>
              <td className="px-4 py-3 text-xs">{s.inactiveDays}</td>
              <td className="px-4 py-3 text-xs">{s.planAdherencePercent != null ? `${s.planAdherencePercent}%` : '—'}</td>
              <td className="px-4 py-3 text-xs">{s.attendancePercent != null ? `${s.attendancePercent}%` : '—'}</td>
              <td className="px-4 py-3 text-xs">
                {s.avgScoreRecentPercent != null && s.avgScorePriorPercent != null
                  ? `${s.avgScorePriorPercent}% → ${s.avgScoreRecentPercent}%`
                  : '—'}
              </td>
              <td className="px-4 py-3 text-xs">
                {s.dominantMistakeType ? (hi ? MISTAKE_LABEL[s.dominantMistakeType].hi : MISTAKE_LABEL[s.dominantMistakeType].en) : '—'}
              </td>
              <td className="px-4 py-3 text-xs">
                <button
                  type="button"
                  onClick={() => { setMessageFor(s); setBodyHi(''); setBodyEn(''); setError(null); }}
                  className="rounded-md border border-line px-2.5 py-1 text-xs font-bold text-navy-900 hover:bg-surface-soft"
                >
                  {L('संदेश', 'Message')}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {messageFor ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" onClick={(e) => e.target === e.currentTarget && setMessageFor(null)}>
          <div className="w-full max-w-lg rounded-lg bg-white p-5 shadow-xl">
            <h3 className="mb-1 text-lg font-black text-navy-900">{L('संदेश भेजें', 'Send a message')}</h3>
            <p className="mb-3 text-xs text-muted">{messageFor.name || messageFor.phone}</p>
            {error ? <Alert tone="error">{error}</Alert> : null}
            {aiError ? <Alert tone="error">{aiError}</Alert> : null}
            {aiDrafts ? (
            <>
            <button
              type="button"
              onClick={() => void aiDraft()}
              disabled={aiDrafting}
              className="mb-3 rounded-md border border-orange-500 px-2.5 py-1.5 text-xs font-extrabold text-orange-600 hover:bg-orange-50 disabled:opacity-50"
            >
              {aiDrafting ? L('ड्राफ्ट तैयार हो रहा है…', 'Drafting…') : L('✨ AI से ड्राफ्ट कराएँ', '✨ AI draft')}
            </button>
            <p className="-mt-2 mb-3 text-[11px] text-muted">{L('आप इसे भेजते हैं — AI कभी भी छात्रों को खुद संदेश नहीं भेजता।', 'You send it. The assistant never messages students on its own.')}</p>
            </>
            ) : null}
            <div className="grid gap-3">
              <Field label={L('संदेश (हिंदी)', 'Message (Hindi)')} name="bodyHi" value={bodyHi} onChange={(e) => setBodyHi(e.target.value)} />
              <Field label={L('संदेश (English)', 'Message (English)')} name="bodyEn" value={bodyEn} onChange={(e) => setBodyEn(e.target.value)} />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setMessageFor(null)} className="min-h-[40px] px-4 text-sm">{L('रद्द करें', 'Cancel')}</Button>
              <Button onClick={() => void send()} loading={busy} disabled={!bodyHi.trim() || !bodyEn.trim()} className="min-h-[40px] px-4 text-sm">{L('भेजें', 'Send')}</Button>
            </div>
          </div>
        </div>
      ) : null}

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
