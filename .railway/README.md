# Railway backend configuration

`railway.ts` is a backend-only Railway Infrastructure as Code partial. It does
not manage the database, volumes, or service variables. It was generated from
the existing backend configuration and must be planned before each apply.

## Migration status

The old `backend/railway.toml` is still in use. On 2026-12-07 the new settings
were applied and Railway redeployed successfully, but the migration is not
complete: a subsequent IaC plan still reports the builder as `DOCKERFILE` while
the service API reports `NIXPACKS`. Do not remove the old file or repeatedly
apply the plan until this discrepancy is understood and a fresh plan is clean.
Railway migration status
reported no explicitly configured file path; the legacy file is automatically
detected at the backend service root. Recheck this before rollout: the latest
deployment still records `/backend/railway.toml` as its config file.

The legacy file sets restart policy `ON_FAILURE` with five retries. The initial
generated IaC omitted that policy, and applying it reset the service setting to
10 retries. The IaC now specifies the intended policy and the service API
confirmed five retries after the second apply. Verify the effective deployment
settings as well as the service settings after every apply and deployment.

## Safe rollout

1. Commit the IaC file, package manifest, lockfile, and this guide without
   deleting `backend/railway.toml`. Install the SDK with `npm ci` in `.railway`.
2. Confirm the linked project is `dukapilot` and environment is `production`.
   Run `railway config migrate status` and `railway config plan`. If an explicit
   config path appears, follow Railway's service-scoped cutover instructions;
   do not remove the legacy file while that path is set.
3. Check the plan again immediately before applying. Stop if it changes other
   services, variables, volumes, domains, or resources, or contains deletions.
   Apply only the reviewed backend changes, without destructive flags.
4. Set the backend restart policy to `ON_FAILURE` and five retries in Railway.
   Verify the builder, build command, start command, health check and region
   against the existing deployment. In particular, retain
   `node scripts/migrate-and-start.js` and its migration database URL behavior.
5. Only once the new settings are applied and verified, remove the old TOML
   in a separate commit and deploy the backend. Auto-detection otherwise keeps
   the old file in control. Check the new deployment's effective settings,
   migration/startup logs, `/health`, and a normal application request.
6. If the rollout fails, restore the previous deployment and the legacy file;
   if an explicit config-file path was cleared, use the saved cutover snapshot
   as described by Railway. Never roll back or alter customer database data as
   part of this configuration change.

On Windows, if `railway config plan` incorrectly reports that the installed
CLI is too old, the SDK may be unable to locate `railway.exe`. In the current
PowerShell session, set `$env:_` to the full path of the installed Railway CLI
executable and retry. Do not print or commit credentials or variable values.

Railway IaC is evaluated and applied using the CLI; committing this file alone
does not apply it. See https://docs.railway.com/infrastructure-as-code for the
current migration procedure and cutoff.
