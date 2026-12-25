# Feature switches

A Super Admin can turn a feature off, on, or on for a few people, without a deploy.

**Where:** admin portal → Platform → Feature Switches. Changes apply within 30 seconds and are recorded in Recent Activities.

## How a switch decides

1. Off beats everything.
2. On with no limits means on for everyone.
3. On with limits means on for the chosen institutes, plus the given percent of students. A student keeps the same answer every time, and raising the percent only adds students.

If nobody has saved a switch, its default applies. If the database can't be read, the last known switches stay in force.

## What people see

- The API answers `409` with the code `FEATURE_PAUSED` and a message in Hindi or English. It isn't a `5xx`, because a pause is deliberate and shouldn't set off outage alarms.
- The website, admin portal and Android app hide the menu item. A page opened from a bookmark says the feature is paused.
- A paused syllabus page returns `503`, so Google keeps it.

These keep working during a pause, on purpose:

- The tutor's reply to a message about self-harm.
- Finishing or cancelling a payment that has already started.
- Turning automatic top-up off.

## Add a switch

1. Add the key and its text to `packages/contracts/src/feature-flags.ts`. **Set `defaultOn: false`.** Only features that were live before switches existed use `true`.
2. In the API, put `@RequireFeature('your_key')` on the routes, or call `features.assertOn(...)` inside a service. Never block a route that finishes a payment.
3. In the website use `isPaused(me, 'your_key')` from `lib/student.ts`, and in the admin portal from `lib/permissions.ts`.
4. In the worker, read the `feature_flags` row, as `sweepParentWeeklySummary` does. Limits aren't available there.
5. Test it on and off.

The new switch appears on the Super Admin screen by itself.

`pausedFeatures` in `/auth/me` lists what is **off**, and `knownFeatures` lists every switch the running API has. The websites go live before the API, so they hide a feature the API doesn't know yet. Read both through `isPaused` or `offFeatures`, never `pausedFeatures` alone. An API from before `knownFeatures` can't say, so a new feature still looks on until that API is replaced.

## Remove a switch

Once a feature is settled, delete its key from `feature-flags.ts`. The type checker then points to every place that uses it. A leftover row in `feature_flags` does nothing.
