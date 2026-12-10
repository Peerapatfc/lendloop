# LendLoop

A neighbourhood tool-lending app. Neighbours list tools, others request to borrow them for a date range, owners approve or decline, and a daily n8n workflow reminds borrowers about overdue loans.

**Stack:** Next.js (App Router, TypeScript) · Clerk (auth) · Convex (database + backend functions) · n8n (automation, self-hosted via Docker).

## Features

- Public page: signed-out visitors see only **tool name and category**.
- Signed-in members see details, owner, a Trusted Lender badge, and can request dates.
- Owners manage listings, approve/decline requests, mark tools returned.
- Roles `admin` / `user`, enforced inside Convex functions.
- Daily overdue reminders via n8n, written back idempotently. The UI shows e.g. "Reminder sent 2 days ago".
- Signed (HMAC) webhook from Convex to n8n on every loan change, with retries.

## Architecture

```
Browser ── Clerk (login) ──► Next.js ──(Clerk JWT)──► Convex queries/mutations
                                                         │  ▲
                                         loan events      │  │ POST /n8n/overdue
                                         (signed event)  ▼  │ POST /n8n/reminders
                                                       n8n (Docker)   (both HMAC-signed)
                                                       ├─ daily overdue reminders
                                                       ├─ loan events webhook
                                                       └─ error handler
```

- **Authorization lives in Convex**, not the UI. Every function calls `requireUser` / `requireAdmin` / `requireToolOwner` ([convex/lib/auth.ts](convex/lib/auth.ts)). The role is read from the `users` table, never from the client or the JWT.
- **Convex pushes events, with retries.** Every loan transition (requested, approved, declined, cancelled, returned) queues one signed `loan.*` event to the n8n webhook, which tells the owner or the borrower as appropriate (mock notification). A failed delivery (network error or non-2xx) is retried by the Convex scheduler after 10s, 1m, 5m and 30m, each attempt freshly signed; after the last one it logs `GAVE UP` so the failure is visible ([convex/n8n.ts](convex/n8n.ts)).
- **n8n pulls, then writes back.** At 09:00 n8n asks Convex for overdue loans, sends a (mock) reminder per loan, and records it. Idempotency key = `loanId:YYYY-MM-DD`, so retries and re-runs never double-record ([convex/n8n.ts](convex/n8n.ts)).
- **HMAC-SHA256** over `timestamp.body`, headers `x-lendloop-timestamp` and `x-lendloop-signature`, 5-minute window ([convex/lib/hmac.ts](convex/lib/hmac.ts)). Same scheme in both directions.

## Local setup

Prerequisites: Node 22+, Docker, a free [Convex](https://convex.dev) account, a [Clerk](https://clerk.com) application.

```bash
npm install
npx convex dev            # first run: log in and create a project; keeps running
```

**Clerk ↔ Convex**
1. In Clerk, activate the **Convex** integration (Integrations → Convex).
2. Customize the session token to include `name` and `email` claims.
3. Set the issuer in Convex: `npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-instance>.clerk.accounts.dev`

**Next.js**: create `.env.local` (git-ignored):

| Variable | Where from |
|---|---|
| `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CONVEX_SITE_URL` | written by `npx convex dev` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk dashboard → API keys |

```bash
npm run dev               # http://localhost:3000
```

**First admin**: sign in once, then promote your Clerk user ID (Clerk dashboard → Users):
```bash
npx convex run users:setRole '{"clerkId":"user_xxx","role":"admin"}'
```

### n8n

```bash
cp n8n/.env.example n8n/.env
# put the same secret in both places:
openssl rand -hex 32      # -> N8N_SHARED_SECRET in n8n/.env
npx convex env set N8N_SHARED_SECRET <that value>
# CONVEX_SITE_URL in n8n/.env = your NEXT_PUBLIC_CONVEX_SITE_URL
cd n8n && docker compose up -d      # http://localhost:5678
```

In the n8n UI create the owner account, then **Import from file** the three files in [n8n/workflows/](n8n/workflows). Open the two non-error workflows → Settings → set **Error workflow** to "LendLoop - error handler". **Publish the error handler too**: n8n refuses to run an unpublished error workflow, so failures would pass silently. Use **Execute workflow** on the daily workflow to test; publish it to enable the 09:00 schedule.

The loan-events webhook is optional: Convex runs in the cloud and cannot reach `localhost`. To try it, expose n8n with a tunnel and run `npx convex env set N8N_WEBHOOK_URL https://<tunnel>/webhook/lendloop-loan-events`. Unset = loan changes simply skip the notification. Tested end to end with a Cloudflare quick tunnel (`cloudflared tunnel --url http://localhost:5678`): Convex sent a signed `loan.approved` event and n8n accepted it; unsigned, tampered and stale requests get 401. Import each workflow once (the CLI creates a new copy on every import), then publish it.

### Tests

```bash
npm test                  # authorization, HMAC and idempotency tests (convex-test + vitest)
npm run lint && npx next typegen && npx tsc --noEmit
```

## Security and data-minimisation decisions

- Public listing returns **only `name` and `category`**; a test asserts no other field leaks.
- Owner and borrower IDs are set server-side from the verified identity; clients cannot choose them. Admin is not an implicit owner (an admin can delete any tool, but cannot edit it or approve loans for it).
- A borrower cannot request their own tool, file overlapping duplicate requests, or request past dates; approvals re-check overlap so two overlapping requests can never both be approved.
- n8n receives the minimum for a reminder: loan ID, tool name, borrower display name, due date. **No emails, no descriptions, no Clerk IDs.**
- Webhook and write-back endpoints require a valid HMAC and a fresh timestamp (replay window 5 min); comparison is constant-time. Secrets live only in env files / Convex env, never in the repo.
- Write-back validates the key (`loanId:today`) and that the loan is still approved; replays are harmless.

## What would change for production

- **n8n:** keep the image pinned (done: 3.5.4) and upgrade deliberately, run with a persistent database (Postgres) and queue mode if load grows, put it behind HTTPS and SSO, restrict the webhook path by network or IP allow-list, and rotate `N8N_SHARED_SECRET` (support two active secrets during rotation). Replace the mock "send" nodes with real email/SMS and move credentials into n8n credentials.
- **Reminders:** per-user notification preferences and consent, a cap on reminders per loan, timezone-aware due dates (dates are currently UTC `YYYY-MM-DD`).
- **Convex:** separate dev/prod deployments with CI deploys, pagination instead of `take(100)` lists, rate limiting on `loans.request`, audit log of approvals, and a scheduled cleanup of old reminders. A Convex cron could replace n8n for this simple job; n8n is kept here as the requested orchestration layer.
- **Clerk:** production instance and custom domain, enforce MFA for admins, webhook sync for user deletion (GDPR erase), and a real admin UI for granting Trusted Lender and roles.
- **Observability:** alerting from the n8n error workflow (Slack/email), Convex log streaming, uptime check on the HTTP endpoints.
- **App:** edit-tool UI, image uploads, accessibility pass, e2e tests (Playwright) on top of the function-level tests.
