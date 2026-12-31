import type { ComponentProps } from 'react';
import { cookies } from 'next/headers';
import { offFeatures, studentMenu } from '@rajyarank/contracts';
import { getMe } from '@/lib/student';
import { PlanNotice } from './PlanPaused';
import { StudentShellClient } from './StudentShellClient';

/** Adds the features paused for this student and the menu for their kind of
 *  student, without each page having to pass them. */
export async function StudentShell({ planNotice = true, ...props }: Omit<ComponentProps<typeof StudentShellClient>, 'paused' | 'planAccess' | 'menu' | 'visibleMenuKeys'> & {
  /** False where the page itself says how the plan stands. */
  planNotice?: boolean;
}) {
  const me = await getMe((await cookies()).toString());
  // Only reaches a page while suspended_student_access is on.
  const notice = me?.orgSuspended && !me.orgId ? (
    <p role="status" className="mb-5 rounded-xl border border-line bg-white px-4 py-3 text-sm font-semibold text-navy-900">
      {props.locale === 'hi'
        ? 'आपके संस्थान का खाता अभी रुका हुआ है, इसलिए उसके कोर्स, टेस्ट और क्रेडिट यहाँ नहीं दिख रहे। आपकी अपनी पढ़ाई पहले की तरह चलती रहेगी।'
        : 'Your institute’s account is paused, so its courses, tests and credits are hidden. Your own learning carries on as usual.'}
    </p>
  ) : null;
  return (
    <StudentShellClient {...props} paused={offFeatures(me)} menu={studentMenu(me)} visibleMenuKeys={me?.studentMenuVisibleKeys} planAccess={me?.planAccess}>
      {notice}
      {planNotice && me?.planAccess ? <PlanNotice access={me.planAccess} locale={props.locale} /> : null}
      {props.children}
    </StudentShellClient>
  );
}
