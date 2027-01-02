import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { getMe } from '@/lib/student';

/** The page itself runs in the browser, so this is where a student whose
 *  account isn't open yet is sent to the waiting page (see getMe). */
export default async function OnboardingLayout({ children }: { children: ReactNode }) {
  await getMe((await cookies()).toString());
  return children;
}
