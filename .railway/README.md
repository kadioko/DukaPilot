# Railway backend configuration

`railway.ts` is a backend-only Railway Infrastructure as Code partial. It does
not manage the database, volumes, or service variables. It was generated from
the existing backend configuration and must be planned before each apply.

## Production configuration

On 2026-12-20 the DukaPilot API switched to the Railway IaC partial. The pinned
plan enabled GitHub checks and cleared the custom build command. The follow-up
plan showed no drift. The Dockerfile installs dependencies with `npm ci`.
The startup script applies database migrations. A separate payment worker
would require its own service configuration.

## Updating the service

1. Install the SDK with `npm ci` in `.railway` and confirm the selected Railway
   project and environment. Run `railway config plan --out <local-plan>`.
2. Check that the plan changes only the intended API settings. Apply the
   reviewed plan with `railway config apply --plan <local-plan> --yes`. Keep the
   plan and local migration snapshots outside Git.
3. Run `railway config plan --detailed-exit-code` to check for drift. Verify the
   effective deployment uses the Dockerfile, `node scripts/migrate-and-start.js`,
   the `/health` check and `ON_FAILURE` with five retries. Inspect startup
   results and run the production monitor.
4. If a deployment fails, restore the last healthy deployment and revert the
   service configuration through a reviewed Railway plan. Leave the database
   and applied migrations in place.

On Windows, if `railway config plan` incorrectly reports that the installed
CLI is too old, the SDK may be unable to locate `railway.exe`. In the current
PowerShell session, set `$env:_` to the full path of the installed Railway CLI
executable and retry. Do not print or commit credentials or variable values.

Railway IaC is evaluated and applied using the CLI; committing this file alone
does not apply it. See https://docs.railway.com/infrastructure-as-code for the
current migration procedure and cutoff.
