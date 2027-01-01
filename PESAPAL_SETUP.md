# ENEMIND Pesapal setup

ENEMIND uses Pesapal API 3.0 for online payments. The browser never receives the Pesapal consumer secret or Supabase service-role key.

## Supported payment purposes

- Library worker membership: KSh 550 (one-time).
- Student attachment platform access: KSh 500 per year.
- Lecturer attachment platform access: KSh 1,000 per year.
- Published digital product purchases: product price in KES.

A service is activated only after the backend verifies Pesapal transaction status as `status_code = 1` (Completed). Browser redirects and IPN notifications alone are not proof of payment.

## Supabase Edge Function secrets

Set these in Supabase Dashboard → Project Settings → Edge Functions → Secrets (or the Edge Function secrets page):

- `FIREBASE_PROJECT_ID` = `enemind-992f5`
- `PESAPAL_CONSUMER_KEY` = consumer key from your Pesapal merchant account
- `PESAPAL_CONSUMER_SECRET` = consumer secret from your Pesapal merchant account
- `PESAPAL_BASE_URL` = sandbox: `https://cybqa.pesapal.com/pesapalv3` or live: `https://pay.pesapal.com/v3`
- `PESAPAL_IPN_ID` = IPN ID returned by Pesapal after registering the notification URL
- `APP_BASE_URL` = `https://enemindcompany.co.ke` (or the current production domain)

Supabase normally supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. If this project has overridden those values, restore the correct server-side values. Never put service-role credentials or Pesapal secrets in Vite variables, GitHub source files, or browser code.

## Register the IPN URL

After `enemind-payments` is deployed, register this public notification endpoint in Pesapal API 3.0:

`https://cmkrpouruqkugxguewdf.supabase.co/functions/v1/enemind-payments/ipn`

Register it as a GET notification URL. Save the returned `ipn_id` as `PESAPAL_IPN_ID` in Supabase Edge Function secrets. Register the sandbox URL with sandbox credentials and the production URL with live credentials. Sandbox and live credentials are different.

Pesapal's API 3.0 flow is:
1. Request a bearer token.
2. Register the IPN URL once.
3. Submit an order and redirect the customer to the returned checkout URL.
4. Verify the transaction using `GetTransactionStatus` after callback/IPN.
5. Activate the purchased service only when Pesapal returns completed status.

## Deployments

- `enemind-payments`: payment initialization, callback verification and IPN handling.
- `enemind-campus`: course teams, library resource submissions, peer reviews and library search.

Both functions are deployed with JWT verification disabled at the gateway because they validate Firebase ID tokens in their own request handler. The IPN route is intentionally public and verifies the transaction directly with Pesapal.

## Current setup limitation

The function code is deployed, but checkout will return a configuration error until the real Pesapal consumer key, consumer secret, IPN ID and correct environment URL have been added to Supabase secrets. Test in sandbox first, then switch to live credentials and the live base URL.
