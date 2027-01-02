# ENEMIND Company Network

The Company Network is a separate organisation workspace and integration surface. Company accounts are not student or worker accounts.

## Account model

- A company profile represents one organisation.
- The registering Firebase user becomes its owner.
- Owners can invite staff and assign owner, admin, recruiter, advertiser, analyst or member roles.
- Company verification is a platform trust check. Until verified, company listings and paid advertising remain pending review.
- API credentials belong to one company, have scopes and can be revoked independently.

## Initial capabilities

1. Organisation registration and profile management.
2. Staff membership and role management.
3. Job, internship, attachment, scholarship and event opportunity listings.
4. Sponsored advertisements with audience, placement, dates and budget fields.
5. Campaign and listing analytics (impressions, clicks and later application conversion).
6. API credentials for company websites, HR systems and third-party applications.

## API security contract

- Dashboard sessions use Firebase ID tokens.
- Integrations use company API keys sent as `Authorization: Bearer <company_api_key>`.
- Store only a cryptographic hash of each API key. Show the raw key once at creation.
- API keys must be scoped, revocable, rate-limited and optionally expiring.
- Never use a Supabase service-role key in a company integration.
- Every write is checked against the company attached to the credential; a company cannot read or modify another company's records.
- Keep personal applicant data out of advertising analytics. Provide aggregated reporting by default.

## Planned API routes

Base URL: `https://cmkrpouruqkugxguewdf.supabase.co/functions/v1/company-network`

| Action | Purpose |
|---|---|
| `company.register` | Register an organisation using a signed-in Firebase user |
| `company.profile.get` | Read the caller's organisation profile |
| `company.profile.update` | Update organisation details |
| `company.members.invite` | Invite a staff member and assign a role |
| `company.members.list` | List company team members |
| `company.api_key.create` | Create a scoped integration key; raw key shown once |
| `company.api_key.revoke` | Revoke a key |
| `company.opportunity.create` | Create a job, attachment, internship or other listing |
| `company.opportunity.list` | List the company's opportunities |
| `company.ad.create` | Create an advertising campaign |
| `company.ad.list` | List the company's campaigns |
| `company.analytics.summary` | Read aggregate campaign and listing performance |

## Publication and advertising

New opportunities start as drafts or pending review. Advertisements start as drafts and must pass policy, destination and payment checks before delivery. A company must not be able to mark its own advertisement as approved or directly increase impression/click counters through the public API.

## Database foundation

The initial schema is in Supabase migration `company_network_foundation`:
- `company_profiles`
- `company_members`
- `company_api_keys`
- `company_advertisements`
- `company_opportunities`

All five tables have RLS enabled and are restricted to the service role. Access must go through authenticated Edge Function handlers; do not grant browser clients direct table access.
