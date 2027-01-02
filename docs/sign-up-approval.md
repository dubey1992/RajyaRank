# Approval of new student sign-ups

A student who signs up on their own can't use RajyaRank until a Super Admin approves them.

**Switch:** `student_sign_up_approval`. It starts off and has no institute or percent limit. **Turn it on only after the API, the website and the admin portal are all live with these parts**, or nobody can be approved.

| Part | What it adds | State |
| --- | --- | --- |
| 1 | The API: who waits, what is closed, messages, the Super Admin's endpoints | Done |
| 2 | The waiting page on the website | Done |
| 3 | The "New sign-ups" page in the admin portal, and notifications on a phone | This release |
| 4 | The waiting screen in the Android app | Done, reaches students with the next app release |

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

## On the website

`/hi/waiting` and `/en/waiting` show the student's name, Call, WhatsApp, a box for a number to call, Check again, Sign out and Delete my account. The page asks `/auth/me` every 30 seconds, and again when the student comes back to it. Once approved, it opens the dashboard by itself. A rejected student sees that the account hasn't been opened, with Call and WhatsApp.

`getMe` in `apps/web/lib/student.ts` sends a waiting or rejected student here from every signed-in page. **A page must never ask `/auth/me` in another way.** The pages they can still read (home, courses, exams, blog, pricing, FAQ, contact, legal, the parents' pages, sign-in) are listed in `apps/web/lib/approval.ts`. Any page not listed is closed, and `approval.spec.ts` fails until a new page is put on one side or the other. Public pages that signed-in students see inside the app show the public header instead of the app's menu.

While the switch is on, creating an account says that we approve it first, and the home page says "Start free" instead of "Start today, free". The website keeps the switch's answer for a minute. With an API from before part 1 nothing changes: `/features` there doesn't list the switch under `known`.

## In the Android app

`WaitingScreen` (`apps/mobile/lib/features/waiting/`) has the same words and buttons as the website's page, and takes the place of the whole app. The router opens it when `StudentMe.approval` isn't null, from any page or link, and leaves it for Home once `/auth/me` says the account is open. Nobody else can reach it.

The app asks `/auth/me` when it is opened, each time it comes back from the background while the student waits, every 30 seconds while the screen is open, and after any request that is refused with `ACCOUNT_WAITING_APPROVAL` or `ACCOUNT_NOT_APPROVED` (`ApiClient.onAccountNotOpen`). Right after sign-up, Home can show for a moment before that answer comes.

**Students get this screen only with a new app release.** Until then the app shows the API's message with our number as text. `apps/mobile/test/features/waiting/waiting_screen_test.dart` covers the screen.

## Deciding

Super Admins only. Approving and rejecting need two-step sign-in.

| | |
| --- | --- |
| `GET /admin/sign-up-approvals` | `status`, `how`, `link` (an institute's id), `q` (name, email or number) and `skip`. 50 a page, longest wait first |
| `GET /admin/sign-up-approvals/count` | How many wait, how many are rejected, and whether the switch is on |
| `GET /admin/sign-up-approvals/links` | How many students each institute's link let in, in all and in the last seven days |
| `POST /admin/sign-up-approvals/test-notification` | Sends a notification to one of your own phones, never to anyone else's |
| `POST /admin/sign-up-approvals/:userId/approve` | Also after a rejection |
| `POST /admin/sign-up-approvals/:userId/reject` | With an optional private note |

Two clicks at once decide once and send one message. The student gets in on their next request.

These also let a waiting student in:

- An institute adds them. It is matched by mobile number. The demo institute doesn't count.
- A Super Admin links them to an institute.
- The switch is turned off. Everyone waiting gets in, without a message, and turning it on again doesn't lock them out.

A rejected student stays out in all three cases, until a Super Admin approves them.

## In the admin portal

"New sign-ups" (`/admin/sign-up-approvals`) is in the menu under Platform, for Super Admins only, with the number of waiting students beside it. The entry is hidden while the switch is off and nobody is waiting or rejected, and with an API from before part 1. The address itself always opens, because emails point to it.

- **Waiting**: longest wait first, with Call, WhatsApp, Approve and Reject. Reject asks once, with an optional note.
- **Approved**: how each student got in. Choose an institute under "By institute link" to see who came by its link. The busiest link of the last seven days is at the top, so a link that is being passed around stands out.
- **Rejected**: with the note. Approve still works here.

### Notifications on a phone

Each Super Admin turns them on for each phone, on that page. It says "on" only after the API has saved the phone, and saves it again each time the page opens. "Send a test" goes to that phone only. On an iPhone the site must first be added to the Home Screen and opened from there.

The server needs `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. `VAPID_SUBJECT` is the address push services write to (`mailto:no-reply@rajyarank.com` if not set). Make the pair once with `npx web-push generate-vapid-keys` and keep it only in AWS. With a new pair, everyone has to turn notifications on again. Without keys the page says so, and email still goes out.

`apps/admin/public/sw.js` only shows a notification and opens the page on a tap. **Never add a `fetch` handler or a cache to it**: admin pages hold students' details.

## Messages

| When | Who | How |
| --- | --- | --- |
| New sign-up | Super Admins | App, email, push |
| The student leaves a number | Super Admins, once | App, push |
| 9 AM India time, if anyone has waited over 12 hours | Super Admins, once a day | App, email, push |
| Approved | The student, or the parent's address for a child | App, email, push |
| Rejected | Nobody. The student's screen says it | |

None of them can be muted, and none holds a mobile number. A message that fails never fails the sign-up.

## Known limits

- An institute can't add a waiting student who signed up by email: it gets "email already exists". Approve the student or link them to the institute.
- Each API copy reads the switch every 15 seconds. A student who signs up in those seconds may not wait. One left waiting after the switch goes off is let in within about six minutes.
- Someone who comes by an institute's link also reads that we approve accounts first, and then comes straight in.
- Recent Activities shows `sign_up_approval.approved` and `sign_up_approval.rejected`. Students let in by the switch are a number in its `feature_flag.updated` row.

## Test it

`apps/api/test/sign-up-approval.int-spec.ts` covers the API, for each way to sign up. `e2e/tests/student-sign-up-approval.spec.ts` covers the website in Hindi and English at phone size. `e2e/tests/sign-up-approvals-admin.spec.ts` covers the admin page, its menu entry and the notifications, with the browser's push service faked.
