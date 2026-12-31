# A parent pays for a student under 18

A child can't pay on RajyaRank. They ask a parent, who pays from a link in an email. This covers everything a student can buy: courses, lessons, tests, packs, Plus and Pro, and self-learning plans. Saving a card is blocked too.

**Switch:** Parents pay for under-18s (`parent_pays`). It starts off and has no institute or percent limit. Turn it on only after the API is deployed.

A student counts as under 18 as described in [parent-consent.md](parent-consent.md). Exam students are never asked for a date of birth, so they pay as before.

## How it works

1. The child presses Buy or Subscribe. The API answers `409 PARENT_PAYMENT_REQUIRED` and the page shows **Ask my parent to pay**. Free items and the Free plan still work.
2. The link goes to the parent's confirmed email. If only the institute recorded consent, the child is asked for a parent's email and the parent confirms it with a code first.
3. The child sees **Waiting for your parent** on the item, and on the Plans, Pricing and Account pages.
4. The parent opens `/pay`, sees the child's first name, the item, the price and the renewal terms, and pays through Razorpay. They don't need an account.
5. With `one_student_plan` on, the parent can press **Not now** instead. Nothing is charged, the child is told once, and the item stops showing as waiting. The same link still works until it expires.
6. The item starts when Razorpay's signature or webhook is verified, exactly as for any other purchase.

With `one_student_plan` on, the parent also sees what the plan includes and can choose 1, 3 or 12 months. See [student-plans.md](student-plans.md).

## The link

- It works once, for 7 days. A used, old, replaced or unknown link says "This link has expired".
- It also closes if consent is withdrawn, the child's account is closed, or the item is already owned or no longer sold.
- Sending again for the same thing ends the earlier link. A child can send 5 links a day.
- The token comes after `#` in the address, so it never reaches a server log. The database keeps only its hash.
- The parent pays the price on the day they open the payment, not the day the child asked.
- Links already sent keep working when the switch is turned off.

## Tracking

Google Analytics and Meta don't load for a signed-in student under 18, or on the parent's page, whether the switch is on or off. The server sends Meta nothing for these purchases.

## For support

| Audit action | When |
| --- | --- |
| `parent_payment.link_sent` | A child sent a link |
| `parent_payment.declined` | The parent pressed Not now |
| `parent_payment.paid` | The parent's browser confirmed the payment. If only the webhook did, look for `payment.paid` or `self_learning.plan_subscribed` |

A link's order has the idempotency key `parent-link:<link id>`. A plan checkout has `parent_link_id`.

## Limits

- The receipt is in the child's account. The parent sees only what Razorpay sends them.
- To cancel a plan, use the child's account or the Contact page. Parents have no account. A Family plan has its own page, with no account needed: see [family-plan.md](family-plan.md).
- The Android app only shows a message that sends the child to the website.
- Email is weak proof. A child who controls the "parent" address could open the link.

## Test it locally

`e2e/ss02-parent-pays-demo.mjs` clicks through all of this with a made-up Razorpay. The top of the file says how to start the API.
