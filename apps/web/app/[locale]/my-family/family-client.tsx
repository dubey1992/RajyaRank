'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Alert, Button, ConfirmDialog, Field } from '@rajyarank/ui';
import { FAMILY_PLACE_DAYS, type FamilyMemberView, type FamilyNewCode, type FamilyOpened, type FamilyPageView, type FamilyView } from '@rajyarank/contracts';
import { parentCard as card } from '@/components/ParentPage';
import { apiFetch, type ApiError } from '@/lib/api';
import { codeErrorText } from '@/lib/parent-consent';
import { RENEWING_KEY, familyQuestions, planDate } from '@/lib/plans';

const post = <T,>(path: string, body: object) => apiFetch<T>(`/my-family/${path}`, { method: 'POST', body: JSON.stringify(body) });
const quiet = 'min-h-[44px] rounded-lg border border-line bg-white px-4 text-sm font-extrabold text-navy-900 hover:bg-surface-soft disabled:opacity-50';
const link = 'inline-flex min-h-[44px] items-center text-sm font-bold text-orange-600 hover:underline';

/** What opens is kept only on this screen: a reload asks for a new code, so the
 *  next person on a shared phone can't change the family. */
export default function FamilyClient({ locale }: { locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [session, setSession] = useState('');
  const [page, setPage] = useState<FamilyPageView | null>(null);
  const [childCode, setChildCode] = useState<(FamilyNewCode & { familyId: string }) | null>(null);
  const [removing, setRemoving] = useState<{ familyId: string; child: FamilyMemberView } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      if (page && (e as ApiError).code === 'AUTH_OTP_EXPIRED') {
        setPage(null);
        setSentTo(null);
        setChildCode(null);
        setError(L('सुरक्षा के लिए यह पेज 30 मिनट बाद बंद हो जाता है। नया कोड भेजें।', 'To keep your family safe, this page closes after 30 minutes. Send a new code.'));
      } else setError(codeErrorText(e, hi));
    } finally {
      setBusy(false);
    }
  }
  const send = (to: string) => run(async () => { await post('code', { email: to, locale }); setSentTo(to); setCode(''); });
  const open = () => run(async () => { const { session: s, ...opened } = await post<FamilyOpened>('open', { email: sentTo, code, locale }); setSession(s); setPage(opened); });
  const change = (path: string, body: object = {}) => run(async () => setPage(await post<FamilyPageView>(path, { session, ...body })));
  const newCode = (familyId: string) => run(async () => {
    setChildCode({ ...(await post<FamilyNewCode>('new-code', { session, familyId })), familyId });
    setPage(await post<FamilyPageView>('view', { session }));
  });
  const renew = (familyId: string) => run(async () => {
    const { token } = await post<{ token: string }>('renew', { session, familyId });
    sessionStorage.setItem(RENEWING_KEY, token);
    window.location.assign(`/${locale}/pay#${token}`);
  });

  if (page) {
    const room = page.families.find((f) => f.placesLeft > 0);
    return (
      <>
        <h1 className="mb-1 text-2xl font-black text-navy-950">{L('मेरा परिवार', 'My family')}</h1>
        <p className="mb-4 text-sm text-muted">{L('पेज बंद करने पर दोबारा खोलने के लिए नया कोड लगेगा।', 'If you close this page, you’ll need a new code to open it again.')}</p>
        {error ? <div className="mb-4"><Alert tone="error">{error}</Alert></div> : null}
        <div className="grid gap-4">
          {page.requests.length ? (
            <section aria-labelledby="asked" className={card}>
              <h2 id="asked" className="text-lg font-black text-navy-950">{L('जुड़ना चाहते हैं', 'Asking to join')}</h2>
              <p className="mt-1 text-sm text-muted">{room ? L('सिर्फ़ अपने बच्चे को हाँ कहें।', 'Say yes only to your own child.') : L('अभी प्लान पर जगह नहीं है, इसलिए किसी को जोड़ा नहीं जा सकता।', 'There’s no place on the plan now, so nobody can be added.')}</p>
              <ul className="mt-3 divide-y divide-line">
                {page.requests.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span className="min-w-0 text-sm font-bold text-navy-950">{r.firstName ?? L('एक छात्र', 'A student')} <span className="font-normal text-muted">{planDate(r.askedAt, hi)}</span></span>
                    <span className="flex gap-2">
                      {room ? <Button type="button" disabled={busy} onClick={() => void change('approve', { familyId: room.id, requestId: r.id })}>{L('हाँ, जोड़ें', 'Yes, add')}</Button> : null}
                      <button type="button" disabled={busy} onClick={() => void change('decline', { requestId: r.id })} className={quiet}>{L('नहीं', 'No')}</button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {page.families.map((f) => (
            <Family
              key={f.id} family={f} locale={locale} busy={busy} code={childCode?.familyId === f.id && f.codeUntil ? childCode : null}
              onCode={() => void newCode(f.id)} onRemove={(child) => setRemoving({ familyId: f.id, child })} onRenew={() => void renew(f.id)} onRefresh={() => void change('view')}
            />
          ))}
        </div>
        {page.families.length ? null : <p className={card}>{L('अभी इस ईमेल पर कोई परिवार प्लान नहीं है।', 'There’s no Family plan on this email right now.')}</p>}
        <ConfirmDialog
          open={removing !== null}
          title={L(`${removing?.child.firstName ?? 'इस बच्चे'} को हटाएँ?`, `Remove ${removing?.child.firstName ?? 'this child'}?`)}
          message={L(`यह प्लान उनके लिए आज ही बंद हो जाएगा। उनका पुराना काम सुरक्षित रहेगा। उनकी जगह ${FAMILY_PLACE_DAYS} दिन तक किसी और को नहीं दी जा सकती।`, `This plan stops for them today. Their earlier work stays safe. Nobody can take their place for ${FAMILY_PLACE_DAYS} days.`)}
          confirmLabel={L('हटाएँ', 'Remove')}
          cancelLabel={L('रहने दें', 'Keep them')}
          onCancel={() => setRemoving(null)}
          onConfirm={() => { const r = removing!; setRemoving(null); void change('remove', { familyId: r.familyId, memberId: r.child.memberId }); }}
        />
      </>
    );
  }
  return (
    <div className={`${card} mx-auto max-w-md`}>
      <h1 className="text-xl font-black text-navy-950">{L('मेरा परिवार', 'My family')}</h1>
      <p className="mb-4 mt-2 text-sm text-muted">{L('परिवार प्लान के बच्चों को यहाँ जोड़ें या हटाएँ। वह ईमेल भरें जिस पर हमने आपको इस पेज का लिंक भेजा था।', 'Add or remove the children on your Family plan. Enter the email where we sent you the link to this page.')}</p>
      {error ? <div className="mb-4"><Alert tone="error">{error}</Alert></div> : null}
      {sentTo ? (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void open(); }}>
          <p className="mb-3 break-words text-sm text-ink">{L(`अगर ${sentTo} पर कोई परिवार प्लान है, तो कोड वहाँ पहुँच रहा है। यह 15 मिनट चलेगा।`, `If ${sentTo} has a Family plan, a code is on its way there. It works for 15 minutes.`)}</p>
          <Field label={L('ईमेल में आया कोड', 'Code from the email')} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <Button type="submit" loading={busy} disabled={busy || code.length < 4} className="w-full">{L('मेरा परिवार खोलें', 'Open my family')}</Button>
          <button type="button" disabled={busy} onClick={() => { setError(null); setSentTo(null); }} className={`${link} mt-2 w-full justify-center`}>{L('ईमेल बदलें या नया कोड भेजें', 'Change the email or send a new code')}</button>
        </form>
      ) : (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void send(email.trim().toLowerCase()); }}>
          <Field label={L('आपका ईमेल', 'Your email')} name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" loading={busy} disabled={busy || !email.includes('@')} className="w-full">{L('मुझे कोड भेजें', 'Send me a code')}</Button>
        </form>
      )}
    </div>
  );
}

function Family({ family: f, locale, busy, code, onCode, onRemove, onRenew, onRefresh }: {
  family: FamilyView; locale: 'hi' | 'en'; busy: boolean; code: FamilyNewCode | null;
  onCode: () => void; onRemove: (child: FamilyMemberView) => void; onRenew: () => void; onRefresh: () => void;
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const date = (iso: string | null) => (iso ? planDate(iso, hi) : '');
  const name = hi ? f.planNameHi : f.planNameEn;
  const [copied, setCopied] = useState(false);
  const running = f.state === 'ACTIVE' || f.state === 'WAITING';
  const status = f.state === 'WAITING' ? L(`भुगतान हो चुका है। ${date(f.startsAt)} को शुरू होगा, जब पहले बच्चे का मौजूदा प्लान खत्म होगा। ${date(f.endsAt)} तक चलेगा।`, `Paid for. It starts on ${date(f.startsAt)}, when the first child’s current plan ends, and runs until ${date(f.endsAt)}.`)
    : f.state === 'ACTIVE' ? (f.autopay ? L(`${date(f.endsAt)} को सभी के लिए अपने आप बढ़ेगा।`, `Renews by itself for everyone on ${date(f.endsAt)}.`) : L(`सभी बच्चों के लिए ${date(f.endsAt)} तक। अपने आप कोई पैसा नहीं कटेगा।`, `Until ${date(f.endsAt)} for every child. Nothing is charged by itself.`))
    : f.state === 'GRACE' ? L(`${date(f.endsAt)} को खत्म हो गया। सभी बच्चों के लिए 3 दिन और खुला है।`, `Ended on ${date(f.endsAt)}. It stays open for every child for 3 more days.`)
    : L(`${date(f.endsAt)} को खत्म हो गया।`, `Ended on ${date(f.endsAt)}.`);
  const shown = code ? `${code.code.slice(0, 4)}-${code.code.slice(4)}` : '';

  return (
    <section className={card}>
      <h2 className="text-lg font-black text-navy-950">{L(`${name} प्लान`, `${name} plan`)}</h2>
      {running ? <p className="mt-1 text-sm text-ink">{status}</p> : <div className="mt-2"><Alert tone="warning">{status}</Alert></div>}
      <p className="mt-1 text-sm text-ink">
        {familyQuestions(f.questionsPerChild, f.max, hi)}{L('।', '.')}
      </p>
      {f.renew === 'LINK' ? <Button type="button" disabled={busy} onClick={onRenew} className="mt-3">{running ? L('और समय जोड़ें', 'Add more time') : L('प्लान फिर से लें', 'Renew the plan')}</Button> : null}
      {f.renew === 'ACCOUNT' ? <p className="mt-2 text-sm text-ink">{L('समय जोड़ने के लिए अपने खाते में ', 'To add time, sign in and open ')}<Link href={`/${locale}/self-learning/plans`} className="font-bold text-orange-600 underline">{L('प्लान', 'Plans')}</Link>{L(' खोलें।', '.')}</p> : null}

      <h3 className="mt-5 text-sm font-extrabold text-navy-950">{L(`बच्चे (${f.max} में से ${f.children.length})`, `Children (${f.children.length} of ${f.max})`)}</h3>
      <ul className="mt-1 divide-y divide-line">
        {f.children.map((c) => (
          <li key={c.memberId} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <span className="min-w-0 break-words text-base font-bold text-navy-950">{c.firstName ?? L('नाम नहीं दिया', 'No name given')}</span>
              {c.first ? null : <button type="button" disabled={busy} onClick={() => onRemove(c)} aria-label={L(`${c.firstName ?? 'बच्चे'} को हटाएँ`, `Remove ${c.firstName ?? 'child'}`)} className={quiet}>{L('हटाएँ', 'Remove')}</button>}
            </div>
            {c.first ? <p className="text-xs text-muted">{L('प्लान इन्हीं के खाते पर लिया गया है, इसलिए इन्हें हटाया नहीं जा सकता।', 'The plan was bought on this child’s account, so they can’t be removed.')}</p> : null}
            {c.ownPlanUntil ? <p className="text-sm text-ink">{L(`इनका अपना प्लान ${date(c.ownPlanUntil)} तक है। यह प्लान इनके लिए उसके बाद शुरू होगा।`, `They have their own plan until ${date(c.ownPlanUntil)}. This one starts for them after that.`)}</p> : null}
            {c.needsConsent ? <p className="text-sm text-ink">{L('ट्यूटर इस्तेमाल करने से पहले इन्हें आपकी सहमति चाहिए। बच्चे के खाते में RajyaRank AI ट्यूटर खोलें और अभिभावक का ईमेल भरें।', 'They need your consent before they can use the tutor. In the child’s account, open RajyaRank AI Tutor and enter your email.')}</p> : null}
            {c.progress ? <Link href={`/${locale}/parent-progress`} className={link}>{L('प्रगति देखें (नया कोड लगेगा)', 'See progress (needs a new code)')}</Link> : null}
          </li>
        ))}
      </ul>

      {running && f.placesLeft > 0 ? (
        <div className="mt-3 rounded-lg bg-surface-soft p-4">
          <h3 className="text-sm font-extrabold text-navy-950">{L('एक बच्चा जोड़ें', 'Add a child')}</h3>
          {code ? (
            <>
              <p className="mt-2 text-center text-3xl font-black tracking-widest text-navy-950" data-testid="family-code">{shown}</p>
              <p className="mt-2 text-sm text-ink">{L(`यह कोड अपने बच्चे को दें। वे अपने खाते में साइन इन करके rajyarank.com/${locale}/join-family पर इसे भरें।`, `Give this code to your child. They sign in to their own account and enter it at rajyarank.com/${locale}/join-family.`)}</p>
              <p className="mt-1 text-sm text-muted">{L(`यह ${date(code.expiresAt)} तक, एक ही बार चलेगा। इसे अभी लिख लें, यह दोबारा नहीं दिखेगा।`, `It works once, until ${date(code.expiresAt)}. Write it down now. We can’t show it again.`)}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => { void navigator.clipboard?.writeText(shown).then(() => setCopied(true)).catch(() => undefined); }} className={quiet}>{copied ? L('कॉपी हो गया', 'Copied') : L('कोड कॉपी करें', 'Copy code')}</button>
                <button type="button" disabled={busy} onClick={onRefresh} className={quiet}>{L('देखें कि कौन जुड़ा', 'See who has joined')}</button>
              </div>
            </>
          ) : (
            <>
              <p className="mb-3 mt-1 text-sm text-ink">
                {f.codeUntil ? L(`एक कोड ${date(f.codeUntil)} तक चल रहा है। नया कोड बनाने पर पुराना बंद हो जाएगा।`, `A code is waiting to be used until ${date(f.codeUntil)}. If you make a new one, the old one stops working.`) : L('हम एक कोड बनाएँगे जो आपका बच्चा अपने खाते में भरेगा। हर बच्चे का अपना खाता और अपनी सीमा होगी।', 'We’ll make a code for your child to enter in their own account. Each child has their own account and limits.')}
              </p>
              <Button type="button" loading={busy} onClick={onCode}>{f.codeUntil ? L('नया कोड बनाएँ', 'Make a new code') : L('कोड बनाएँ', 'Make a code')}</Button>
            </>
          )}
        </div>
      ) : f.nextPlaceAt ? (
        <p className="mt-3 text-sm text-ink">{L(`हटाए गए बच्चे की जगह ${date(f.nextPlaceAt)} को खुलेगी।`, `The removed child’s place opens on ${date(f.nextPlaceAt)}.`)}</p>
      ) : null}
    </section>
  );
}
