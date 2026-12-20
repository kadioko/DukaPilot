# Reliability and reconciliation

## What to check before rollout

1. In a private admin session open Merchant Balance. Record the time, available provider balance, expected range, unsettled treasury amount and net adjustments. Restrict access to evidence containing customer information.
2. Run `npm run wallet:diagnose` from the backend with the intended database connection. It uses a read-only transaction and reports aggregate totals. Confirm every wallet agrees with its signed entries. Agreement alone cannot establish that the pool is funded.
3. Match the provider statement to deposits, payouts, fees, treasury transfers and the original funding evidence for each adjustment. Separate demo activity from real business activity. Matching totals alone cannot establish why a difference arose. Never delete ledger history or automatically offset a gap.
4. For an insufficient-balance transfer, verify the original provider idempotency key and rule out a completed transfer first. Resolve the funding difference before an authorized operator retries the original transaction. Keep the subscription active. Do not debit the merchant a second time.
5. Keep rollout restricted if the provider is unavailable or a difference remains unexplained. Save any approved corrections and supporting evidence privately.

## Staging and release

- Use Node 24 and the committed lockfiles. Run `npm ci` separately in backend, frontend and .railway. Validate the Prisma schema and run `npm test` in backend. Build the frontend with the intended public flags and run `npm run test:mocked:prod`.
- Use a disposable local PostgreSQL 17 database named `dukapilot_test` for `npm run db:deploy` and `npm run test:postgres-integrity`. Point both database URLs at the same disposable instance. The CI restore step dumps this test service into a second database and compares migration, shop, sweep and transaction counts. Use the local isolation script for a production archive recovery drill. See [Operations runbook](./PRO_OPERATIONS_RUNBOOK.md).
- Rehearse the deployment in staging. Migration `20261214000100_payment_sweeps` adds check history. Migration `20261214000200_supplier_invoice_due_date` adds an optional date. Existing receipts keep a blank due date. Migration `20261214000300_branch_controls` adds opt-in order approval, request history and collection comparisons. Migration `20261214000400_manual_journal` adds branch journals and closing dates. Deploy the backend before the frontend. Verify startup logs, health, staff permissions, the admin wallet and the ability to read older receipts.
- Railway uses Infrastructure as Code for the API service. Keep startup migrations on the API service and verify the effective builder, health check and restart policy after a configuration change. See the [Railway service guide](../.railway/README.md).
- Roll back by stopping the worker, then restoring the previous application images as needed. Leave the additive migrations in place. Older code may lack the payment safeguards, so suspend automated retries and keep payments restricted during rollback.

## Scheduled checks

The private worker uses the backend image with start command `npm run worker:payments`. Provide the same provider settings and credentials as the API, a direct session-capable PostgreSQL connection in `DATABASE_URL` and `PAYMENT_WORKER_ENABLED=true` on the worker. No public port is needed. Set `SENTRY_DSN` to enable alerts. Start with a single instance after migrations. The worker checks immediately and then about every five minutes. Never point a staging worker at production.

The GitHub schedule checks every 15 minutes using `MERCHANT_WALLET_RECONCILE_CRON_SECRET`. Deploy the updated API before enabling the matching workflow. The workflow expects an aggregate result and fails if the secret is missing, the check is busy or the result needs attention. The worker, cron and admin batch share a PostgreSQL advisory lock. Single-transaction actions still rely on the original idempotency key and guarded updates.

In the admin wallet, check the latest outcome and the last automated completion. A manual check cannot reset the automated heartbeat. After 15 minutes without completion, inspect scheduler health and database connectivity. An interrupted run can remain marked RUNNING. A review or pending result counts as a heartbeat and requires a separate investigation. Missing provider references, unmatched checkouts and insufficient funds need attention even when zero records were polled. Logs and workflow output should contain aggregate counts only.

## Merchant acceptance checks

- In Daily Close choose the local trading day. Compare customer collections with each payment channel. Check duplicate and missing references and export the CSV before leaving. Save all six amounts with an explanation of differences. A second manager with the required permissions or the owner can sign off the latest comparison if totals still match. The latest 20 records for the day are displayed. The source totals can change after sign-off. Drawer float, expenses and supplier movements belong to the shift report.
- In Supplier Orders select products and quantities, then open Request and compare quotes. Copy the enquiry for manual sharing. Enter each supplier's unit prices and delivery charge, including zero if free. Compare total delivered prices and apply one offer. Placing the order remains a separate action. The order carries goods prices. Enter actual transport at receipt. Changing lines or quantities clears temporary offers. Staff can use Request approval to preserve the selected offer and competing quotes together in the branch history. Direct orders store only the selected goods prices.
- On credit receiving, choose a supplier and enter the invoice due date. Check overdue balances separately from supplier credits. Receipt aging is measured from receipt date. The split payment form allocates to open receipts on the visible page for one supplier. Retry an interrupted submission without changing its details.
- Verify demo accounts cannot start live collections, payouts, adjustments or checkout. Admins can inspect old transactions. Confirm offline sales queued during a sync survive that sync.
- The admin growth panel uses completed Tanzania days and groups branches under the main business. Monthly plan value uses list prices for eligible paid accounts. Use confirmed receipts for actual revenue.

## Branch controls and accounting books

- Under Supplier Orders, owners can enable approval per branch. Staff need both stock and reporting access. When enabled, staff must submit requests for new supplier orders. The owner can approve and create a pending order or reject with a reason. Confirm the supplier, quantities, agreed prices, delivery and validity before approving. The request snapshot stays private. Only the approved order becomes visible to the supplier. The workflow does not gate standalone stock receipts.
- The owner opens Accounting books under Daily Close. Each branch starts with manual entries. Each posting has one debit and one credit of the same amount. The balance sheet includes cumulative journal income less expenses in equity. Reverse incorrect manual entries with a reason. Reversals are new entries. Locking a completed day prevents changes to that journal period and cannot be undone on this screen. Operational records remain open.
- Offline sales use IndexedDB per business, branch and actor. Scoped legacy entries are imported before sync. The original client reference is retained for retries. Make sure each device is synced before clearing browser storage or downgrading the client. An older client cannot read a new IndexedDB queue. Reconcile manually if a record is missing its client reference. Do not copy customer data between accounts.

## Admin payment review

The overview shows the newest four open or in-progress billing reports. Open reports shows billing history. Filter by Open or In Progress and search by business, phone or reference. A report is a merchant's claim. Check the actual receipt against payment history, including date, amount, method, business and full reference. An active subscription could relate to another transaction.

- For a previously handled receipt, choose Resolve without renewal. No subscription or payment row changes.
- For a separate verified payment, choose Review payment. Check the linked shop, plan, duration, amount, branch slots, payment method and reference. Record payment & resolve report saves the payment, access and resolution together. A reused reference leaves a separate report open for review.
- If evidence is missing, mark contacted and ask for the receipt. Reject only a confirmed invalid report. Resolve each report separately. Never create a reference from a report number.

## Automatic posting rollout

Apply the migration before deploying the API. Prisma schema push alone does not install PostgreSQL triggers. In a test branch first, sync every device and reconcile opening cash, bank, mobile money, stock, outstanding customer and supplier balances, deposits and equity. In Daily Close → Accounting books, choose Set up automatic posting. For an empty journal, check each suggested amount against the actual balances and enter the remaining amounts. Inventory uses the current buying price of active stock. Verify any refunds due from suppliers. Blank fields count as zero. The difference between assets and liabilities posts to owner capital. Opening entries and activation save together. In an existing journal, check the trial balance and add any missing entries manually before turning on automatic posting. The wizard will preserve all existing entries. A stale preview may require another review. Activation is per branch and cannot be switched off from the UI. No historical import runs.

| Source | Debit | Credit |
| --- | --- | --- |
| Completed sale | Cash, bank, mobile money or receivables | Sales and any explicit quote tax due |
| Stocked sale line | Cost of sales at recorded buying price | Inventory |
| Quote advance | Payment account | Customer deposits |
| Converted advance | Customer deposits | Receivables for partial settlement, or sales and tax for full settlement |
| Received stock | Inventory at landed cost | Supplier payables |
| Initial or later supplier payment | Supplier payables | Payment account |
| Paid expense | Expenses | Payment account |
| Customer debt collection | Payment account | Receivables |

Postings share the source transaction and its retry controls. Correct automatic entries in the original workflow. Voids, refunds, supplier credits, verified expense changes and corrections append adjustments. A restocked return restores cost only for units actually returned to inventory. An expense awaiting date review posts after review. The journal uses East Africa dates. A backdated posting appears no earlier than activation or the first unlocked day, with its original date in the memo.

Reconcile manually any pre-activation expense changes, old sale voids, standalone opening debt principal, non-receipt inventory adjustments, service costs, tax adjustments on returns, and wallet activity. Check new standalone debt payments against a recorded receivable. Record supplier credit adjustments for stock already sold in the appropriate expense account as needed. Do not post an order as a purchase before stock arrives.

## Owner financial statements

Open Daily Close → Accounting books → Financial statements. The period defaults to the current month through today in Tanzania. Choose inclusive dates, then download the same figures as a PDF or an Excel workbook. The source is the journal. Automatic posting never imports earlier activity. Verify any historical figures that rely on manual entries.

- Profit and loss covers activity within the selected period. The balance sheet and trial balance include everything through the end date.
- Cash flow combines cash, bank and mobile money. Transfers between these accounts are excluded. The setup wizard supplies opening funds. Manual entries against capital, drawings, retained earnings or loans count as financing. Equipment activity counts as investing. Other cash movements count as operating.
- Customer and supplier aging always uses current balances and days past the due date. Undated balances and supplier credits are separate. When the selected period ends today, compare today's balances with the journal. Investigate differences before locking the period.
- Eligible owners can combine the main shop and active branches. These totals include transactions between branches. Check each branch's activation date, especially when only some branches have enabled automatic posting.

## Procurement controls

The branch owner opens Supplier orders → Purchase requests. The owner can require approval for all staff orders, set a limit per order based on goods value, and require staff to match an order when receiving stock. These settings apply to the selected branch and start off. Test orders below, at and above the limit and verify that a staff member cannot change branch policies or approve a request. Verify that retrying a successful receipt still returns the original receipt.

The request can be opened in WhatsApp with the selected supplier or copied. The buyer sends it. Store optional valid-through dates when entering quotes and verify that a selected expired quote is blocked at submission and approval. The expiry date is inclusive in Tanzania.

## Bank and mobile-money reconciliation

In **Daily Close → Accounting books → Statement reconciliation**, choose the branch and the Bank or Mobile money ledger account. Download the CSV template. Use one consolidated statement per ledger account and stable unique references. Use YYYY-MM-DD dates and whole TZS, with negative amounts for outflows. Each CSV can contain up to 2,000 rows. Re-importing the same reference, date and amount skips the existing line. Conflicting amounts or dates stop the import.

A suggested match uses the amount, direction and a seven-day window. An exact available provider reference ranks first. Verify the source before confirming the link. A match changes reconciliation status and leaves the ledger unchanged. Enter the statement closing balance to see the difference before timing adjustments. Review unmatched entries and timing differences against the original statement. Exclude a genuine duplicate or non-transaction row with a reason. Restore the line if needed.

Post to suspense only when a real movement is missing from the ledger. Unidentified inflows use the suspense liability account and unidentified outflows use the suspense asset account. A confirmed later classification transfers the balance out of suspense. Use the source workflow for customer debts, supplier invoices, stock or another movement that needs an operational record. Reverse a suspense posting if a separate source entry is required. Post adjustments on open dates and keep the receipt evidence. Suspense movements appear as unclassified cash flow at their original posting date. See [ACCA guidance on suspense accounts](https://www.accaglobal.com/gb/en/student/exam-support-resources/foundation-level-study-resources/ffa/ffa-technical-articles/suspense-accounts-error-correction.html).

Owners can reconcile their selected branch. Validate signed-out access, staff access, cross-branch requests, retry behavior, previously matched entries, and period locks before a rollout. The import handles normalized CSV. Direct bank and provider feeds, separate subaccounts and batch settlement matching remain future enhancements.

## Phase closeout

- Production archive recovery passed in an isolated PostgreSQL container. A matching manifest and the restored schema, core tables and accounting triggers were verified.
- The synthetic merchant pilot verified opening balances, a bank sale and a mobile-money sale, statement matching, suspense clearing, financial statements and a locked period.
- A bounded production read check and a larger local synthetic read drill passed. The backend Sentry alert drill reached the configured email inbox.

## Next milestones

1. Verify supplier portal quote requests with participating buyers and suppliers.
2. Onboard the first consenting merchant after their owner verifies balances. Run their first statement reconciliation and extend discrepancy checks to physical stock.
3. Repeat archive recovery, alert and bounded read checks on the runbook schedule. Use a dedicated test environment for capacity testing.
