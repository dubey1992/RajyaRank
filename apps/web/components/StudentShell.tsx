import type { ComponentProps } from 'react';
import { cookies } from 'next/headers';
import { offFeatures } from '@rajyarank/contracts';
import { getMe } from '@/lib/student';
import { StudentShellClient } from './StudentShellClient';

/** Adds the features paused for this student, so every page's menu hides them
 *  without each page having to pass the list. */
export async function StudentShell(props: Omit<ComponentProps<typeof StudentShellClient>, 'paused'>) {
  const me = await getMe(cookies().toString());
  return <StudentShellClient {...props} paused={offFeatures(me)} />;
}
