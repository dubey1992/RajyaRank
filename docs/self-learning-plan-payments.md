# Self-learning plan payments

How a student's own plan (Free, Subject, Class, Family, Early years) starts, changes and ends.

This is about plans that renew by themselves. For plans paid once, see [student-plans.md](student-plans.md).

## Rules

- **A paid plan starts only when Razorpay confirms it.** Pressing "Subscribe" opens a checkout, saved in `student_plan_checkouts`. It gives nothing until it is paid, and the plan the student already has keeps running.
- **A free trial starts when the student approves the auto-pay.** It ends on its last day unless Razorpay reports the first charge.
- **The plan being replaced is cancelled at Razorpay** once the new one has started. Choosing Free does the same.
- **Free needs no payment** and starts at once.
- **Confirmation can come from the browser or from the webhook**, in either order. It counts once.

Without Razorpay keys, a paid plan cannot be started. The student sees a message instead.

## Razorpay setup

The webhook at `/api/v1/webhooks/razorpay` must send these events:

- `subscription.authenticated` (starts a trial when the browser never came back)
- `subscription.charged` (starts a plan, and renews it)
- `subscription.cancelled`, `subscription.pending`, `subscription.halted`

## When a person needs to look

Both cases write an error to the API log and an entry to the audit log:

| Audit action | Meaning | What to do |
| --- | --- | --- |
| `self_learning.razorpay_cancel_failed` | Razorpay did not accept the cancel after three tries | Cancel that subscription in the Razorpay dashboard |
| `self_learning.charged_after_end` | A charge arrived for a plan that was replaced or cancelled | Check in Razorpay whether to refund it |

## Limits

- A student can start the 7-day trial again after cancelling. Nothing stops this yet.
- A webhook event is marked as received before it is handled, so an event that fails halfway is not tried again.

## Try it locally

`e2e/plan-payment-demo.mjs` buys, changes and cancels plans by clicking. Its first lines say how to start the API with the made-up Razorpay in `e2e/razorpay-stand-in.cjs`. No real payment is made.
