import type { LiveClassAudience } from '@rajyarank/contracts';

/** "Who is this class for?" for an institute's live class. When `canChoose` is
 *  false it only says whom the class will be for, so nobody has to guess. */
export function LiveClassAudienceField({
  value,
  onChange,
  canChoose,
  locale,
}: {
  value: LiveClassAudience;
  onChange: (v: LiveClassAudience) => void;
  canChoose: boolean;
  locale: 'hi' | 'en';
}) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const options = [
    { key: 'INSTITUTE' as const, name: L('आंतरिक', 'Internal'), desc: L('सिर्फ़ आपके संस्थान के छात्र, और क्लास के बैच के सदस्य।', 'Only your institute’s students, and members of the class’s batch.') },
    { key: 'PUBLIC' as const, name: L('आंतरिक + बाहरी', 'Internal + External'), desc: L('इस कोर्स वाले सभी छात्र, दूसरे संस्थानों के भी।', 'Every student with this course, other institutes’ too.') },
  ];
  if (!canChoose) {
    const o = options.find((x) => x.key === value)!;
    return (
      <p className="text-xs text-muted" data-testid="live-class-audience-note">
        <b className="text-navy-900">{L('यह क्लास किसके लिए है:', 'Who this class is for:')} {o.name}.</b> {o.desc}
      </p>
    );
  }
  return (
    <fieldset data-testid="live-class-audience">
      <legend className="mb-1 text-xs font-bold text-navy-900">{L('यह क्लास किसके लिए है?', 'Who is this class for?')}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label key={o.key} className={`flex cursor-pointer items-start gap-2 rounded-md border p-3 ${value === o.key ? 'border-orange-500 bg-surface-soft' : 'border-line'}`}>
            <input type="radio" name="audience" value={o.key} checked={value === o.key} onChange={() => onChange(o.key)} className="mt-0.5" />
            <span>
              <span className="block text-sm font-bold text-ink">{o.name}</span>
              <span className="block text-xs text-muted">{o.desc}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
