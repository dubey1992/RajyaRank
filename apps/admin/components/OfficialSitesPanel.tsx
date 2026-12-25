'use client';
import { useState } from 'react';
import { Alert, Button } from '@rajyarank/ui';
import { addOfficialSiteSchema, MAX_OFFICIAL_SITES, type OfficialSiteView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';

const EMPTY = { domain: '', nameHi: '', nameEn: '' };

/** The sites the tutor may read exam facts from (OL-13). */
export function OfficialSitesPanel({ initial, locale }: { initial: OfficialSiteView[]; locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [sites, setSites] = useState(initial);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  async function run(what: string, work: () => Promise<string>) {
    setBusy(what);
    setMessage(null);
    try {
      setMessage({ tone: 'success', text: await work() });
    } catch (e) {
      setMessage({ tone: 'error', text: (e as ApiError).message });
    } finally {
      setBusy(null);
    }
  }

  function add() {
    const dto = addOfficialSiteSchema.safeParse(form);
    if (!dto.success) {
      const field = dto.error.issues[0]?.path[0];
      setMessage({ tone: 'error', text: field === 'domain' ? L('साइट का पता लिखें, जैसे upsc.gov.in', 'Enter a site address such as upsc.gov.in.') : L('नाम हिंदी और अंग्रेज़ी दोनों में लिखें।', 'Enter the name in both Hindi and English.') });
      return;
    }
    void run('add', async () => {
      const site = await apiFetch<OfficialSiteView>('/admin/official-sites', { method: 'POST', body: JSON.stringify(dto.data) });
      setSites((s) => [...s, site].sort((a, b) => a.domain.localeCompare(b.domain)));
      setForm(EMPTY);
      return L(`${site.domain} जोड़ी गई।`, `${site.domain} added.`);
    });
  }

  const toggle = (site: OfficialSiteView) =>
    run(site.id, async () => {
      const saved = await apiFetch<OfficialSiteView>(`/admin/official-sites/${site.id}`, { method: 'PATCH', body: JSON.stringify({ active: !site.active }) });
      setSites((all) => all.map((s) => (s.id === saved.id ? saved : s)));
      return saved.active ? L(`${saved.domain} चालू हुई।`, `${saved.domain} is on.`) : L(`${saved.domain} बंद हुई।`, `${saved.domain} is off.`);
    });

  function remove(site: OfficialSiteView) {
    if (!window.confirm(L(`${site.domain} को सूची से हटाएँ?`, `Remove ${site.domain} from the list?`))) return;
    void run(site.id, async () => {
      await apiFetch(`/admin/official-sites/${site.id}`, { method: 'DELETE' });
      setSites((all) => all.filter((s) => s.id !== site.id));
      return L(`${site.domain} हटाई गई।`, `${site.domain} removed.`);
    });
  }

  const fields = [
    { key: 'domain', label: L('साइट का पता', 'Site address'), placeholder: 'upsc.gov.in' },
    { key: 'nameHi', label: L('हिंदी नाम', 'Name in Hindi'), placeholder: '' },
    { key: 'nameEn', label: L('अंग्रेज़ी नाम', 'Name in English'), placeholder: '' },
  ] as const;

  return (
    <section aria-labelledby="official-sites" className="mt-8 max-w-4xl rounded-lg border border-line bg-white p-5">
      <h2 id="official-sites" className="text-base font-extrabold text-navy-900">{L('आधिकारिक साइटें', 'Official sites')}</h2>
      <p className="mt-1 text-sm text-muted">
        {L(
          'परीक्षा की तारीख, फ़ीस, पद और पात्रता के लिए ट्यूटर केवल इन्हीं साइटों को पढ़ सकता है। "ट्यूटर: आधिकारिक साइट से जानकारी" स्विच चालू होना चाहिए। केवल परीक्षा कराने वाली संस्था की अपनी साइट जोड़ें।',
          'The tutor may read only these sites for exam dates, fees, vacancies and eligibility, while “Tutor: official look-ups” is on. Add only the exam body’s own site.',
        )}
      </p>
      <form noValidate onSubmit={(e) => { e.preventDefault(); add(); }} className="mt-4 flex flex-wrap items-end gap-3">
        {fields.map((f) => (
          <div key={f.key} className="min-w-[180px] flex-1">
            <label htmlFor={`site-${f.key}`} className="mb-1 block text-xs font-bold text-navy-900">{f.label}</label>
            <input id={`site-${f.key}`} value={form[f.key]} placeholder={f.placeholder} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} className="w-full rounded-md border border-line px-3 py-2 text-sm" />
          </div>
        ))}
        <Button type="submit" variant="outline" loading={busy === 'add'} disabled={busy !== null} className="min-h-[40px] px-4 text-sm">{L('साइट जोड़ें', 'Add site')}</Button>
      </form>
      {message ? <div className="mt-3"><Alert tone={message.tone}>{message.text}</Alert></div> : null}
      <p className="mt-4 text-xs text-muted">{L(`${sites.length} / ${MAX_OFFICIAL_SITES} साइटें`, `${sites.length} of ${MAX_OFFICIAL_SITES} sites`)}</p>
      <ul className="mt-1 max-h-[420px] divide-y divide-line overflow-y-auto border-y border-line">
        {sites.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <a href={`https://${s.domain}`} target="_blank" rel="noopener noreferrer" className={`font-bold hover:underline ${s.active ? 'text-navy-900' : 'text-muted line-through'}`}>{s.domain}</a>
              <p className="text-xs text-muted">{locale === 'hi' ? s.nameHi : s.nameEn}</p>
            </div>
            <button type="button" disabled={busy !== null} aria-label={s.active ? L(`${s.domain} बंद करें`, `Turn off ${s.domain}`) : L(`${s.domain} चालू करें`, `Turn on ${s.domain}`)} onClick={() => void toggle(s)} className="min-h-[36px] px-2 text-xs font-bold text-orange-600 hover:underline disabled:opacity-50">
              {s.active ? L('बंद करें', 'Turn off') : L('चालू करें', 'Turn on')}
            </button>
            <button type="button" disabled={busy !== null} aria-label={L(`${s.domain} हटाएँ`, `Remove ${s.domain}`)} onClick={() => remove(s)} className="min-h-[36px] px-2 text-xs font-bold text-danger hover:underline disabled:opacity-50">{L('हटाएँ', 'Remove')}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
