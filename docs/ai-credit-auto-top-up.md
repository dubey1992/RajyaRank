# AI credit auto top-up links

**Switch:** `ai_credit_auto_top_up`. It starts off and can be limited to chosen institutes. `ai_credit_top_ups` must be on too.

An Academic Head chooses a pack on the AI Credits page and turns auto top-up on. When the institute is low on credits, every active Head gets a Razorpay payment link for that pack, in the app and by email, in their language. **Nothing is ever charged by itself.** A saved card is never used; that needs the owner's decision and Razorpay's recurring payments first.

## When a link is sent

The API checks every 5 minutes, and once more when a Head turns this on. The limits are the same as for the [alerts](ai-credit-notices.md): 80% used, and nothing left.

- Each limit sends once a month. At 0, a link still waiting to be paid is sent again instead of making a second one.
- If credits were bought since the last link and ran out too, another link is sent.
- A link works for 7 days, at the price and number of credits shown when it was made.
- If the pack's price or credits change, the old link is cancelled before a new one is made. If Razorpay refuses to cancel it, it may have just been paid, so no new one is made.
- Turning auto top-up off, or choosing another pack, cancels the waiting link.
- Demo and suspended institutes get none.

## When credits are added

Only when Razorpay's signed `payment_link.paid` webhook arrives for the full amount. Opening the link, or coming back from Razorpay's page, adds nothing. Credits go to the institute the link was sent to, once per order (`ai_credit_transactions.order_id` is unique). If saving them fails, the API answers with an error and Razorpay sends the webhook again. A link that was paid just as it was cancelled still counts.

**The Razorpay webhook must have the `payment_link.paid` event turned on** (Dashboard → Account & Settings → Webhooks). Without it, payments arrive but no credits are added.

| Endpoint (Academic Head only) | Does |
| --- | --- |
| `GET /academic/ai-credits/auto-top-up` | The choice, and the link waiting to be paid |
| `POST /academic/ai-credits/auto-top-up` | `{ enabled, packProductId }`. Turning it off works even with the switches off |
