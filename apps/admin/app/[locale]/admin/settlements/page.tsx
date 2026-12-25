import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

/** Settlements now lives as a tab on the merged Institutions & Settlements
 *  page — this route only exists so old links/bookmarks still land somewhere. */
export default async function SettlementsRedirect(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  redirect(`/${locale}/admin/organizations?tab=settlements`);
}
