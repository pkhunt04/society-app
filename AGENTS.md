# Project Rules — Residential Society Maintenance

## Permanent Rules
- Build one phase at a time. Never build features I did not ask for.
- No default or hardcoded number of flats or maintenance amount, in code, database defaults or seed data. The admin adds each flat and enters its maintenance amount. Totals are calculated from that data.
- Money is `numeric(12,2)` in the database. Never use floating point for money calculations.
- Never hard delete financial records; void them with a reason.
- Every table must have Row Level Security enabled.
- Every database change is a new SQL file in `supabase/migrations`.
- The Supabase secret key is used only in server code, never in the browser.
- Members see only their own payments, plus all expenses and society totals.
- Payments settle the oldest due first; extra money is kept as advance.
- Members log in with flat number and password. No SMS OTP.
- Currency is INR, time zone is `Asia/Kolkata`.
- Keep code simple and explain your changes in plain language.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
