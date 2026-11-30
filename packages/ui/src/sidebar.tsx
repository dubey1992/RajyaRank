import type { ComponentType, ReactNode } from 'react';

export interface SidebarItemProps {
  href: string;
  label: string;
  icon?: ReactNode;
  count?: number;
  active?: boolean;
  onClick?: () => void;
  /** Active-state treatment: 'orange' (default) is the gradient pill used by
   *  the grouped-sections sidebars; 'white' is a solid white pill with dark
   *  text, for a rail+panel layout where the rail's active item is already
   *  the orange-adjacent accent and the panel's active item needs its own,
   *  calmer treatment. */
  tone?: 'orange' | 'white';
  /** The link component to render as — pass the host app's router Link
   *  (e.g. next/link) for client-side navigation; defaults to a plain <a>
   *  since this package deliberately has no framework/router dependency.
   *  Typed loosely (not a strict prop-compatible generic) because every
   *  router's Link component has its own incompatible `href` typing
   *  (string vs. UrlObject | string, etc.) — this is a standard, accepted
   *  escape hatch for a polymorphic "render as" component. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  as?: ComponentType<any>;
}

/** A single sidebar row: icon + label + optional trailing badge count,
 *  Slack-channel style (plain row, no per-item visual noise beyond the
 *  active-state accent). Shared by the admin and student shells so both
 *  look and behave the same way instead of maintaining two hand-rolled
 *  implementations. */
export function SidebarItem({ href, label, icon, count, active, onClick, as, tone = 'orange' }: SidebarItemProps) {
  const Comp = as ?? 'a';
  const activeClass =
    tone === 'white'
      ? 'bg-white text-navy-950'
      : 'bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-[0_10px_22px_rgba(232,90,12,0.24)]';
  return (
    <Comp
      href={href}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-bold transition ${
        active ? activeClass : 'text-[#bfd2de] hover:bg-white/10 hover:text-white'
      }`}
    >
      {icon ? <span className="grid h-[19px] w-[19px] flex-none place-items-center">{icon}</span> : null}
      <span className="flex-1 truncate">{label}</span>
      {typeof count === 'number' && count > 0 ? (
        <span className="flex-none rounded-full bg-white/15 px-2 py-0.5 text-[10px]">{count}</span>
      ) : null}
    </Comp>
  );
}

export interface SidebarSectionProps {
  label: string;
  icon?: ReactNode;
  expanded: boolean;
  onToggle: () => void;
  /** Shown as a faint trailing count next to the label (e.g. item count). */
  count?: number;
  children: ReactNode;
}

/** A collapsible, labelled group of SidebarItems — Slack's "Channels" /
 *  "Direct Messages" sections. Fully controlled: the host owns `expanded`
 *  and persistence, this just renders the header + toggle + children. */
export function SidebarSection({ label, icon, expanded, onToggle, count, children }: SidebarSectionProps) {
  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-[9.5px] font-black uppercase tracking-[0.14em] text-[#7898ad] transition hover:text-white"
      >
        {icon ? <span className="grid h-3.5 w-3.5 flex-none place-items-center opacity-80">{icon}</span> : null}
        <span className="flex-1 text-left">{label}</span>
        {typeof count === 'number' ? <span className="flex-none text-[9px] font-bold text-[#5d7a8f]">{count}</span> : null}
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`h-2.5 w-2.5 flex-none transition-transform ${expanded ? '' : '-rotate-90'}`}
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {expanded ? <nav className="grid gap-1 pb-2">{children}</nav> : null}
    </div>
  );
}
