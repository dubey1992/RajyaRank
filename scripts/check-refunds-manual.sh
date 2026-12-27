#!/usr/bin/env bash
# Refund money is sent by hand in Razorpay, on the owner's decision (SEC-02).
# Fails when code could send it: a new call to Razorpay's refund address, or a
# new use of refundPayment().
#
# One use is allowed: saving a card holds Rs 1 to check the card, and
# payment-methods.service.ts gives that Rs 1 back. It never touches an order.
set -euo pipefail
cd "$(dirname "$0")/.."

found=$(
  git grep -nE "/refunds?[\`'\"]|refundPayment\(|razorpay[A-Za-z]*\.(payments|refunds)\b" \
    -- apps/api/src apps/worker/src ':!*.spec.ts' |
    # Our own staff pages: these record a refund, they don't send money.
    grep -vE "@(Get|Post|Patch)\(" |
    grep -vE "^apps/api/src/payments/razorpay\.service\.ts:[0-9]+:  async refundPayment\(" |
    grep -vE "^apps/api/src/payments/razorpay\.service\.ts:[0-9]+: +await this\.request\('POST', \`/payments/\\$\{paymentId\}/refund\`" |
    grep -vE "^apps/api/src/payment-methods/payment-methods\.service\.ts:[0-9]+:.*refundPayment\(dto\.razorpayPaymentId, VERIFICATION_AMOUNT_MINOR\)" ||
    true
)

if [ -n "$found" ]; then
  echo "This code could send refund money through Razorpay. Refunds are paid by hand:"
  echo "$found"
  exit 1
fi
echo "OK: no code sends refund money through Razorpay."
