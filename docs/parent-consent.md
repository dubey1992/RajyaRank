# Parent consent for students under 18

A student is under 18 if the date of birth they gave says so (`StudentProfile.isMinor`). Exam students are asked for one only when the [start screen](start-screen.md) is on; without one, the rule doesn't reach them.

## How it works

1. The student enters a parent's email and phone number.
2. The parent gets an email that explains what they agree to, with a code that lasts 30 minutes. It never names the child, because the address isn't proven yet.
3. The student enters the code. `ParentConsent.otpVerifiedAt` and `verifiedBy = 'EMAIL'` are saved, and `parent_consent.verified` goes in the audit log.

The phone number is **not proven**. Never send it anything about the child. Rows with an empty `verifiedBy` are older and were proven by SMS.

A child who signs up with a parent's email gives consent in the same step: see [sign-in.md](sign-in.md).

## When an institute already has consent

An Academic Head can record that the institute holds a parent's consent. This needs the **Institutes record parent consent** switch (`institute_parent_consent`), which starts off and can be limited to chosen institutes.

- **One student:** Manage Students → the student's menu → Record parent consent.
- **A whole batch:** open the batch → Students tab → Record consent. It skips adults, students of other institutes, and anyone whose consent was withdrawn. It includes students whose age isn't known, because it may be asked for later.

It is saved in `institute_parent_consents` with who recorded it and when, and in the audit log. It counts only while the student belongs to that institute. Turning the switch off stops new records; the ones already made still count.

An institute's record has no parent contact, so it can't be used to email a parent. A payment link needs a parent's confirmed email: see [parent-payments.md](parent-payments.md).

## Withdrawing consent, or correcting a date of birth

Customer Lookup → the student → **Age and parent consent**. Super Admin and support staff can do this, and an Academic Head can for their own students. There is no switch, because a parent must always be able to withdraw.

- **Withdraw** ends every consent on record and stops the tutor at once. A code sent before that no longer works. A parent can agree again with a new code, or the Head can record it again for that one student.
- **Correct date of birth** needs a note on how it was checked. The audit log keeps the note and whether the student is under 18, but not the dates. Don't write private details in the note.

| Audit action | When |
| --- | --- |
| `parent_consent.verified` | A parent's code was entered |
| `parent_consent.institute_recorded` / `parent_consent.institute_recorded_batch` | A Head recorded consent |
| `parent_consent.withdrawn` | Staff withdrew it |
| `student.date_of_birth_corrected` | Staff corrected the date |

## What it blocks

| Where | When |
| --- | --- |
| Placement test | Always |
| RajyaRank AI Tutor (website and Android app) | When the **Parent consent before the tutor** switch (`tutor_parent_consent`) is on. It starts off |
| Payment links to a parent | Always. They need a parent's confirmed email, not only the institute's record |

The API answers `409` with the code `PARENT_CONSENT_REQUIRED`. The message isn't saved and no credit or daily question is used. A message about self-harm still gets the help reply.

The Android app shows the message and sends the student to the website, because it has no consent screen yet.

## Before turning the switch on

If institutes already hold consent, turn on **Institutes record parent consent** first and give Heads time to record it. Otherwise their students are stopped until a parent confirms.

Deploy the API, then sign up a test student under 18 on the live site and check that the parent email arrives.

## Limits

- Email is weaker proof than a parent's phone. The student's own address is refused, but they could use another one they control.
- An account marked under 18 can't be changed to an adult date of birth by the student.
- Only students who gave a date of birth can be known to be under 18. Most institute students have none.
