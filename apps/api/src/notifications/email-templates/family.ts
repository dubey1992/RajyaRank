import { L, escapeHtml, renderEmailLayout, type EmailLocale } from './layout';

const p = (text: string, last = false) => `<p style="margin:0${last ? '' : ' 0 12px'};">${text}</p>`;

/** After a Family plan is bought or given: where to add the other children (SS-03). */
export function familyPaidEmail(locale: EmailLocale, max: number, url: string) {
  const heading = L(locale, 'आपका परिवार प्लान', 'Your Family plan');
  const bodyHtml = [
    p(L(locale, 'आपका परिवार प्लान तैयार है।', 'Your Family plan is ready.')),
    p(L(locale, `इस प्लान पर ${max} बच्चे तक पढ़ सकते हैं। हर बच्चे का अपना खाता और अपनी सीमा होती है। "मेरा परिवार" पेज पर आप बच्चों को जोड़ और हटा सकते हैं।`, `Up to ${max} children can use this plan, each with their own account and limits. You add and remove children on the “My family” page.`)),
    p(L(locale, 'पेज खोलने के लिए हम इसी ईमेल पर एक कोड भेजेंगे। आपको खाता बनाने की ज़रूरत नहीं है।', 'To open the page, we’ll send a code to this email. You don’t need an account.'), true),
  ].join('');
  return { subject: L(locale, 'RajyaRank: अपना परिवार जोड़ें', 'RajyaRank: add your family'), html: renderEmailLayout({ locale, heading, bodyHtml, cta: { label: L(locale, 'मेरा परिवार', 'My family'), href: url }, preheader: heading }) };
}

export function familyCodeEmail(locale: EmailLocale, code: string, ttlMinutes: number) {
  const heading = L(locale, '"मेरा परिवार" पेज खोलें', 'Open your “My family” page');
  const bodyHtml = `
    ${p(L(locale, 'यह कोड उस पेज पर भरें जो आपने खोला है:', 'Enter this code on the page you opened:'))}
    <p style="margin:0 0 16px;text-align:center;"><span style="display:inline-block;padding:12px 20px;font-size:26px;font-weight:900;letter-spacing:6px;color:#0B2F4F;background:#F4F6F8;border-radius:8px;">${code}</span></p>
    <p style="margin:0;color:#64748B;">${L(locale, `यह कोड ${ttlMinutes} मिनट चलेगा। इसे किसी को न दें। अगर आपने यह नहीं माँगा, तो इस ईमेल को अनदेखा करें।`, `It works for ${ttlMinutes} minutes. Don’t share it. If you didn’t ask for it, ignore this email.`)}</p>
  `;
  return { subject: L(locale, 'RajyaRank: "मेरा परिवार" का कोड', 'RajyaRank: your “My family” code'), html: renderEmailLayout({ locale, heading, bodyHtml, preheader: heading }) };
}

/** A child asked to join. Only the parent can say yes. */
export function familyRequestEmail(locale: EmailLocale, firstName: string | null, url: string) {
  const child = firstName ? escapeHtml(firstName) : L(locale, 'एक छात्र', 'A student');
  const heading = L(locale, `${child} आपके परिवार प्लान से जुड़ना चाहते हैं`, `${child} asked to join your Family plan`);
  const bodyHtml = [
    p(L(locale, 'अगर यह आपका बच्चा है, तो "मेरा परिवार" पेज पर हाँ कहें। आपकी हाँ के बिना कोई नहीं जुड़ सकता।', 'If this is your child, say yes on the “My family” page. Nobody can join unless you do.')),
    p(L(locale, 'अगर आप इन्हें नहीं जानते, तो कुछ न करें।', 'If you don’t know them, do nothing.'), true),
  ].join('');
  return { subject: L(locale, 'RajyaRank: परिवार प्लान से जुड़ने का अनुरोध', 'RajyaRank: a request to join your Family plan'), html: renderEmailLayout({ locale, heading, bodyHtml, cta: { label: L(locale, 'मेरा परिवार', 'My family'), href: url }, preheader: heading }) };
}
