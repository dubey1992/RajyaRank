'use client';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { PHONE_COUNTRIES, phoneCountry, typedPhone } from '@rajyarank/contracts';

/** Form controls of the demo form and the home page band. */
const BOX = 'h-[50px] w-full min-w-0 rounded-xl border bg-white px-3 text-base text-site-ink';
const edge = (error?: string) => (error ? 'border-2 border-site-error' : 'border-site-field');

export function FieldError({ id, children }: { id: string; children?: string }) {
  return children ? <p id={id} className="text-sm font-medium text-site-error">{children}</p> : null;
}

export function TextField({ id, label, error, ...input }: { id: string; label: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} className={`${BOX} ${edge(error)}`} {...input} />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}

/** Takes digits only, and no more than the chosen country uses. */
export function PhoneField({ id, dial, phone, onChange, error, hi }: { id: string; dial: string; phone: string; onChange: (v: { dial?: string; phone?: string }) => void; error?: string; hi: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">{hi ? 'मोबाइल नंबर' : 'Mobile number'}</label>
      <div className="flex gap-2">
        <select aria-label={hi ? 'देश कोड' : 'Country code'} autoComplete="tel-country-code" value={dial} onChange={(e) => onChange({ dial: e.target.value })} className={`${BOX} !w-[88px] flex-none !px-2 border-site-field`}>
          {PHONE_COUNTRIES.map((c) => <option key={c.code} value={c.dial} label={`+${c.dial}`}>{`+${c.dial} ${hi ? c.nameHi : c.nameEn}`}</option>)}
        </select>
        <input id={id} name="phone" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder={phoneCountry(dial)?.example} value={phone} onChange={(e) => onChange(typedPhone(dial, e.target.value))} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} className={`${BOX} ${edge(error)}`} />
      </div>
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}

/** One choice from a short list, as pills. Real radio buttons underneath, so
 *  arrow keys and screen readers work as usual. */
export function ChoiceChips({ name, legend, options, value, onChange, error, hi }: { name: string; legend: string; options: Record<string, readonly [string, string]>; value: string; onChange: (v: string) => void; error?: string; hi: boolean }) {
  return (
    <fieldset className="min-w-0" aria-describedby={error ? `${name}-error` : undefined}>
      <legend className="mb-1.5 text-sm font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {Object.entries(options).map(([key, label]) => (
          <label key={key} className="relative cursor-pointer">
            <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} aria-invalid={error ? true : undefined} className="peer absolute inset-0 cursor-pointer opacity-0" />
            <span className="flex min-h-[44px] items-center rounded-full border border-site-field bg-white px-3.5 text-sm font-semibold peer-checked:border-site-ink peer-checked:bg-site-ink peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-site-sky-ink">{label[hi ? 0 : 1]}</span>
          </label>
        ))}
      </div>
      <div className="mt-1.5"><FieldError id={`${name}-error`}>{error}</FieldError></div>
    </fieldset>
  );
}

export function CheckRow({ checked, onChange, children }: { checked: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px] leading-[1.4]">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 flex-none accent-site-ink" />
      {children}
    </label>
  );
}

/** Left empty by people, filled in by bots. */
export function Honeypot({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <input type="text" value={value} onChange={(e) => onChange(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />;
}

/** Moves the cursor to the first field that needs fixing. */
export const focusFirstError = (form: HTMLFormElement) =>
  requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
