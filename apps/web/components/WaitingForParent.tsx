import { cookies } from 'next/headers';
import { Alert, formatDate } from '@rajyarank/ui';
import type { MeResponse, ParentPaymentRequestView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';

/** What a student under 18 has asked a parent to pay for and isn't paid yet. */
export async function WaitingForParent({ me, locale }: { me: MeResponse | null; locale: 'hi' | 'en' }) {
  if (!me?.isMinor) return null;
  const waiting = await apiFetchServer<ParentPaymentRequestView[]>('/student/parent-payments', (await cookies()).toString());
  if (!waiting?.length) return null;
  const hi = locale === 'hi';
  return (
    <div className="mb-5">
      <Alert tone="info">
        <span className="font-extrabold">{hi ? 'अभिभावक के भुगतान का इंतज़ार है' : 'Waiting for your parent'}</span>
        {waiting.map((w) => (
          <span key={`${w.productId}${w.planId}`} className="mt-1 block break-words">
            {hi
              ? `${w.titleHi}: लिंक ${w.sentTo} पर भेजा गया, ${formatDate(w.expiresAt)} तक चलेगा।`
              : `${w.titleEn}: link sent to ${w.sentTo}, works until ${formatDate(w.expiresAt)}.`}
          </span>
        ))}
      </Alert>
    </div>
  );
}
