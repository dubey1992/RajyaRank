'use client';
import { useEffect, useRef, useState } from 'react';
import { readAloud, stopReading } from '@/lib/speech';

/** "Read it to me" under a tutor's answer, in the device's own voice (OL-04). */
export function ReadAloud({ locale, text }: { locale: 'hi' | 'en'; text: string }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [on, setOn] = useState(false);
  const [missing, setMissing] = useState<'hi' | 'en' | null>(null);
  const reading = useRef(false);
  // Leaving the page, or starting a new chat, stops the voice.
  useEffect(() => () => { if (reading.current) stopReading(); }, []);

  async function press() {
    if (on) return stopReading();
    setMissing(null);
    setOn(true);
    reading.current = true;
    const result = await readAloud(text);
    reading.current = false;
    setOn(false);
    setMissing(result.missing ?? null);
  }

  return (
    <div className="max-w-[90%]">
      <button type="button" aria-pressed={on} onClick={() => void press()} className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-xs font-bold text-orange-600 hover:underline">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={on ? 'M6 6h12v12H6z' : 'M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11'} />
        </svg>
        {on ? L('रोकें', 'Stop') : L('सुनाएँ', 'Read it to me')}
      </button>
      {missing ? (
        <p role="status" className="px-2 pb-1 text-xs text-muted">
          {missing === 'hi'
            ? L('इस फ़ोन या कंप्यूटर में हिंदी आवाज़ नहीं है। सेटिंग में "टेक्स्ट-टू-स्पीच" में हिंदी जोड़ें, फिर कोशिश करें।', 'This phone or computer has no Hindi voice. Add Hindi under “Text-to-speech” in its settings, then try again.')
            : L('इस फ़ोन या कंप्यूटर में अंग्रेज़ी आवाज़ नहीं है। सेटिंग में "टेक्स्ट-टू-स्पीच" में अंग्रेज़ी जोड़ें, फिर कोशिश करें।', 'This phone or computer has no English voice. Add English under “Text-to-speech” in its settings, then try again.')}
        </p>
      ) : null}
    </div>
  );
}
