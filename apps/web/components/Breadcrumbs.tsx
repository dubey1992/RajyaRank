import Link from 'next/link';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

/** Visual breadcrumb for authenticated pages (StudentShell's `<main>`).
 *  These pages are robots.ts-disallowed, so unlike the public course/exam
 *  pages this carries no BreadcrumbList JSON-LD — it's a navigation aid, not
 *  an SEO signal. */
export function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-muted">
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 ? <span aria-hidden>›</span> : null}
          {item.href ? (
            <Link href={item.href} className="hover:text-orange-600 hover:underline">{item.label}</Link>
          ) : (
            <span className="text-navy-900" aria-current="page">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
