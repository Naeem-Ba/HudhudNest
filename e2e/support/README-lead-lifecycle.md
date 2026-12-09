# Isolated local stack for e2e/lead-lifecycle.spec.ts

Synthetic data only. Never point this at Staging or Production.

1. API repo: create an empty database `hudhudnest_e2e`, point `ConnectionStrings__DefaultConnection` at it, and run
   `dotnet run --project tools/HudhudNestApi.Migrator` (DOTNET_ENVIRONMENT=Testing).
2. Start the API on port 5099 with the same connection string plus `Leads__TrackingKeys__1` (32+ random characters),
   `Leads__MinFillMilliseconds=300`, `Leads__EscalationJobEnabled=false`, `Leads__MaxPerClientHour=1000`,
   `Leads__ChallengeAfterPerClientHour=1000`, `Leads__MaxPerPhoneDay=50`.
3. `python3 e2e/support/seed-local-lead-stack.py` (same connection string in the environment) writes `/tmp/e2e/accounts.json`
   with a random password and tokens for one admin and two office owners.
4. `npm run build:prod`, then `node e2e/support/serve-dist.mjs` (serves dist/HudhudNest/browser on 4310).
5. `E2E_ACCOUNTS_FILE=/tmp/e2e/accounts.json npx playwright test -c e2e/support/playwright.local.config.ts lead-lifecycle`
   (the config uses the pre-installed Chromium at /opt/pw-browsers/chromium; adjust the path on another machine).
