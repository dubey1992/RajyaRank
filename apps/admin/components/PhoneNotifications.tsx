'use client';
import { useEffect, useState } from 'react';
import { Button } from '@rajyarank/ui';
import type { Locale } from '@/lib/i18n';
import { pushState, sendTestPush, turnOffPush, turnOnPush, type PushState } from '@/lib/push';

const TEXT: Record<PushState, { hi: string; en: string }> = {
  on: { hi: 'इस फ़ोन पर सूचना चालू है।', en: 'Notifications are on for this phone.' },
  off: { hi: 'नया छात्र साइन अप करे तो इस फ़ोन पर तुरंत पता चलेगा।', en: 'This phone will tell you as soon as a new student signs up.' },
  blocked: { hi: 'इस ब्राउज़र में सूचनाएँ ब्लॉक हैं। ब्राउज़र की साइट सेटिंग में इस साइट की सूचनाएँ चालू करें, फिर यह पेज दोबारा खोलें।', en: 'Notifications are blocked in this browser. Allow them for this site in the browser’s site settings, then open this page again.' },
  addToHomeScreen: { hi: 'iPhone पर सूचना के लिए पहले इस साइट को होम स्क्रीन पर जोड़ें: Share दबाएँ, फिर Add to Home Screen चुनें। उसके बाद होम स्क्रीन से RR Admin खोलें, साइन इन करें और यहीं सूचना चालू करें।', en: 'To get notifications on an iPhone, first add this site to your Home Screen: tap Share, then Add to Home Screen. Then open RR Admin from there, sign in and turn notifications on here.' },
  unsupported: { hi: 'यह ब्राउज़र सूचनाएँ नहीं दिखा सकता। Chrome में खोलें। ईमेल फिर भी आएगा।', en: 'This browser can’t show notifications. Open the page in Chrome. You will still get an email.' },
  notSetUp: { hi: 'फ़ोन की सूचनाएँ सर्वर पर अभी सेट नहीं हैं। ईमेल फिर भी आएगा।', en: 'Phone notifications aren’t set up on the server yet. You will still get an email.' },
  failed: { hi: 'सूचना की सेटिंग सेव नहीं हुई। इंटरनेट देखकर फिर कोशिश करें।', en: 'The notification setting wasn’t saved. Check your internet and try again.' },
};

export function PhoneNotifications({ locale }: { locale: Locale }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState<'switch' | 'test' | null>(null);
  const [sent, setSent] = useState<boolean | null>(null);

  useEffect(() => {
    let here = true;
    void pushState().then((s) => { if (here) setState(s); });
    return () => { here = false; };
  }, []);

  async function change(to: () => Promise<PushState>) {
    setBusy('switch');
    setSent(null);
    setState(await to());
    setBusy(null);
  }
  async function test() {
    setBusy('test');
    setSent(await sendTestPush());
    setBusy(null);
  }

  return (
    <section aria-label={L('फ़ोन पर सूचना', 'Phone notifications')} className="mb-4 rounded-lg border border-line bg-white p-4 text-sm text-ink">
      <p role="status">{state ? TEXT[state][locale] : L('देख रहे हैं…', 'Checking…')}</p>
      {state === 'off' || state === 'failed' ? (
        <Button variant="secondary" className="mt-3 text-sm" loading={busy === 'switch'} onClick={() => void change(turnOnPush)}>{L('इस फ़ोन पर सूचना चालू करें', 'Turn on notifications on this phone')}</Button>
      ) : null}
      {state === 'on' ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" className="text-sm" loading={busy === 'test'} disabled={!!busy} onClick={() => void test()}>{L('टेस्ट सूचना भेजें', 'Send a test')}</Button>
          <Button variant="outline" className="text-sm" loading={busy === 'switch'} disabled={!!busy} onClick={() => void change(turnOffPush)}>{L('सूचना बंद करें', 'Turn off')}</Button>
        </div>
      ) : null}
      {sent !== null ? <p role="status" className="mt-2">{sent ? L('टेस्ट भेज दिया। कुछ सेकंड में इस फ़ोन पर दिखेगा।', 'Test sent. It should appear on this phone in a few seconds.') : L('टेस्ट नहीं गया। सूचना बंद करके फिर चालू करें।', 'The test didn’t go. Turn notifications off and on again.')}</p> : null}
    </section>
  );
}
