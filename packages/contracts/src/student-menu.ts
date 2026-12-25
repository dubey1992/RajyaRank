/** The one place that says which menu items only an institute's student sees.
 *  RajyaRank itself publishes no tests and has no batches; an institute does.
 *  The websites call this; the app gets the answer from `/auth/me`.
 *  It decides what is shown, never what the API allows. */
export interface StudentMenu {
  tests: boolean;
  myBatch: boolean;
}

/** `orgId` is empty for a student with no institute, or whose institute is suspended. */
export function studentMenu(me: { orgId?: string | null } | null | undefined): StudentMenu {
  const institute = !!me?.orgId;
  return { tests: institute, myBatch: institute };
}
