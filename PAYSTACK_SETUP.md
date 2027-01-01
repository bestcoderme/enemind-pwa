# ENEMIND Paystack setup

ENEMIND uses Paystack's server-side Transaction API for all online payments. The browser never receives the Paystack secret key or Supabase service-role key.

## Payment purposes

- Library worker membership: KSh 550 (one-time).
- Student attachment access: KSh 500 per year.
- Lecturer attachment access: KSh 1,000 per year.
- Published library product purchases: the published KES price.

Amounts are stored in KES in Enemind. Paystack receives the amount in the smallest currency unit: KSh 550 is sent as 55,000. The backend checks the verified amount and currency before activating a service.

## Supabase Edge Function secrets

Configure these in Supabase Dashboard → Project Settings → Edge Functions → Secrets:

- FIREBASE_PROJECT_ID = enemind-992f5
- PAYSTACK_SECRET_KEY = Paystack test secret key while testing (sk_test_...), then live secret key (sk_live_...) after approval.
- PAYSTACK_WEBHOOK_SIGNING_SECRET = webhook signing secret (whsec_...) from Paystack Developers → API configuration.
- APP_BASE_URL = https://enemindcompany.co.ke or the actual production domain.

Supabase supplies SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to the Edge Function. Never place secret keys in Vite environment variables, GitHub source code or browser code.

## Paystack webhook

Set this webhook URL in Paystack Dashboard → Developers → API configuration:

https://cmkrpouruqkugxguewdf.supabase.co/functions/v1/enemind-payments/webhook

Use the test-mode webhook signing secret with test keys and the live-mode signing secret with live keys. The deployed function validates the modern Paystack-Signature header (timestamp + HMAC-SHA512) and supports the legacy x-paystack-signature header during transition. For each charge.success event it independently calls Paystack transaction verification and checks amount, currency and reference before activating the service.

## Payment flow

1. User signs in to Enemind.
2. Enemind creates a pending payment record with a unique reference.
3. Supabase Edge Function initializes the Paystack transaction using the secret key.
4. The user is redirected to Paystack Checkout.
5. Paystack redirects back to Enemind and sends a webhook.
6. Enemind verifies the transaction server-to-server.
7. Only a verified successful payment with matching amount and currency activates the service.

## Current deployment

- enemind-payments: active version 2.
- enemind-campus: active version 3.
- Webhook route: /functions/v1/enemind-payments/webhook.

Configure the secrets and webhook URL before testing. Start with Paystack test keys and a test payment; switch to live credentials only after the test flow is confirmed.