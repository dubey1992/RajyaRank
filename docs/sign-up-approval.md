# Approval of new student sign-ups

A student who signs up on their own can't use RajyaRank until a Super Admin approves them.

**Switch:** `student_sign_up_approval`. It starts off and has no institute or percent limit. **Keep it off until the admin page is live**, or nobody can be approved.

| Part | What it adds | State |
| --- | --- | --- |
| 1 | The API: who waits, what is closed, messages, the Super Admin's endpoints | This release |
| 2 | The waiting page on the website | Not built yet |
| 3 | The "New sign-ups" page in the admin portal, and notifications on a phone | Not built yet |
| 4 | The waiting screen in the Android app | Not built yet |

## Who waits

| Student | Waits? |
| --- | --- |
| Signs up by phone, email code, password, Google or a parent's email | Yes |
| Comes by the link (`?ref=`) of an active institute | No |
| Comes with a made-up, old, suspended or demo institute's code | Yes |
| Added by an institute | No |
| Already had an account when the switch went on | No |

The server decides from the institute it found, never from what the browser or app says: `instituteLinkOpens` in `apps/api/src/sign-up-approval/sign-up-approval.util.ts`. Every way to sign up goes through `AuthService.createStudent`. **Don't create a student anywhere else**, or they skip the approval.

Signing in again changes nothing, even with an institute's link.

## What a waiting student can do

Signing up gives a normal session. Every other request answers **403** with `ACCOUNT_WAITING_APPROVAL`, or `ACCOUNT_NOT_APPROVED` after a rejection. It is never 401, because that signs the app out. The message is in both languages with our number, because app versions with no waiting screen show it as it is.

Open to them, through `@AllowWaitingApproval()`:

- `GET /auth/me`, with `approval: { status, requestedAt, contactPhone }`. It is null for everyone who can use RajyaRank.
- `PUT /auth/me/approval-contact`: the number to call. It is kept in the approval row, not in `users.phone`, because that number can sign in and nobody checked this one.
- `POST /student/account-deletion-request`: makes one account deletion ticket. Google Play expects an app where people sign up to offer this.
- Language, registering for notifications, and signing out.

The 30 free days start at approval. Until then the student isn't on the Student Plans page or in the public student count.

## Deciding

Super Admins only. Approving and rejecting need two-step sign-in.

| | |
| --- | --- |
| `GET /admin/sign-up-approvals` | `status`, `how`, `q` (name, email or number) and `skip`. 50 a page, longest wait first |
| `GET /admin/sign-up-approvals/count` | How many wait, how many are rejected, and whether the switch is on |
| `POST /admin/sign-up-approvals/:userId/approve` | Also after a rejection |
| `POST /admin/sign-up-approvals/:userId/reject` | With an optional private note |

Two clicks at once decide once and send one message. The student gets in on their next request.

These also let a waiting student in:

- An institute adds them. It is matched by mobile number. The demo institute doesn't count.
- A Super Admin links them to an institute.
- The switch is turned off. Everyone waiting gets in, without a message, and turning it on again doesn't lock them out.

A rejected student stays out in all three cases, until a Super Admin approves them.

## Messages

| When | Who | How |
| --- | --- | --- |
| New sign-up | Super Admins | App, email, push |
| The student leaves a number | Super Admins, once | App, push |
| 9 AM India time, if anyone has waited over 12 hours | Super Admins, once a day | App, email, push |
| Approved | The student, or the parent's address for a child | App, email, push |
| Rejected | Nobody. The student's screen says it | |

None of them can be muted, and none holds a mobile number. A message that fails never fails the sign-up. Push in a browser needs `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`.

## Known limits

- An institute can't add a waiting student who signed up by email: it gets "email already exists". Approve the student or link them to the institute.
- Each API copy reads the switch every 15 seconds. A student who signs up in those seconds may not wait. One left waiting after the switch goes off is let in within about six minutes.
- Recent Activities shows `sign_up_approval.approved` and `sign_up_approval.rejected`. Students let in by the switch are a number in its `feature_flag.updated` row.

## Test it

`apps/api/test/sign-up-approval.int-spec.ts` covers all of this, for each way to sign up.
