# Parent consent for students under 18

A student is under 18 if the date of birth given at self-learning sign-up says so (`StudentProfile.isMinor`). Exam students aren't asked for a date of birth, so the rule doesn't reach them.

## How it works

1. The student enters a parent's email and phone number.
2. The parent gets an email that explains what they agree to, with a code that lasts 30 minutes. It never names the child, because the address isn't proven yet.
3. The student enters the code. `ParentConsent.otpVerifiedAt` and `verifiedBy = 'EMAIL'` are saved, and `parent_consent.verified` goes in the audit log.

The phone number is **not proven**. Never send it anything about the child. Rows with an empty `verifiedBy` are older and were proven by SMS.

## What it blocks

| Where | When |
| --- | --- |
| Placement test | Always |
| AI tutor (website and Android app) | When the **Parent consent before the tutor** switch (`tutor_parent_consent`) is on. It starts off |

The API answers `409` with the code `PARENT_CONSENT_REQUIRED`. The message isn't saved and no credit or daily question is used. A message about self-harm still gets the help reply.

The Android app shows the message and sends the student to the website, because it has no consent screen yet.

## Before turning the switch on

Deploy the API, then sign up a test student under 18 on the live site and check that the parent email arrives.

## Limits

- Email is weaker proof than a parent's phone. The student's own address is refused, but they could use another one they control.
- An account marked under 18 can't be changed to an adult date of birth by the student.
- There is no admin screen yet to correct a date of birth or to withdraw consent. Until then a developer sets `is_minor` / `date_of_birth`, or `parent_consents.revoked_at`.
