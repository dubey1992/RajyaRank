import { renderEmailLayout, L, type EmailLocale } from './layout';

export function otpCodeEmail(locale: EmailLocale, code: string, ttlMinutes: number) {
  const heading = L(locale, 'आपका सत्यापन कोड', 'Your verification code');
  const subject = L(locale, 'आपका RajyaRank सत्यापन कोड', 'Your RajyaRank verification code');
  const bodyHtml = `
    <p style="margin:0 0 16px;">${L(locale, 'अपना ईमेल सत्यापित करने के लिए यह कोड दर्ज करें:', 'Enter this code to verify your email:')}</p>
    <p style="margin:0 0 16px;text-align:center;"><span style="display:inline-block;padding:12px 20px;font-size:26px;font-weight:900;letter-spacing:6px;color:#0B2F4F;background:#F4F6F8;border-radius:8px;">${code}</span></p>
    <p style="margin:0;color:#64748B;">${L(locale, `यह कोड ${ttlMinutes} मिनट में समाप्त हो जाएगा।`, `This code expires in ${ttlMinutes} minutes.`)}</p>
  `;
  const html = renderEmailLayout({ locale, heading, bodyHtml, preheader: heading });
  return { subject, html };
}

/** Goes to an address nobody has proved yet, so it never names the child. */
export function parentConsentEmail(locale: EmailLocale, code: string, ttlMinutes: number, opts: { signIn?: boolean; /** A page where the parent can agree themselves. */ url?: string; /** They are on that page now. */ onPage?: boolean } = {}) {
  const heading = L(locale, 'आपके बच्चे को आपकी सहमति चाहिए', 'Your child needs your consent');
  const subject = L(locale, 'RajyaRank: अभिभावक की सहमति का कोड', 'RajyaRank: parent consent code');
  const points = [
    L(locale, 'RajyaRank आपके बच्चे की उम्र, कक्षा और पढ़ाई की प्रगति सहेजेगा।', 'RajyaRank will store your child’s age, class and study progress.'),
    L(locale, 'आपका बच्चा RajyaRank AI ट्यूटर से पढ़ाई के सवाल पूछ सकेगा। AI से गलती हो सकती है, इसलिए ज़रूरी बातें जाँच लें।', 'Your child can ask RajyaRank AI Tutor study questions. AI can make mistakes, so check anything important.'),
    L(locale, 'हम हर हफ़्ते पढ़ाई का सारांश इस ईमेल पर भेज सकते हैं।', 'We may send a weekly study summary to this email.'),
    ...(opts.signIn ? [L(locale, 'आपके बच्चे का खाता इसी ईमेल से खुलेगा। हर बार साइन इन का कोड यहीं आएगा।', 'Your child’s account will use this email. Each sign-in code comes here.')] : []),
  ];
  const bodyHtml = `
    <p style="margin:0 0 12px;">${
      opts.onPage
        ? L(locale, 'यह कोड उस पेज पर भरें जो आपने खोला है। इसका मतलब है कि आप सहमत हैं:', 'Enter this code on the page you opened. By doing so, you agree that:')
        : opts.url
          ? L(locale, '18 साल से कम उम्र के एक छात्र ने आपको अपना अभिभावक बताया है। नीचे का पेज खोलकर यह कोड भरें, या कोड बच्चे को दें। इसका मतलब है कि आप सहमत हैं:', 'A student under 18 named you as their parent or guardian. Open the page below and enter this code, or give them the code. By doing either, you agree that:')
          : L(locale, '18 साल से कम उम्र के एक छात्र ने आपको अपना अभिभावक बताया है। यह कोड देने का मतलब है कि आप सहमत हैं:', 'A student under 18 named you as their parent or guardian. By sharing this code with them, you agree that:')
    }</p>
    <ul style="margin:0 0 16px;padding-left:20px;">${points.map((p) => `<li style="margin:0 0 6px;">${p}</li>`).join('')}</ul>
    <p style="margin:0 0 16px;text-align:center;"><span style="display:inline-block;padding:12px 20px;font-size:26px;font-weight:900;letter-spacing:6px;color:#0B2F4F;background:#F4F6F8;border-radius:8px;">${code}</span></p>
    <p style="margin:0 0 12px;color:#64748B;">${L(locale, `यह कोड ${ttlMinutes} मिनट में समाप्त हो जाएगा।`, `This code expires in ${ttlMinutes} minutes.`)}</p>
    <p style="margin:0;color:#64748B;">${L(locale, 'अगर आप इस छात्र को नहीं जानते या सहमत नहीं हैं, तो कोड किसी को न दें। सहमति वापस लेने के लिए rajyarank.com के संपर्क पेज से हमें लिखें।', 'If you don’t know this student or don’t agree, don’t share the code. To withdraw consent later, write to us from the Contact page on rajyarank.com.')}</p>
  `;
  const cta = opts.url ? { label: L(locale, 'पेज खोलें', 'Open the page'), href: opts.url } : undefined;
  const html = renderEmailLayout({ locale, heading, bodyHtml, cta, preheader: heading });
  return { subject, html };
}

/** After a parent agrees: what they can see, and how to change their mind. */
export function parentAgreedEmail(locale: EmailLocale, progressUrl: string, chats: boolean) {
  const heading = L(locale, 'आपने सहमति दे दी है', 'You’ve given your consent');
  const subject = L(locale, 'RajyaRank: आपकी सहमति दर्ज हो गई', 'RajyaRank: your consent is saved');
  const sees = chats
    ? L(locale, 'आप कभी भी देख सकते हैं कि आपके बच्चे ने कौन से टॉपिक पढ़े, कितना समय लगाया, कितने सवाल पूछे, और ट्यूटर से क्या बात की।', 'You can see your child’s topics, time spent, number of questions and chats with the tutor whenever you like.')
    : L(locale, 'आप कभी भी देख सकते हैं कि आपके बच्चे ने कौन से टॉपिक पढ़े, कितना समय लगाया और कितने सवाल पूछे। ट्यूटर से उनकी बातचीत नहीं दिखेगी।', 'You can see your child’s topics, time spent and number of questions whenever you like. You won’t see their chats with the tutor.');
  const bodyHtml = `
    <p style="margin:0 0 12px;">${L(locale, 'धन्यवाद। आपका बच्चा अब RajyaRank AI ट्यूटर इस्तेमाल कर सकता है।', 'Thank you. Your child can now use RajyaRank AI Tutor.')}</p>
    <p style="margin:0 0 12px;">${sees} ${L(locale, 'हर बार हम इसी ईमेल पर एक कोड भेजेंगे।', 'Each time, we’ll send a code to this email.')}</p>
    <p style="margin:0;color:#64748B;">${L(locale, 'सहमति वापस लेने के लिए, या यह आपने नहीं किया हो तो, rajyarank.com के संपर्क पेज से हमें लिखें।', 'To withdraw consent, or if this wasn’t you, write to us from the Contact page on rajyarank.com.')}</p>
  `;
  return { subject, html: renderEmailLayout({ locale, heading, bodyHtml, cta: { label: L(locale, 'प्रगति देखें', 'See progress'), href: progressUrl }, preheader: heading }) };
}

export function parentProgressCodeEmail(locale: EmailLocale, code: string, ttlMinutes: number) {
  const heading = L(locale, 'अपने बच्चे की प्रगति देखें', 'See your child’s progress');
  const subject = L(locale, 'RajyaRank: प्रगति देखने का कोड', 'RajyaRank: your code to see progress');
  const bodyHtml = `
    <p style="margin:0 0 16px;">${L(locale, 'यह कोड उस पेज पर भरें जो आपने खोला है:', 'Enter this code on the page you opened:')}</p>
    <p style="margin:0 0 16px;text-align:center;"><span style="display:inline-block;padding:12px 20px;font-size:26px;font-weight:900;letter-spacing:6px;color:#0B2F4F;background:#F4F6F8;border-radius:8px;">${code}</span></p>
    <p style="margin:0;color:#64748B;">${L(locale, `यह कोड ${ttlMinutes} मिनट चलेगा। इसे किसी को न दें। अगर आपने यह नहीं माँगा, तो इस ईमेल को अनदेखा करें।`, `It works for ${ttlMinutes} minutes. Don’t share it. If you didn’t ask for it, ignore this email.`)}</p>
  `;
  return { subject, html: renderEmailLayout({ locale, heading, bodyHtml, preheader: heading }) };
}

export function studentAccountStatusChangedEmail(locale: EmailLocale, status: 'SUSPENDED' | 'ACTIVE') {
  const suspended = status === 'SUSPENDED';
  const heading = suspended ? L(locale, 'आपका खाता निलंबित कर दिया गया है', 'Your account has been suspended') : L(locale, 'आपका खाता पुनः सक्रिय कर दिया गया है', 'Your account has been reactivated');
  const subject = suspended ? L(locale, 'RajyaRank खाता निलंबित', 'Your RajyaRank account was suspended') : L(locale, 'RajyaRank खाता पुनः सक्रिय', 'Your RajyaRank account was reactivated');
  const bodyHtml = suspended
    ? `<p style="margin:0;">${L(locale, 'आपके संस्थान ने आपका खाता निलंबित कर दिया है और आपके सक्रिय सत्र समाप्त कर दिए गए हैं। अधिक जानकारी के लिए अपने संस्थान से संपर्क करें।', 'Your institution has suspended your account and signed out all of your active sessions. Contact your institution for details.')}</p>`
    : `<p style="margin:0;">${L(locale, 'आपका खाता पुनः सक्रिय कर दिया गया है — आप अब सामान्य रूप से लॉगिन कर सकते हैं।', 'Your account has been reactivated — you can now sign in as usual.')}</p>`;
  const html = renderEmailLayout({ locale, heading, bodyHtml, preheader: heading });
  return { subject, html };
}

export function studentForcedPasswordResetEmail(locale: EmailLocale, forgotPasswordUrl: string) {
  const heading = L(locale, 'पासवर्ड रीसेट आवश्यक', 'Password reset required');
  const subject = L(locale, 'RajyaRank पासवर्ड रीसेट आवश्यक', 'RajyaRank password reset required');
  const bodyHtml = `
    <p style="margin:0;">${L(locale, 'आपके संस्थान ने आपको अपना पासवर्ड रीसेट करने की आवश्यकता बताई है। जारी रखने के लिए "पासवर्ड भूल गए" का उपयोग करें।', 'Your institution has required you to reset your password. Use “Forgot password?” to continue.')}</p>
    <p style="margin:16px 0 0;color:#64748B;">${L(locale, 'आपके सभी सक्रिय सत्र समाप्त कर दिए गए हैं।', 'All of your active sessions have been signed out.')}</p>
  `;
  const html = renderEmailLayout({ locale, heading, bodyHtml, cta: { label: L(locale, 'पासवर्ड रीसेट करें', 'Reset password'), href: forgotPasswordUrl }, preheader: heading });
  return { subject, html };
}

export function passwordChangedEmail(locale: EmailLocale) {
  const heading = L(locale, 'आपका पासवर्ड बदल दिया गया है', 'Your password was changed');
  const subject = L(locale, 'RajyaRank पासवर्ड बदला गया', 'Your RajyaRank password was changed');
  const bodyHtml = `
    <p style="margin:0 0 12px;">${L(locale, 'आपके RajyaRank खाते का पासवर्ड सफलतापूर्वक बदल दिया गया है। आपके सभी सक्रिय सत्र समाप्त कर दिए गए हैं।', 'Your RajyaRank account password was changed successfully. All of your active sessions have been signed out.')}</p>
    <p style="margin:0;color:#64748B;">${L(locale, 'अगर यह आपने नहीं किया, तो तुरंत हमसे संपर्क करें।', 'If this wasn’t you, contact us immediately.')}</p>
  `;
  const html = renderEmailLayout({ locale, heading, bodyHtml, preheader: heading });
  return { subject, html };
}
