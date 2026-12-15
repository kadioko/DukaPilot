# DukaPilot Staff Access Guide

When an owner adds a staff member, they enter the staff member's phone number. Tanzanian mobile formats `06...`, `07...`, `255...`, and `+255...` all work at sign-in and PIN recovery; common spaces, parentheses, and hyphens are accepted. Older accounts stored in local or international format are looked up using equivalent forms. If conflicting legacy accounts use the same number, contact support for an account review rather than guessing which account to use. If no PIN is entered, the first PIN is `1234`. The staff member should sign in and change it immediately in **Settings > Change PIN**. Never share a PIN or verification code.

The language selected explicitly on the public sign-in screen is saved to that account after successful authentication. Otherwise, the account's saved language is used. New registrations save the selected language. Signed-in users can update it in the menu or Settings; if saving fails, retry when connected. Staff language choices affect their own login, not the owner's.

## Plan limit

- **Basic:** one active staff member in addition to the owner. Deactivate that staff account before activating or adding a different one.
- **Pro:** unlimited active staff members.
- The 14-day trial includes the Pro staff capability.

## Roles

| Role | Default access | Best for |
| --- | --- | --- |
| Owner | Sales, stock, staff, reports, expenses | A trusted senior person running the whole shop |
| Manager | Sales, stock, staff, reports, expenses, and team-shift review/close | Day-to-day shop manager |
| Cashier | Sales, POS, their own Daily Close session when Sell is enabled | Counter cashier |
| Stock Clerk | Inventory, stock adjustments, barcode labels, stock count | Storekeeper or stock assistant |

The owner can fine-tune permissions per individual after creating them. Deactivating a staff member immediately blocks their next authenticated request and future login.

**Record expenses** is separate from **Reports**. Staff with only Record expenses can view and enter expense records, expense totals, period comparisons, and spending categories. They do not receive sales totals, sales-to-expense ratios, gross or net profit, or other report analytics. The API omits those fields and skips the sales/profit queries unless the user is the owner or has Reports. Grant Reports only when the staff member should see business-wide financial performance.

**Manage scheduled expenses** is a separate, opt-in permission for staff who also have **Record expenses**. It allows them to view, schedule, confirm as paid, edit, and stop recurring expense reminders. Without it, the Expenses page does not return or show schedule details, and schedule actions are blocked by the API. Turning off Record expenses also turns off schedule access. Schedules are reminders, not paid transactions; staff with this permission still do not receive Reports-only sales or profit figures. The business owner always retains access to all schedules.

## Read-Only Access

When creating a staff login, choose **Initial access > Stock view only** for someone who should search inventory and filter low stock, out-of-stock, and expiring products without changing stock or seeing prices. Choose **Price view only** for a searchable **Sale prices** list showing retail and wholesale prices without checkout, buying costs, or stock quantities. These presets select the cashier role and explicitly disable other operational and financial permissions. To configure an existing staff member, enable **View stock only** or **View sale prices** and turn off any other permissions they should not retain. Permissions combine: granting **Sell**, **Stock**, or **Reports** separately adds their normal capabilities. The read-only permissions are off for existing staff until the owner grants them.

Staff with **Sell** see the listed retail and wholesale prices needed to sell, but not buying cost unless they also have **Reports**. The owner's **Settings > Sale prices > Allow price changes at checkout** applies across the business and is off by default. When enabled, a seller can change the unit price for that sale only using comma-formatted whole TZS; it does not change the product or catalog price. Only the owner can change this setting.

For saved services, owners and staff with **Manage Stock** can add or edit the name and selling price under **Inventory > Services**; staff with **Sell** can add services to a sale. The Services API only exposes estimated costs to users with **Reports**. A stock-only viewer needs an additional sales, price-view, or stock-management permission to access the services list. See [Services in POS](./POS_SERVICES.md).

To remove a staff login, deactivate the member first, then choose **Delete
login** and confirm. This removes the login credentials and frees the phone
number for reuse; it does not erase sales, shift, or audit history. See
[Product Promotions and Staff Login Removal](./PRODUCT_PROMOTIONS_AND_STAFF_REMOVAL.md).

Staff with **Manage Staff** can manage logins in their branch when the target account’s permissions are within their own. Only the owner can grant broader access or manage a staff account labeled Owner.

## Accounting and purchasing access

| Action | Access |
| --- | --- |
| Accounting books, statement imports and matching, suspense postings, automatic posting, journal changes, period locks and financial statement exports | Business owner for their own branch |
| Collection review and sign-off | Owner, or assigned staff with Manage team shifts and Reports. The person who saved a review needs a different authorized reviewer to sign it off. |
| Supplier orders, requests and receiving | Owner, or assigned staff with Manage Stock and Reports |
| Change purchasing controls or decide a purchase request | Business owner. Staff see their own requests within their assigned branch. |
| Resolve a subscription payment report | Platform administrator |

An owner can require approval for each staff order or set a goods-value limit for direct orders. A separate branch setting can require staff to match a supplier order when receiving stock. See [Supplier Purchasing and Payables](./SUPPLIER_PURCHASING_AND_PAYABLES.md).

## Cashier Daily Close

When a cashier has **Sell** permission, they can open a Daily Close cash session, record the opening cash, and close only their own session. DukaPilot reconciles that session's cash sales, cash debt collections, and cash expenses against the amount they count in the drawer. A cashier cannot close another staff member's session.

In Sales History, staff without **Reports** permission see only sales recorded by their own staff account. The owner sees all business sales. Granting **Reports** lets a staff member see the full sales history and operational reporting; keep it disabled for cashiers who should not see the owner's figures.

Sales History can be searched by receipt number, customer name, or phone, and filtered by date range, payment method, and sale status. Filters apply to the paginated results; clearing them restores the default history view.

Each cashier's shift is a separate drawer. If an owner also sells, the owner opens a separate shift; the two cash totals never mix. Owners can always view and close every active team shift. An owner may also tick **Manage team shifts** for a trusted manager; that permission reveals all team shifts and permits review/close after the manager physically counts that staff drawer. It can work without **Sell**, but that supervisor cannot open a personal sales drawer unless **Sell** is also enabled. It does not grant business reports, stock, staff administration, or other permissions by itself.

Staff without **Reports** still do not receive buying cost, sales totals, profit, margin, or shop-wide financial analytics, even if they have **Record expenses**. Expense-only figures are available so authorized staff can record and review expenses.
The detailed **Analytics > Purchases** report is also report-protected; do not
grant it to a cashier who should not see business financial data.
Recording stock receipts exposes supplier purchase costs and landed unit costs,
and supplier orders include unit prices and order totals, so both workflows
require **Stock** and **Reports**. Supplier Balances also requires both
permissions because it exposes liabilities, payments, credits, and aging. Stock
staff without Reports can still use inventory stock adjustments to record
quantities received without accessing purchase amounts or supplier balances.

**Correct stock/receipts** is a separate permission and is off for existing
staff until the owner grants it. With **Stock**, it permits reasoned reversal
of eligible manual entries in Stock History. Correcting a receiving receipt
also requires **Reports**, because that can change purchase and supplier
balances. Neither action deletes its original record. See
[Stock and receiving corrections](./STOCK_CORRECTIONS.md).

## AI Assistant (Pro)

On an active **Pro** plan, the owner can tick **Use AI Assistant** for each individual staff member. It is off by default and does not grant any other permission.

- Owners and staff with **Reports** can receive the full business AI view.
- A staff member can ask about upcoming expense schedules only when both **Record expenses** and **Manage scheduled expenses** are enabled; schedule access alone does not grant profit or sales analytics.
- A Stock Clerk with AI can receive stock-only prompts, without sales, buying prices, profit, debts, or expense data.
- A Cashier with AI receives only safe POS guidance. They cannot see sales amounts, profit, debts, expenses, or business performance unless the owner separately grants **Reports**.

Turning off the AI tick removes the Assistant from that staff member's navigation and blocks the AI API immediately on their next request.

## Share With Staff

"Open dukapilot.com and log in with your phone number. You can write it as 07..., 255..., or +255.... Your first PIN is 1234 unless the shop owner gave you another PIN. After logging in, open Settings and change your PIN."
