'use client';
import { useState } from 'react';
import type { ClassNoteView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';

function fmtDate(iso: string, locale: 'hi' | 'en') {
  return new Date(iso).toLocaleDateString(locale === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Student-facing read side of the teacher's "Add class note" action — one
 *  card per past session that actually has a topic/homework/file note,
 *  most recent first. The attached file (if any) is downloaded via a
 *  short-lived presigned URL fetched on click, never embedded directly. */
export function ClassNotesList({ notes, locale }: { notes: ClassNoteView[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  async function download(note: ClassNoteView) {
    setDownloadingId(note.sessionId);
    setDownloadError(null);
    try {
      const { url } = await apiFetch<{ url: string; expiresInSeconds: number }>(`/student/batches/${note.batchId}/class-notes/${note.sessionId}/file`);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      setDownloadError((e as ApiError).message ?? L('फ़ाइल नहीं खुल सकी।', 'Could not open the file.'));
    } finally {
      setDownloadingId(null);
    }
  }

  if (notes.length === 0) {
    return <p className="text-sm text-muted">{L('अभी कोई कक्षा नोट नहीं है।', 'No class notes yet.')}</p>;
  }

  return (
    <div className="grid gap-3">
      {downloadError ? <p className="text-xs font-bold text-danger">{downloadError}</p> : null}
      {notes.map((note) => {
        const topic = hi ? note.topicCoveredHi : note.topicCoveredEn;
        const homework = hi ? note.homeworkHi : note.homeworkEn;
        return (
          <div key={note.sessionId} className="rounded-lg border border-line bg-white p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-muted">{fmtDate(note.startsAt, locale)}</span>
              {note.subjectNameHi || note.subjectNameEn ? (
                <span className="rounded-full bg-surface-soft px-2 py-0.5 text-[9px] font-extrabold text-navy-900">
                  {hi ? note.subjectNameHi : note.subjectNameEn}
                </span>
              ) : null}
            </div>
            {topic ? (
              <p className="mt-1.5 text-sm">
                <span className="font-bold text-ink">{L('विषय: ', 'Topic: ')}</span>
                {topic}
              </p>
            ) : null}
            {homework ? (
              <p className="mt-1 text-sm">
                <span className="font-bold text-ink">{L('गृहकार्य: ', 'Homework: ')}</span>
                {homework}
              </p>
            ) : null}
            {note.noteFileId ? (
              <button
                type="button"
                onClick={() => void download(note)}
                disabled={downloadingId === note.sessionId}
                className="mt-2 text-xs font-extrabold text-orange-600 hover:underline disabled:opacity-60"
              >
                {downloadingId === note.sessionId
                  ? L('खोल रहे हैं…', 'Opening…')
                  : `${L('अनुलग्नक: ', 'Attachment: ')}${note.noteFileName ?? L('फ़ाइल', 'file')}`}
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
