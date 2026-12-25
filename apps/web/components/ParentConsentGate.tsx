'use client';
import { ParentConsentForm } from './ParentConsentForm';

/** Shown in place of the tutor until a parent of an under-18 student agrees. */
export function ParentConsentGate({ locale }: { locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  return (
    <div className="mx-auto max-w-md">
      <h1 className="mb-1 text-2xl font-black text-navy-950">{L('अपने माता-पिता से पुष्टि कराएँ', 'Ask your parent to confirm')}</h1>
      <p className="mb-6 text-sm text-muted">
        {L('आपकी उम्र 18 साल से कम है, इसलिए RajyaRank AI ट्यूटर से पहले माता-पिता की सहमति चाहिए। हम उन्हें ईमेल पर एक कोड भेजेंगे।', 'You’re under 18, so a parent needs to agree before you use RajyaRank AI Tutor. We’ll email them a code.')}
      </p>
      {/* A full reload, so the server reads the new consent. */}
      <ParentConsentForm locale={locale} onVerified={() => window.location.reload()} />
      <p className="mt-6 rounded-md bg-orange-50 p-3 text-xs text-ink">
        {L('परेशान हैं या किसी से बात करनी है? टेली-मानस को 14416 पर कॉल करें। यह मुफ़्त है और 24 घंटे खुला है।', 'Upset, or need to talk to someone? Call Tele-MANAS on 14416. It’s free and open 24 hours.')}
      </p>
    </div>
  );
}
