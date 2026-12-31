# Find Your Vertical

Public creator assessment and agency workspace. The browser app and the API run as one Cloudflare Worker.

## Architecture

- **Public assessment** (`/`, invite pages, `/report/:slug`) loads templates with the anon Supabase client, then calls Worker routes under `/api/public/*`.
- **Submit** is `POST /api/public/assessments/submit`. The Worker uses the service role and `fyv_submit_public_assessment`. The browser does not write creator profiles, assessments, reports, or invite status.
- **Invite lookup, email check, and report reads** also go through `/api/public/*`.
- **Creator access invites** use `/api/creators/*`. Accepting an invite provisions the account. The accept response does not include a sign-in link; the creator signs in with email.
- **Cockpit and creator dashboard** use the signed-in Supabase client. Row access is the `authenticated` role.

## Stack

- React 19, Vite 6, TypeScript
- Tailwind CSS v4
- Supabase project `jqfodlzcsgfocyuawzyx` (Mgrnz-web). This database is shared with other apps. FYV migrations must not change shared tables such as `contacts`.
- Cloudflare Workers

## Setup

```bash
cp .env.example .env
# Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm install
npm run dev
```

Worker secrets (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) stay on the Worker. They are not `VITE_` variables.

## Database

Migrations live in `supabase/migrations/`. Apply them to the shared Mgrnz-web project after review. Merging to `main` does not apply migrations.

Public template reads still need anon `SELECT` on the assessment template tables and anon `EXECUTE` on `create_public_assessment_invite`. Other public creator reads and writes go through the Worker.

## Checks

```bash
npm run typecheck
npm run build
npm test
```

GitHub Actions runs those three commands on pull requests.

## Deployment

Cloudflare Builds deploys `main` with `npx wrangler deploy`. A merge to `main` goes live. Do not use `wrangler versions upload` for production deploys.

```bash
npm run build
npm run deploy
```
