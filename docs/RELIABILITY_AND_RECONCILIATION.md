# Reliability and reconciliation

## What to check before rollout

1. In a private admin session open Merchant Balance. Record the time, available provider balance, expected range, unsettled treasury amount and net adjustments. Restrict access to evidence containing customer information.
2. Run `npm run wallet:diagnose` from the backend with the intended database connection. It uses a read-only transaction and reports aggregate totals. Confirm every wallet agrees with its signed entries. Agreement alone cannot establish that the pool is funded.
3. Match the provider statement to deposits, payouts, fees, treasury transfers and the original funding evidence for each adjustment. Separate demo activity from real business activity. Matching totals alone cannot establish why a difference arose. Never delete ledger history or automatically offset a gap.
4. For an insufficient-balance transfer, verify the original provider idempotency key and rule out a completed transfer first. Resolve the funding difference before an authorized operator retries the original transaction. Keep the subscription active. Do not debit the merchant a second time.
5. Keep rollout restricted if the provider is unavailable or a difference remains unexplained. Save any approved corrections and supporting evidence privately.

## Staging and release

- Use Node 24 and the committed lockfiles. Run `npm ci` separately in backend, frontend and .railway. Validate the Prisma schema and run `npm test` in backend. Build the frontend with the intended public flags and run `npm run test:mocked:prod`.
- Use a disposable local PostgreSQL 17 database named `dukapilot_test` for `npm run db:deploy` and `npm run test:postgres-integrity`. Point both database URLs at the same disposable instance. The CI restore step dumps this test service into a second database and compares migration, shop, sweep and transaction counts. A real backup recovery exercise still needs a private isolated environment.
- Rehearse the deployment in staging. Migration `20261214000100_payment_sweeps` adds check history. Migration `20261214000200_supplier_invoice_due_date` adds an optional date. Existing receipts keep a blank due date. Deploy the backend before the frontend. Verify startup logs, health, staff permissions, the admin wallet and the ability to read older receipts.
- [Railway cutover](../.railway/README.md) is a separate configuration change. Keep startup migrations on the API service. Review the effective build settings, restart policy, deployment checks and legacy configuration before cutover.
- Roll back by stopping the worker, then restoring the previous application images as needed. Leave the additive migrations in place. Older code may lack the payment safeguards, so suspend automated retries and keep payments restricted during rollback.

## Scheduled checks

The private worker uses the backend image with start command `npm run worker:payments`. Provide the same provider settings and credentials as the API, a direct session-capable PostgreSQL connection in `DATABASE_URL` and `PAYMENT_WORKER_ENABLED=true` on the worker. No public port is needed. Set `SENTRY_DSN` to enable alerts. Start with a single instance after migrations. The worker checks immediately and then about every five minutes. Never point a staging worker at production.

The GitHub schedule checks every 15 minutes using `MERCHANT_WALLET_RECONCILE_CRON_SECRET`. Deploy the updated API before enabling the matching workflow. The workflow expects an aggregate result and fails if the secret is missing, the check is busy or the result needs attention. The worker, cron and admin batch share a PostgreSQL advisory lock. Single-transaction actions still rely on the original idempotency key and guarded updates.

In the admin wallet, check the latest outcome and the last automated completion. A manual check cannot reset the automated heartbeat. After 15 minutes without completion, inspect scheduler health and database connectivity. An interrupted run can remain marked RUNNING. A review or pending result counts as a heartbeat and requires a separate investigation. Missing provider references, unmatched checkouts and insufficient funds need attention even when zero records were polled. Logs and workflow output should contain aggregate counts only.

## Merchant acceptance checks

- In Daily Close choose the local trading day. Compare customer collections with each payment channel. Check duplicate and missing references and export the CSV before leaving. Entered amounts stay in the browser page. Drawer float, expenses and supplier movements belong to the shift report.
- In Supplier Orders select products and quantities, then open Request and compare quotes. Copy the enquiry for manual sharing. Enter each supplier's unit prices and delivery charge, including zero if free. Compare total delivered prices and apply one offer. Placing the order remains a separate action. The order carries goods prices. Enter actual transport at receipt. Changing lines or quantities clears the temporary offers.
- On credit receiving, choose a supplier and enter the invoice due date. Check overdue balances separately from supplier credits. Receipt aging is measured from receipt date. The split payment form allocates to open receipts on the visible page for one supplier. Retry an interrupted submission without changing its details.
- Verify demo accounts cannot start live collections, payouts, adjustments or checkout. Admins can inspect old transactions. Confirm offline sales queued during a sync survive that sync.
- The admin growth panel uses completed Tanzania days and groups branches under the main business. Monthly plan value uses list prices for eligible paid accounts. Use confirmed receipts for actual revenue.

## Next milestones

1. Persist requisitions and quote history per branch. Add staff submission, independent approval, expiry and an auditable conversion to a single order.
2. Add named settlement statements, saved differences, explanations and manager sign-off. Reconcile opening balances before enabling balanced journal postings. Test reversals, close locks, the general ledger and trial balance before producing a balance sheet.
3. Extend payment allocation across receipt pages. Move the offline queue to transactional storage with migration and multi-tab tests. Validate production backup recovery and alert delivery separately from synthetic CI checks.
