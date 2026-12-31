# Parent consent for students under 18

A student is under 18 if the date of birth they gave says so (`StudentProfile.isMinor`). Exam students are asked for one only when the [start screen](start-screen.md) is on; without one, the rule doesn't reach them.

## How it works

1. The student enters a parent's email and phone number.
2. The parent gets an email that explains what they agree to, with a code that lasts 30 minutes. It never names the child, because the address isn't proven yet.
3. The student enters the code. `ParentConsent.otpVerifiedAt` and `verifiedBy = 'EMAIL'` are saved, and `parent_consent.verified` goes in the audit log.

The phone number is **not proven**. It is no longer asked for while `parent_link` is on. Never send it anything about the child. Rows with an empty `verifiedBy` are older and were proven by SMS.

A child who signs up with a parent's email gives consent in the same step: see [sign-in.md](sign-in.md).

## A link for the parent (OL-08)

**Switch:** Parent link and progress page (`parent_link`). It starts off and has no limits. Off, the steps above apply.

- **The child is never only told to wait.** The tutor and photo parts show **Waiting for your parent**, with **Resend the email** and what they can do meanwhile. Topics, lessons, practice and the placement test don't wait.
- **Two ways to ask:** by email, or with a link to share, for example on WhatsApp. The email has the same link next to the code.
- **The parent agrees on their own phone** at `/parent-consent`, with a code sent to an email they type. The child's own email is refused. The child's page then opens by itself, and they get a notification.
- **A link lasts 7 days.** All of a child's links close when a parent agrees or consent is withdrawn. A child can make 10 links a day, and their links can send 10 codes a day.
- **The page from the email doesn't name the child**, because the address isn't proven. A link the child shared shows their first name.
- The token comes after `#`, so it never reaches a server log. The database keeps only its hash.

## What a parent can see (OL-08)

After agreeing, the parent gets an email with a link to `/parent-progress`. There is no account: each visit needs a new code, sent to the email that gave consent. It shows every child that email gave consent for, over the last 7 days.

| Shown | How it is worked out |
| --- | --- |
| Topics | From topic lessons, the study plan and lessons opened |
| Time spent | **An estimate.** Things done within 10 minutes of each other count as one stretch. A test counts for 3 hours at most |
| Tutor questions | This week and today, from `tutor_usage_days` |
| Chats with the tutor | **Nursery to Class 5 only**, up to 200 messages. From Class 6, or when the class isn't known, they aren't shown |

- The child is told on the tutor page what their parent can see.
- Chats include messages about being upset, and the tutor's help reply.
- It stops when consent is withdrawn or the child turns 18. An institute's record alone gives no access.
- An email we don't know gets the same answer as one we do.
- Each visit is saved in the audit log as `parent_progress.opened`.

A parent account, and sharing chats from Class 6 if the student agrees, aren't built. Joining a [Family plan](family-plan.md) gives no consent and shows a parent nothing more.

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
| `parent_consent.verified` | A parent's code was entered. `link: true` if the parent did it from a link |
| `parent_progress.opened` | A parent opened the progress page |
| `parent_consent.institute_recorded` / `parent_consent.institute_recorded_batch` | A Head recorded consent |
| `parent_consent.withdrawn` | Staff withdrew it |
| `student.date_of_birth_corrected` | Staff corrected the date |

## What it blocks

| Where | When |
| --- | --- |
| Placement test | Always while `parent_link` is off. Never while it is on |
| RajyaRank AI Tutor (website and Android app) | When the **Parent consent before the tutor** switch (`tutor_parent_consent`) is on. It starts off |
| Payment links to a parent | Always. They need a parent's confirmed email, not only the institute's record |

The API answers `409` with the code `PARENT_CONSENT_REQUIRED`. The message isn't saved and no credit or daily question is used. A message about self-harm still gets the help reply.

The Android app shows the message and sends the student to the website, because it has no consent screen yet.

## Before turning the switch on

If institutes already hold consent, turn on **Institutes record parent consent** first and give Heads time to record it. Otherwise their students are stopped until a parent confirms.

Deploy the API, then sign up a test student under 18 on the live site and check that the parent email arrives.

## Test it

- `apps/api/test/parent-link.int-spec.ts` covers the link, who may agree, and what a parent sees.
- `e2e/tests/parent-link.spec.ts` uses a child's phone and a parent's phone, in Hindi and English.

## Limits

- Email is weaker proof than a parent's phone. The student's own address is refused, but they could use another one they control.
- An account marked under 18 can't be changed to an adult date of birth by the student.
- Only students who gave a date of birth can be known to be under 18. Most institute students have none.
