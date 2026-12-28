# ENEMIND Python Worker Interview Setup

The Beginner Level 1 interview runs as a Python Vercel Function at `/api/interview`.

## Vercel environment variables

In Vercel, open the ENEMIND project → Settings → Environment Variables. Add:

- `SUPABASE_SERVICE_ROLE_KEY`: the Supabase server-side service-role/secret key for project `cmkrpouruqkugxguewdf`. Keep this server-only. Never use a `VITE_` prefix for this secret.
- `SUPABASE_URL`: `https://cmkrpouruqkugxguewdf.supabase.co` (optional if `VITE_SUPABASE_URL` is already configured).
- `FIREBASE_PROJECT_ID`: `enemind-992f5` (optional if `VITE_FIREBASE_PROJECT_ID` is already configured).

Apply to Production and Preview, then redeploy the Vercel project.

## Interview flow

1. The worker must have an active Beginner Level 1 enrolment.
2. The Python API verifies the Firebase ID token.
3. The API stores an interview session and eight one-at-a-time practical questions in Supabase.
4. Each answer is saved with a simple, transparent 0–5 practice-rubric indicator.
5. Submitting all answers changes the enrolment to `assessment_pending`.
6. An ENEMIND administrator reviews the complete answers in Admin → Workforce management.
7. Only an administrator can approve and set the enrolment to `qualified`.

The rubric score is not an automatic hiring or rejection decision. Human review remains required.

## API

- Method: POST
- Path: `/api/interview`
- Actions: `start`, `answer`, `status`
- Authentication: Firebase ID token in the Authorization Bearer header.

The interview API uses the Supabase service key only on the server. The interview tables have RLS enabled and direct access revoked from anon/authenticated roles.
