# Student sign-in

With the `student_sign_up_approval` switch on, a new student who signs up on their own waits for approval: see [sign-up-approval.md](sign-up-approval.md).

Every student should be able to get in, even when SMS isn't working. Three switches control this, under admin portal → Platform → Feature Switches.

| Switch | Key | Starts | What it does |
|---|---|---|---|
| More ways to sign in | `sign_in_options` | off | Email codes, phone numbers from other countries, and child accounts on a parent's email |
| Phone codes are arriving | `phone_codes` | on | Turn it **off** when SMS isn't arriving. The page then warns about phone codes |
| Students of suspended institutes can learn | `suspended_student_access` | off | See "Suspended institutes" below |

The website keeps the answer for a minute, so a change to the first two takes up to a minute and a half to show.

**Before turning `sign_in_options` off again:** children who signed up with a parent's email have no other way in. They can't sign in until it's back on.

## Ways in

- **Email code.** Shown first. A new address gets an account. No password is needed.
- **Phone code.** India by default, 15 more countries in the list, and any other by choosing "Other country" and typing the full number. Indian numbers are saved as 10 digits; the rest as `+` and the full number. See [SMS limits](#sms-limits).
- **Password.** Unchanged.
- **Google.** Shown only when its keys are set.

If no code arrives in 60 seconds, the page offers the other ways. After two failed phone codes it moves to email.

The page also warns about phone codes for 15 minutes after the worker fails to send one, and always when no SMS gateway is set up (`SMS_PROVIDER=log` outside local). The worker no longer writes unsent codes to its log there.

## SMS limits

Every text message costs money, and fraudsters earn from messages to numbers they own. So these limits hold for one day (it changes at 5:30 am in India):

| Setting | Default | What it limits |
|---|---|---|
| `SMS_PER_NUMBER_DAILY` | 10 | Codes to one Indian number |
| `SMS_PER_NUMBER_ABROAD_DAILY` | 5 | Codes to one number outside India |
| `SMS_ABROAD_DAILY_BUDGET` | 200 | All codes outside India |
| `SMS_DAILY_BUDGET` | 2,000 | All text messages |
| `SMS_BLOCKED_PREFIXES` | none | Number ranges never texted, for example `+4470,+97150123` |

Super Admins get a notification at 80% of `SMS_DAILY_BUDGET` and when a budget is used up. From 80% on, only codes go out. A refused person is told to use their email instead. Set the same `SMS_DAILY_BUDGET` for the API and the worker.

## A child without an email

The child gives their name, date of birth, and a parent's email and phone. The code goes to the parent's email with the consent wording from [parent-consent.md](parent-consent.md), so it also counts as the parent's consent. The account is the child's: the parent's address is kept in `student_profiles.sign_in_email`, not as the child's own email.

Next time, the child signs in with an email code to the same address. If that address opens several accounts, the page asks who is learning. One address can hold 10 children.

## Suspended institutes

With the switch on, a student of a suspended institute can sign in and is treated as a student with no institute. The institute's courses, lessons, tests, batches, papers and AI credits are hidden, and one line on each page says why. Everything returns when the institute is active again. Staff are always kept out.

In the API, `principal.orgId` is then empty and `principal.suspendedOrgId` is set. A query that finds content by purchase or membership instead of by `orgId` must add `visibleCourse(p)` or `visibleLesson(p)`.

## Known limits

- A student who joined by phone and never added an email gets a **new** account from an email code. Support has to help them.
- Two children who sign in by phone with the same number share one account. Use the parent's email instead.
- The Android app still takes Indian numbers only and has no email code.
