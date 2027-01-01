# ENEMIND PWA

React + Vite app deployed to GitHub Pages at `/enemind-pwa/`.

## GitHub Pages setup
1. Repo **Settings → Pages → Source: GitHub Actions** (not "Deploy from a branch").
2. Add these repository secrets (Settings → Secrets and variables → Actions):
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_FIREBASE_API_KEY`,
   `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`,
   `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`.
3. In Firebase Console → Authentication → Settings → Authorized domains, add `bestcoderme.github.io`.
4. Push to `main` to deploy.

## Local development
Copy `.env.example` to `.env`, fill in the values, then `npm install && npm run dev`.

## Sharing products
The product page has **Share product** (image + details + price + WhatsApp number via the phone's share sheet),
**Share on WhatsApp**, **Copy details** and **Copy link**. Shared links (`?product=CODE`) open that product directly.

## Products API for other apps
See [API.md](./API.md). Deploy with `supabase functions deploy enemind-products --no-verify-jwt`.


## ENEMIND Company platform

The platform is evolving into a university-powered academic library and attachment network.

- The **Campus Workspace** is the primary signed-in dashboard.
- Universities are organised into faculties, departments, courses and units.
- Each course has five numbered library-worker positions.
- Library workers keep course information current, submit new resources, review other contributors' work and help students discover approved materials.
- Library worker membership is a one-time KSh 550 payment.
- Student attachment access is KSh 500 per year; lecturer access is KSh 1,000 per year.
- Library worker earnings are based on quality-approved contributions. The task rate and payout rules must be published before work is accepted.
- The attachment network will support opportunity discovery, applications, workplace supervision, logbooks and reports.

## Paystack payments

All online payments use Paystack through the server-side `enemind-payments` Edge Function. Product purchases, library worker membership and attachment subscriptions use the same checkout and server-side verification. Never expose the Paystack secret key or Supabase service-role key in frontend code.

Follow [PAYSTACK_SETUP.md](./PAYSTACK_SETUP.md) to configure test/live credentials and the webhook URL.

## Supabase Edge Functions

- `enemind-campus`: course teams, library submissions, peer review and approved-resource search.
- `enemind-payments`: Paystack checkout, transaction verification and webhook processing.
- `enemind-workforce`: legacy workforce and interview workflows retained during migration.
## Supabase Edge Functions

- `enemind-campus`: course teams, library submissions, peer review and approved-resource search.
- `enemind-payments`: Paystack checkout, transaction verification and webhook processing.
- `enemind-workforce`: legacy workforce and interview workflows retained during migration.
