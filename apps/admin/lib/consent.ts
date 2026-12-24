import type { ConsentState } from '@rajyarank/contracts';

export const CONSENT_LABEL: Record<ConsentState, { hi: string; en: string; tone: string }> = {
  NOT_NEEDED: { hi: 'ज़रूरी नहीं', en: 'Not needed', tone: 'text-muted' },
  MISSING: { hi: 'बाकी है', en: 'Needed', tone: 'text-warning' },
  PARENT: { hi: 'अभिभावक ने दी', en: 'Given by parent', tone: 'text-success' },
  INSTITUTE: { hi: 'संस्थान ने दर्ज की', en: 'Recorded by institute', tone: 'text-success' },
  WITHDRAWN: { hi: 'वापस ली गई', en: 'Withdrawn', tone: 'text-danger' },
};
