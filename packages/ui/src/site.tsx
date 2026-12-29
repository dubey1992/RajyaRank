import * as React from 'react';

function cx(...parts: Array<string | false | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/**
 * Shared pieces for the student-facing "site" look (RV-01): the same ink/
 * saffron palette and 20-24px card radius the public marketing site already
 * uses (see tailwind-preset.ts's `site` colors), kept separate from the
 * admin-flavored Card/StatTile/etc. in components.tsx so neither restyles
 * the other by accident.
 */

export function SiteCard({ className, padded = true, children, ...rest }: React.HTMLAttributes<HTMLDivElement> & { padded?: boolean }) {
  return (
    <div className={cx('rounded-[20px] border border-site-rule bg-white', padded && 'p-4 sm:p-5', className)} {...rest}>
      {children}
    </div>
  );
}

export type ListRowProps = {
  icon?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  href?: string;
  as?: React.ComponentType<any>;
} & Omit<React.HTMLAttributes<HTMLElement>, 'title'>;

/** A title + one line under it + an optional action on the right, at least
 *  44px tall — the row shape RV-01 calls for everywhere a list of things
 *  (a course, a topic, a notification) needs one consistent look. Renders as
 *  a link when `href`/`as` are given (pass the host app's Link component),
 *  otherwise a plain row. */
export function ListRow({ icon, title, subtitle, action, href, as, className, ...rest }: ListRowProps) {
  const Comp = href ? (as ?? 'a') : 'div';
  return (
    <Comp href={href} className={cx('flex min-h-[44px] items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition hover:bg-site-mist', className)} {...rest}>
      {icon ? <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-site-mist text-site-ink">{icon}</span> : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold text-site-ink">{title}</span>
        {subtitle ? <span className="block truncate text-xs text-site-body">{subtitle}</span> : null}
      </span>
      {action ? <span className="flex-none">{action}</span> : null}
    </Comp>
  );
}

/** Step indicator for a multi-step flow (RV-05's Learn/Examples/Practice/
 *  Check). `current` is the 0-based index of the active step; every step
 *  before it reads as done. */
export function StepPills({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-2" aria-label="steps">
      {steps.map((label, i) => {
        const state = i < current ? 'done' : i === current ? 'current' : 'upcoming';
        return (
          <li key={label} aria-current={state === 'current' ? 'step' : undefined}>
            <span
              className={cx(
                'flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold',
                state === 'current' && 'bg-site-saffron text-site-ink',
                state === 'done' && 'bg-site-mint text-site-mint-ink',
                state === 'upcoming' && 'bg-site-mist text-site-body',
              )}
            >
              {state === 'done' ? <span aria-hidden>✓</span> : null}
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** A simple 0-100 progress bar. Saffron by default (RV-03's home); `tone`
 *  "mint" matches the Learn board's subject/course cards (RV-04), where
 *  saffron stays reserved for the page's one main action. */
export function ProgressBar({ value, label, tone = 'saffron' }: { value: number; label?: string; tone?: 'saffron' | 'mint' }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="h-2 w-full overflow-hidden rounded-full bg-site-rule">
        <div className={cx('h-full rounded-full', tone === 'mint' ? 'bg-site-mint-ink' : 'bg-site-saffron')} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Pill-style tab list (not a routed sidebar) — RV-06's phone tabs (My
 *  tests / Revision / Past papers), RV-02's Sign in / Create account. Fully
 *  controlled, like SidebarSection: the host owns `value`. */
export function SegmentedTabs<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1 rounded-2xl bg-site-mist p-1">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="tab"
          aria-selected={opt.value === value}
          onClick={() => onChange(opt.value)}
          className={cx(
            'min-h-[44px] flex-1 rounded-xl px-3 text-sm font-bold transition',
            opt.value === value ? 'bg-white text-site-ink shadow-[0_2px_8px_rgba(11,23,54,0.1)]' : 'text-site-body',
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/** One line and one action — nothing to show yet, but always says what to do
 *  next rather than leaving a blank space (RV-03's rule for every empty
 *  state). */
export function EmptyState({ message, action }: { message: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[20px] border border-dashed border-site-rule px-6 py-10 text-center">
      <p className="text-sm text-site-body">{message}</p>
      {action}
    </div>
  );
}
