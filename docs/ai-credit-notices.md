# AI credit alerts and monthly statement

**Switch:** `ai_credit_notices`. It starts off and can be limited to chosen institutes. Off, nothing is sent or made, and the AI Credits page doesn't show this part.

The API checks every 5 minutes, apart from the chat, so a problem here never affects a student's question. Demo institutes and suspended ones are skipped. Months are in Indian time.

## Alerts

Each is sent once a month to every active Academic Head of the institute, in the app and by email, in their language.

| Alert | When |
| --- | --- |
| 80% used | A fifth or less is left of what the institute had this month. What it had is the balance now plus the credits used this month |
| Used up | The balance is 0 and at least one credit was used this month |

An institute that runs out before the 80% alert was sent gets only the second. Alerts can't be muted.

Switching this on in the middle of a month alerts institutes that are already past a limit.

## Monthly statement

It is made on the 1st at about 1 am, for the month before. The hour lets questions asked just before midnight finish. If the API was down, or the switch was off, it is made at the next check in that month. Older months aren't made afterwards.

It comes from `ai_credit_transactions`, never from the balance:

start of month + monthly credits + top-ups + other credits added − used = end of month

A credit given back after a failed question is left out, and so is the use it gave back. "Used" is therefore the same number as in the [activity log](ai-credit-log.md). The PDF also lists use by feature and by batch. Batch names are kept as they were when the statement was made. An institute with no credits and no use gets no statement.

| Endpoint (Academic Head only) | Returns |
| --- | --- |
| `GET /academic/ai-credits/statements` | The last alert and all statements |
| `GET /academic/ai-credits/statements/:id/pdf?locale=hi` | One statement as a PDF, in Hindi or English. Another institute's gives 404 |

## Hindi in PDFs

PDFKit's own fonts have no Hindi, so `apps/api/assets/fonts` holds Noto Sans Devanagari (free licence beside it). `Dockerfile.api` copies the folder into the image.

## Not built yet

Automatic top-up still only writes a log line. Sending the Head a payment link comes next. A saved card is never charged.
