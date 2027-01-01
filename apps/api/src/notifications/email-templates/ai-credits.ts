import { AI_CREDIT_FEATURE_LABELS, creditMonthLabel, type AiCreditStatementDetails } from '@rajyarank/contracts';
import { escapeHtml, L, renderEmailLayout, type EmailLocale } from './layout';

const num = (n: number) => n.toLocaleString('en-IN');

export interface CreditAlertFacts {
  orgName: string;
  balance: number;
  percentUsed: number;
}

/** The in-app words; the email says the same. */
export function creditAlertText({ orgName, balance, percentUsed }: CreditAlertFacts, locale: EmailLocale) {
  if (balance <= 0) {
    return {
      title: L(locale, 'AI क्रेडिट खत्म हो गए हैं', 'AI credits are used up'),
      body: L(
        locale,
        `${orgName} के AI क्रेडिट खत्म हो गए हैं। नए क्रेडिट जुड़ने तक स्टाफ़ AI सहायक इस्तेमाल नहीं कर सकेगा, और छात्र अपने निजी प्लान की सीमा पर चलेंगे।`,
        `${orgName} has no AI credits left. Until more are added, staff can’t use the AI assistant, and students are on their own plan’s limit.`,
      ),
    };
  }
  return {
    title: L(locale, `${percentUsed}% AI क्रेडिट इस्तेमाल हो चुके हैं`, `${percentUsed}% of AI credits used`),
    body: L(
      locale,
      `${orgName} ने इस महीने के ${percentUsed}% AI क्रेडिट इस्तेमाल कर लिए हैं। ${num(balance)} क्रेडिट बचे हैं।`,
      `${orgName} has used ${percentUsed}% of the AI credits it had this month. Credits left: ${num(balance)}.`,
    ),
  };
}

export function creditAlertEmail(facts: CreditAlertFacts, locale: EmailLocale, pageUrl: string) {
  const { title, body } = creditAlertText(facts, locale);
  return {
    subject: `RajyaRank: ${title}`,
    html: renderEmailLayout({
      locale,
      heading: title,
      preheader: title,
      bodyHtml: `<p style="margin:0;">${escapeHtml(body)}</p>`,
      cta: { label: L(locale, 'AI क्रेडिट देखें', 'View AI credits'), href: pageUrl },
    }),
  };
}

/** One line for each person who used far more than they usually do (CL-03). */
export type UnusualUse = { name: string | null; credits: number; average: number }[];

const unusualLine = ({ name, credits, average }: UnusualUse[number], locale: EmailLocale) =>
  L(
    locale,
    `${name ?? 'बिना नाम'}: आज ${num(credits)} क्रेडिट। 14 दिन का रोज़ का औसत: ${num(average)}।`,
    `${name ?? 'No name'}: ${num(credits)} credits today. Daily average over 14 days: ${num(average)}.`,
  );

export function unusualUseText(people: UnusualUse, locale: EmailLocale) {
  return {
    title: L(locale, 'AI क्रेडिट का असामान्य इस्तेमाल', 'Unusual use of AI credits'),
    body: people.map((p) => unusualLine(p, locale)).join('\n'),
  };
}

export function unusualUseEmail(people: UnusualUse, locale: EmailLocale, pageUrl: string) {
  const { title } = unusualUseText(people, locale);
  const what = L(locale, 'AI क्रेडिट पेज पर आप किसी की मासिक सीमा तय कर सकते हैं या उनके लिए क्रेडिट बंद कर सकते हैं।', 'On the AI Credits page you can set a monthly limit or switch credits off for one person.');
  return {
    subject: `RajyaRank: ${title}`,
    html: renderEmailLayout({
      locale,
      heading: title,
      preheader: title,
      bodyHtml: `${people.map((p) => `<p style="margin:0 0 8px;">${escapeHtml(unusualLine(p, locale))}</p>`).join('')}<p style="margin:12px 0 0;">${what}</p>`,
      cta: { label: L(locale, 'AI क्रेडिट देखें', 'View AI credits'), href: pageUrl },
    }),
  };
}

export interface CreditStatementFacts {
  orgName: string;
  month: string;
  opening: number;
  granted: number;
  toppedUp: number;
  otherAdded: number;
  used: number;
  closing: number;
  details: AiCreditStatementDetails;
}

/** The lines of a statement, for the email and the PDF. */
export function creditStatementLines(s: CreditStatementFacts, locale: EmailLocale): { label: string; value: string; strong?: boolean }[] {
  return [
    { label: L(locale, 'महीने की शुरुआत में', 'At the start of the month'), value: num(s.opening) },
    { label: L(locale, 'मासिक क्रेडिट', 'Monthly credits'), value: `+${num(s.granted)}` },
    { label: L(locale, 'टॉप-अप', 'Top-ups'), value: `+${num(s.toppedUp)}` },
    ...(s.otherAdded ? [{ label: L(locale, 'अन्य जोड़े गए क्रेडिट', 'Other credits added'), value: `+${num(s.otherAdded)}` }] : []),
    { label: L(locale, 'इस्तेमाल', 'Used'), value: `−${num(s.used)}` },
    { label: L(locale, 'महीने के अंत में', 'At the end of the month'), value: num(s.closing), strong: true },
  ];
}

/** Where the credits went: one list by what for, one by batch. */
export function creditStatementUse({ details }: CreditStatementFacts, locale: EmailLocale) {
  return [
    { title: L(locale, 'किस काम में', 'Used for'), rows: details.byFeature.map((f) => ({ label: AI_CREDIT_FEATURE_LABELS[f.feature][locale], value: num(f.credits) })) },
    { title: L(locale, 'किस बैच में', 'Used by batch'), rows: details.byBatch.map((b) => ({ label: locale === 'hi' ? b.nameHi : b.nameEn, value: num(b.credits) })) },
  ].filter((part) => part.rows.length);
}

export function creditStatementText(s: CreditStatementFacts, locale: EmailLocale) {
  const month = creditMonthLabel(s.month, locale);
  return {
    title: L(locale, `${month} का AI क्रेडिट विवरण`, `AI credit statement for ${month}`),
    body: L(
      locale,
      `${s.orgName}: ${num(s.used)} क्रेडिट इस्तेमाल हुए, महीने के अंत में ${num(s.closing)} बचे। PDF AI क्रेडिट पेज पर है।`,
      `${s.orgName}: ${num(s.used)} credits used, ${num(s.closing)} left at the end of the month. The PDF is on the AI Credits page.`,
    ),
  };
}

export function creditStatementEmail(s: CreditStatementFacts, locale: EmailLocale, pageUrl: string) {
  const { title, body } = creditStatementText(s, locale);
  const table = (rows: { label: string; value: string; strong?: boolean }[]) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${rows
      .map(({ label, value, strong }) => `<tr style="border-top:1px solid #E2E8F0;${strong ? 'font-weight:800;' : ''}"><td style="padding:6px 0;">${escapeHtml(label)}</td><td align="right" style="padding:6px 0;white-space:nowrap;">${value}</td></tr>`)
      .join('')}</table>`;
  return {
    subject: `RajyaRank: ${title}`,
    html: renderEmailLayout({
      locale,
      heading: title,
      preheader: title,
      bodyHtml: `<p style="margin:0 0 12px;">${escapeHtml(body)}</p>${table(creditStatementLines(s, locale))}${creditStatementUse(s, locale)
        .map((part) => `<p style="margin:20px 0 6px;font-weight:800;color:#0B2F4F;">${part.title}</p>${table(part.rows)}`)
        .join('')}`,
      cta: { label: L(locale, 'PDF डाउनलोड करें', 'Download the PDF'), href: pageUrl },
    }),
  };
}

export interface TopUpLinkFacts {
  orgName: string;
  balance: number;
  titleHi: string;
  titleEn: string;
  credits: number;
  amountMinor: number;
  expiresAt: Date;
}

/** Auto top-up's payment link, in the app and by email. */
export function topUpLinkText(f: TopUpLinkFacts, locale: EmailLocale) {
  const price = `₹${num(f.amountMinor / 100)}`;
  return {
    title: L(locale, 'AI क्रेडिट टॉप-अप का लिंक तैयार है', 'Your AI credit top-up link is ready'),
    body: L(
      locale,
      `${f.orgName} के पास ${num(f.balance)} AI क्रेडिट बचे हैं। ऑटो टॉप-अप चालू है, इसलिए हमने ${f.titleHi} का भुगतान लिंक बनाया है: ${num(f.credits)} क्रेडिट, ${price}। जब तक आप भुगतान नहीं करते, कोई पैसा नहीं कटेगा।`,
      `${f.orgName} has ${num(f.balance)} AI credits left. Auto top-up is on, so we made a payment link for ${f.titleEn}: ${num(f.credits)} credits for ${price}. Nothing is charged unless you pay.`,
    ),
  };
}

export function topUpLinkEmail(f: TopUpLinkFacts, locale: EmailLocale, payUrl: string) {
  const { title, body } = topUpLinkText(f, locale);
  const until = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(f.expiresAt);
  return {
    subject: `RajyaRank: ${title}`,
    html: renderEmailLayout({
      locale,
      heading: title,
      preheader: title,
      bodyHtml: `<p style="margin:0 0 12px;">${escapeHtml(body)}</p><p style="margin:0;">${L(
        locale,
        `लिंक ${until} तक काम करेगा। Razorpay से भुगतान की पुष्टि होते ही क्रेडिट जुड़ जाएँगे। ऑटो टॉप-अप आप AI क्रेडिट पेज पर कभी भी बंद कर सकते हैं।`,
        `The link works until ${until}. Credits are added as soon as Razorpay confirms the payment. You can turn auto top-up off at any time on the AI Credits page.`,
      )}</p>`,
      cta: { label: L(locale, `₹${num(f.amountMinor / 100)} का भुगतान करें`, `Pay ₹${num(f.amountMinor / 100)}`), href: payUrl },
    }),
  };
}
