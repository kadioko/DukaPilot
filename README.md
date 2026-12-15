# DukaPilot — Merchant OS for Tanzania

> **Merchant operating system for informal retailers in Tanzania, with focused category-aware workflows where they add real value.**
> Track stock, record sales, order from suppliers, and grow your business — all in Kiswahili, from your phone.

---

## Why DukaPilot

Subscription payment paths and nTZS launch requirements are documented in
[Subscription payments](docs/subscription-payments.md). The owner-only nTZS
checkout sends a mobile-money prompt and activates a verified subscription
directly into DukaPilot treasury, without exposing provider credentials or
requiring a manual payment reference.
An owner with enough Merchant Balance can also activate or renew directly from
Billing without starting another mobile-money collection.

Tanzania has over **1 million informal operators** in Dar es Salaam alone, with wholesale/retail as the single largest segment. These merchants lose money every day from:

- Stockouts they never saw coming
- Cash they cannot reconcile
- Suppliers they can only reach by walking to the market
- Records kept in notebooks that get lost

Mobile money adoption is strong and growing. The infrastructure exists. What is missing is a tool built for how these merchants actually work — in Kiswahili, on a basic smartphone, with no training required.

DukaPilot starts as **software + payments + procurement**, then layers working-capital financing later once trust and compliance are established.

---

## Live Production

- **Frontend:** [https://www.dukapilot.com/](https://www.dukapilot.com/)
- **Backend API:** [https://dukapilotproduction.up.railway.app/api](https://dukapilotproduction.up.railway.app/api)
- **Health:** [https://dukapilotproduction.up.railway.app/health](https://dukapilotproduction.up.railway.app/health)
- **Status:** [https://dukapilotproduction.up.railway.app/status](https://dukapilotproduction.up.railway.app/status)
- **Email:** Mailtrap for outbound app email; ImprovMX for inbound forwarding on `dukapilot.com`
- **Error monitoring:** Backend Sentry alerts are live; see [docs/SENTRY_MONITORING.md](./docs/SENTRY_MONITORING.md)
- **Launch playbook:** [docs/LAUNCH_PLAYBOOK.md](./docs/LAUNCH_PLAYBOOK.md)
- **Shop operations:** [docs/OPERATIONS_UPGRADE.md](./docs/OPERATIONS_UPGRADE.md) - Daily Close, Receive Stock, receipt sharing/printing, QR ordering, and branch operations
- **Owner reports:** [docs/OWNER_REPORTS_GUIDE.md](./docs/OWNER_REPORTS_GUIDE.md) - Sales vs collections, cost coverage, profit definitions, date ranges, branch comparisons, and exports
- **Accounting and procurement:** [Owner Reports Guide](./docs/OWNER_REPORTS_GUIDE.md), [Supplier Purchasing and Payables](./docs/SUPPLIER_PURCHASING_AND_PAYABLES.md), and [Staff Access Guide](./docs/STAFF_ACCESS_GUIDE.md)
- **Purchase analytics:** [docs/PURCHASE_ANALYTICS.md](./docs/PURCHASE_ANALYTICS.md) - Received-stock totals, landed cost, supplier/payment filters, receipt history, CSV export, and accounting treatment
- **Scheduled offers and staff removal:** [docs/PRODUCT_PROMOTIONS_AND_STAFF_REMOVAL.md](./docs/PRODUCT_PROMOTIONS_AND_STAFF_REMOVAL.md) - Product promotion windows and removing a staff login without erasing history
- **Public catalog:** [docs/PUBLIC_CATALOG_GUIDE.md](./docs/PUBLIC_CATALOG_GUIDE.md) - Shop publishing, product visibility, scheduled offers, and troubleshooting
- **Staff access:** [docs/STAFF_ACCESS_GUIDE.md](./docs/STAFF_ACCESS_GUIDE.md) - Staff roles, permissions, sales-history visibility, and Daily Close shifts
- **Restaurant and bar guide:** [docs/RESTAURANT_AND_BAR_GUIDE.md](./docs/RESTAURANT_AND_BAR_GUIDE.md) - Ingredient receiving, food preparation batches, yield/waste, portion costing, and packaged-drink stock
- **Farm Operations:** [docs/FARM_OPERATIONS.md](./docs/FARM_OPERATIONS.md) - Crop, livestock, and mixed-farm setup; plots, crop cycles, inputs, harvest-to-stock, livestock production, staff privacy, cash rules, and farm AI boundaries
- **Barcode and labels:** [docs/BARCODE_MANAGEMENT.md](./docs/BARCODE_MANAGEMENT.md) - Product codes, camera/HID scanning, label templates, browser/PDF labels, and safe raw-printer output
- **Label printing operations:** [docs/LABEL_PRINTING.md](./docs/LABEL_PRINTING.md) - Printer-independent templates, ZPL/TSPL/EPL/ESC-POS output, product code handling, and hardware approval
- **Local print bridge:** [dukapilot-print-bridge/README.md](./dukapilot-print-bridge/README.md) - Loopback-only LAN/raw-TCP setup for approved local printer profiles
- **Quotations:** [docs/QUOTATIONS.md](./docs/QUOTATIONS.md) - Service/project estimates, privacy, accounting rules, deployment checks, and the live demo quotation pipeline
- **Services in POS:** [docs/POS_SERVICES.md](./docs/POS_SERVICES.md) - Setup, direct service sales, refunds, permissions, cost coverage, and current limits
- **Merchant Balance:** [docs/MERCHANT_BALANCE_WALLET.md](./docs/MERCHANT_BALANCE_WALLET.md) - Pooled nTZS settlement, isolated business ledgers, safe deposits/withdrawals, fees, and reconciliation
- **Latest production verification:** [docs/PRODUCTION_VERIFICATION_2026-09-27.md](./docs/PRODUCTION_VERIFICATION_2026-09-27.md) - Treasury settlement backfill, wallet/billing safeguards, complete CI evidence, and live nTZS reconciliation proof
- **Scaling and Redis:** [docs/SCALING.md](./docs/SCALING.md) - Catalog paging, dashboard history cache, and the optional shared rate-limit setup for multiple Railway instances
- **Railway Pro operations:** [docs/PRO_OPERATIONS_RUNBOOK.md](./docs/PRO_OPERATIONS_RUNBOOK.md) - Upgrade checklist, backup/restore drills, production monitoring, Sentry review, and incident evidence
- **Railway Hobby local backups:** [docs/LOCAL_RAILWAY_HOBBY_BACKUPS.md](./docs/LOCAL_RAILWAY_HOBBY_BACKUPS.md) - Verified local PostgreSQL archives, daily Windows scheduling, retention, and restore drills without saving Railway credentials locally
- **Field sales kit:** [docs/FIELD_SALES_KIT.md](./docs/FIELD_SALES_KIT.md)
- **Product test gate:** [TESTING.md](./TESTING.md)
- **Android release build:** [docs/ANDROID_RELEASE_BUILD.md](./docs/ANDROID_RELEASE_BUILD.md)
- **Play Data Safety record:** [docs/PLAY_CONSOLE_DATA_SAFETY.md](./docs/PLAY_CONSOLE_DATA_SAFETY.md)
- **Deletion-process test:** [docs/DATA_DELETION_REQUEST_TEST.md](./docs/DATA_DELETION_REQUEST_TEST.md)
- **Marketing assets:** [marketing/README.md](./marketing/README.md)
- **Official logo URLs:** [docs/BRAND_ASSETS.md](./docs/BRAND_ASSETS.md) - stable public PNG, SVG, and JPG links plus logo usage rules

The production URLs above identify the live services; repository features and
guides describe the checked-out code and are not deployment confirmation. For
each release, verify the required Railway migrations/backend and Vercel frontend
deployment using [TESTING.md](./TESTING.md) before telling merchants a change is
live.

---

## What DukaPilot Does

### For Merchants (Wafanyabiashara)

| Feature | Description |
| --- | --- |
| **Inventory tracking** | Add products, set buying/selling/wholesale prices, search/filter inventory, and review paginated stock-movement history |
| **Receive stock with true cost** | Record supplier, invoice, items, transport and other costs; DukaPilot allocates landed cost and preserves stock history |
| **Scheduled product offers** | Set an owner-managed retail price for a start/end window; POS/catalog apply it during the offer without changing wholesale or historical transaction prices |
| **Food preparation and recipe costing** | Turn ingredient stock into prepared portions with saved recipes, actual yield, waste, direct cooking costs, and an audited cost per plate or portion; packaged drinks stay normal barcode inventory |
| **Farm operations** | For crop, livestock, and mixed farms: record fields and crop cycles; use seed, fertilizer, labour, transport, or irrigation against a crop; harvest into dedicated sellable stock; or manage flocks, pens, herds, production, and output packing; keep direct farm cash costs in Daily Close once |
| **Low-stock alerts** | Instant badge + dashboard alert when any product hits minimum stock |
| **POS / Sales entry** | Record sales by product, quantity, and payment method |
| **Debt tracking** | Credit sales automatically create receivables; repeat customers are grouped by phone with Outstanding/All/Paid filters and paged history. Collections record the payment method and optional reference as dated payment records, with retry-safe confirmation |
| **Expense tracking** | Overview-first expense ledger with Cash/M-Pesa/Bank payment methods, notes, search and date/category/vendor filters, edit/delete controls, duplicate-entry warning, and monthly templates that record only when a merchant confirms the payment |
| **Staff roles** | Basic includes one active staff member; Pro includes unlimited staff. Live permissions and deactivation are enforced on every request, including sell, stock, expense-entry, and report visibility |
| **Billing page** | Merchants can see plan status, pay through official Lipa numbers with manual reference review, use nTZS mobile-money checkout, or activate automatically from a sufficient Merchant Balance |
| **Subscription controls** | Admin can extend trials, mark manual M-Pesa payments, activate plans, and suspend shops |
| **Analytics** | Sales, collections, costs, gross/net profit, product/customer/staff performance, and received-stock purchases with date filters and exports |
| **Business history** | All-time business history and monthly performance trends from the dashboard |
| **Supplier ordering** | Browse shared supplier catalog products or add a shop-private supplier, import products with a chosen retail price, then order and receive stock safely |
| **WhatsApp export** | Every order generates a ready-to-send WhatsApp message in Kiswahili |
| **Daily Close / Z-report** | Cashiers open and close their own cash session; owners see every active drawer, and trusted managers can be granted team-shift review/close without access to reports or profit |
| **Receipt files and printing** | Share a receipt as WhatsApp text, PNG, or PDF, or print via the device print dialog to a paired Bluetooth thermal printer |
| **Barcodes, SKUs, and product labels** | Keep manufacturer and DukaPilot internal codes, scan either through camera or keyboard-wedge scanners, and print one scannable code per browser/PDF or ZPL, TSPL, EPL, and ESC/POS label through downloads or an approved loopback LAN print bridge |
| **One-tap reorder** | Repeat any previous order with a single button |
| **Delivery confirmation** | Supplier orders open Receive Stock so quantities, buying costs, and stock history are captured together |
| **Customer orders** | Public shop catalog; customers can place orders; merchant manages them |
| **Quotations and estimates** | Build customer-safe Kiswahili or English quotations for services, projects, labour, materials, and stock; track idempotent deposits/refunds, acceptance, revisions, Daily Close cash handling, reminders, and conversion to one sale without counting a quote as revenue |
| **Services in POS** | Create saved services in Inventory and sell them directly or alongside physical products without stock movements; unknown costs are flagged in reporting |
| **Merchant Balance** | Owner-only prepaid balance with nTZS deposits and withdrawals, an amount/phone/fee-bound confirmation, honest balance-effect history, retry-safe settlement, and atomic subscription payment without treating the debit as a shop expense |
| **Payment reconciliation** | Bank, M-Pesa, Tigo Pesa, Airtel Money, HaloPesa, Cash, Credit |
| **Settings** | Update shop name, location, category, display name, language, and PIN in one place |
| **DukaPilot AI Assistant (Pro)** | Daily command list with ranked recommendations for stock, debts, expenses, orders, accepted quotations, deposits, and expiring estimates, with why-it-matters notes, expected impact, WhatsApp-style summary, and direct action links |
| **AI action history** | Merchants can review opened, completed, and dismissed AI actions from `/assistant/history` |
| **Offline sales queue** | Sales entered during connection loss are saved locally with an idempotent reference, show sync history/errors, and retry safely when the browser comes back online |
| **PIN recovery** | "Forgot PIN?" sends a 6-digit SMS code through NextSMS for owners and active staff |
| **Language switching** | Full Kiswahili interface with an in-app English/Swahili toggle |
| **Operational alerts** | Actionable low-stock, debt, customer-order, offline-sync, and subscription notifications |
| **Catalog publishing** | Owners can publish or temporarily hide their public shop while cleaning products and prices |
| **QR shop ordering** | Published shops can share a catalog link or QR code; customers browse and place orders that appear in the merchant order queue |
| **CSV import and export** | Add up to 200 products from a guided CSV template, or download sales history and full inventory as CSV files |
| **Legal pages** | Public About, Terms, and Privacy pages with English/Swahili switching |
| **Onboarding + trust pages** | Contact, Help/FAQ, Demo accounts, a guided merchant onboarding checklist, and tracked referral links with one-week admin rewards |

### For Suppliers (Wasambazaji)

| Feature | Description |
| --- | --- |
| **Order dashboard** | See all incoming orders from merchants |
| **Status management** | PENDING → CONFIRMED → OUT_FOR_DELIVERY (merchant confirms delivery) |
| **Route view** | Group pending orders by location |
| **Performance data** | Which merchants order most frequently |

### For Admins

| Feature | Description |
| --- | --- |
| **System overview** | User, shop, product, sale, order, plan, and database-wide support counts; anonymous failed-login attempt totals and a link to Sentry for application errors |
| **Shop support workspace** | Search and page through businesses needing action, assign an admin, set a follow-up date, review branches/payments/issues/sync, and add dated notes |
| **User management** | List all users; look up any user by phone |
| **PIN reset** | Reset any user's PIN (all resets are audit-logged) |
| **Subscription desk** | Mark Basic/Pro payments, extend active plans from the current end date, remove subscriptions, and see valid-until dates |
| **Supplier verification** | Review suppliers, set verification status, add admin notes, and remove suppliers when needed |
| **AI analytics** | Track assistant actions, opened/completed/dismissed rates, and top action types |
| **Sync support** | View offline sync failures by shop/device, rename devices, and mark issues Open, Contacted, or Resolved |
| **SMS monitoring** | Platform-admin-only live NextSMS balance and recent delivery status, with masked recipients and no SMS body or PIN-code access |
| **Merchant-wallet reconciliation** | Review pooled provider funds, merchant liabilities, pending settlements, masked transaction history, and audit-logged evidence-backed corrections |
| **Audit log viewer** | Recent successful administrative actions; application errors are reviewed in Sentry |

Admin workflow and metric definitions: [docs/ADMIN_OPERATIONS.md](./docs/ADMIN_OPERATIONS.md).

---

## Revenue Model

| Stream | Target |
| --- | --- |
| Merchant subscriptions | ~300 merchants × TZS 25,000/month = **TZS 7.5M MRR** |
| Supplier subscriptions | ~20 suppliers × TZS 375,000/month = **TZS 7.5M MRR** |
| Transaction/procurement fees | % of GMV flowing through orders |
| Onboarding & training | One-time setup fees |
| **Working-capital financing** | Later stage, with BoT microfinance license or licensed partner |

**Path to TZS 25M MRR (~$10k/month):** 300 merchants + 20 suppliers + transaction fees + setup. No thousands of users needed before revenue.

---

## Launch And Growth

DukaPilot is now live, so the operating focus is activated merchants, not just signups.

**Primary launch offer:** 14-day free trial, free WhatsApp setup for early shops, then TZS 15,000/month Basic or TZS 35,000/month Pro.

**Activation definition:** a merchant adds at least 10 products, records at least 10 real sales, and returns to the app on a second day.

**Best first channels:**

- Founder-led field sales in dense retail areas such as Kariakoo, Ilala, Kinondoni, Mwenge, Sinza, Tegeta, Buguruni, and Mbagala.
- WhatsApp referrals from onboarded merchants.
- Supplier partnerships with wholesalers already serving many small shops.
- Small Facebook/Instagram tests optimized for WhatsApp messages, not generic traffic.

See [docs/LAUNCH_PLAYBOOK.md](./docs/LAUNCH_PLAYBOOK.md) for positioning, ad copy, field-sales scripts, the 30-day launch plan, and the weekly metrics scoreboard.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Backend** | Node.js 24 · Express 5 · Prisma ORM 7 |
| **Database** | PostgreSQL |
| **Frontend** | Next.js 16 · React 19 · TypeScript 6 · Tailwind CSS 4 |
| **Auth** | Secure HttpOnly session cookies (1h access + 30d refresh) · phone + PIN login · OTP PIN recovery |
| **SMS / OTP** | NextSMS production SMS with an approved DukaPilot sender ID |
| **Error tracking** | Sentry (`@sentry/node` backend and `@sentry/nextjs` browser/server monitoring live in production) |
| **Messaging** | WhatsApp deep links + Meta WhatsApp Cloud API; PIN recovery can use SMS or WhatsApp |
| **Payments** | Cash, Bank, Credit, M-Pesa, Tigo Pesa, Airtel Money, HaloPesa |
| **Charts** | Recharts |
| **Containerisation** | Docker (node:24-alpine) + Docker Compose |
| **Hosting** | Railway (backend + Postgres) · Vercel (frontend) |

---

## Authentication

- **Login:** phone number + PIN → JWT access token (1h) + `dukapilot_refresh` cookie (30d)
- **Refresh:** frontend silently renews the access token via `POST /api/auth/refresh` — no visible logout
- **PIN recovery:** "Forgot PIN?" on login screen → 6-digit NextSMS code → set a new PIN. Owners and active staff can use the same flow with `07...`, `255...`, or `+255...` phone formats.
- **Change PIN:** authenticated users can change PIN from `/settings`
- **Admin PIN reset:** admin can reset any user's PIN via `/admin` (audit-logged)
- **Registration:** collects phone, PIN, name, role (MERCHANT / SUPPLIER), shop city, district, and category
- **Merchant trial:** new merchant shops receive a 14-day free trial on registration; existing missing trial dates are backfilled by migration.
- **Plan access:** a valid trial includes all features; Basic includes core shop operations, CSV import/export, and one active staff member; Pro includes unlimited staff and AI workflows.
- **Adding many products:** read [Product CSV Import](./docs/PRODUCT_CSV_IMPORT.md) for the template columns, simple spreadsheet steps, limits, and validation rules.
- **Running the shop day:** read [Operations Upgrade](./docs/OPERATIONS_UPGRADE.md) for Daily Close, stock receiving, receipt sharing, QR ordering, and the deliberate one-shop scope.

### Security Notes

- Rate limiting is applied on all `/api/*` routes (200 requests / 15 min). Authentication limits are scoped by Railway-resolved client IP and phone number so unrelated mobile-network users do not lock each other out or spoof their way around the limit.
- Browser API calls use the same-origin `/_api` proxy and secure HttpOnly cookies. Access tokens are not stored in `localStorage`.
- All money values are stored as whole Tanzanian shillings (TZS), not floating-point values.
- Staff permissions are reloaded from the database on every authenticated request; disabling a staff account invalidates access immediately. Staff sessions always remain merchant actors and never inherit platform-admin access from the shop owner.
- Staff can be configured as a shop attendant: `canSell`, `canManageStock`, and `canRecordExpenses` may be enabled while `canViewReports` remains off. Staff without report access receive redacted buying-cost and profit fields, while owners/managers keep full financial visibility.
- Staff can instead be given read-only stock access, including low-stock and expiry filters, or read-only retail and wholesale price access without checkout or buying costs. Sellers can view wholesale prices without Reports. Owners control optional per-sale price editing in **Settings > Sale prices**, off by default; changes apply only to that sale. See [Staff Access Guide](docs/STAFF_ACCESS_GUIDE.md).
- Never commit real secrets to git — keep `DATABASE_URL`, `JWT_SECRET`, and payment credentials in environment variables only.
- OTP codes expire after 10 minutes and are single-use.
- NextSMS credentials must be verified separately in production; the production monitor does not send a real OTP. Platform admins can review current credits and recent delivery metadata at `/admin` → **SMS**. See [NextSMS PIN Recovery Setup](./docs/NEXTSMS_PIN_RECOVERY.md).

---

## Project Structure

```text
DukaPilot/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma          # Full data model
│   │   ├── seed.js                # Demo merchant + supplier data
│   │   └── migrations/            # Prisma migration history
│   ├── prisma.config.js           # Prisma 7 datasource config (read by CLI)
│   ├── scripts/
│   │   ├── seed-demo-history.js   # Guarded 30-day demo sales history
│   │   ├── migrate-and-start.js   # Railway startup: migrate then start
│   │   ├── backup.js              # Verified pg_dump custom archive + checksum manifest
│   │   ├── run-local-backup.ps1   # Railway Hobby local backup wrapper
│   │   ├── install-local-backup-task.ps1 # Daily Windows backup schedule
│   │   ├── smoke-test.js          # Production smoke checks
│   │   └── production-monitor.js  # Health/CORS/catalog/login monitor
│   ├── src/
│   │   ├── app.js                 # Express entrypoint
│   │   ├── lib/
│   │   │   ├── prisma.js          # Prisma client singleton
│   │   │   └── sentry.js          # Sentry initialisation
│   │   ├── middleware/
│   │   │   ├── auth.js            # JWT middleware
│   │   │   ├── audit.js           # Audit trail middleware
│   │   │   └── rateLimit.js       # express-rate-limit config
│   │   ├── controllers/
│   │   │   ├── auth.controller.js
│   │   │   ├── product.controller.js
│   │   │   ├── sale.controller.js
│   │   │   ├── order.controller.js
│   │   │   ├── customerOrder.controller.js
│   │   │   ├── supplier.controller.js
│   │   │   ├── stock.controller.js
│   │   │   ├── dashboard.controller.js
│   │   │   ├── export.controller.js
│   │   │   ├── settings.controller.js
│   │   │   └── admin.controller.js
│   │   ├── routes/                # One file per resource
│   │   └── services/
│   │       ├── whatsapp.service.js   # WhatsApp message builder
│   │       ├── otp.service.js        # NextSMS PIN recovery
│   │       └── nextsms-monitor.service.js # Admin-only NextSMS balance and delivery monitoring
│   ├── Dockerfile                 # node:24-alpine
│   ├── .env.example
│   └── package.json
│
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   │   ├── page.tsx               # Login / Register
│   │   │   ├── dashboard/page.tsx     # Business overview + charts
│   │   │   ├── inventory/page.tsx     # Product list, stock adjustment
│   │   │   ├── sales/page.tsx         # POS + history
│   │   │   ├── debts/page.tsx         # Customer credit / receivables
│   │   │   ├── expenses/page.tsx      # Business expense tracking
│   │   │   ├── staff/page.tsx         # Staff roles + permissions
│   │   │   ├── assistant/page.tsx     # DukaPilot AI Assistant insights
│   │   │   ├── onboarding/page.tsx    # Merchant setup checklist
│   │   │   ├── orders/
│   │   │   │   ├── page.tsx           # Supplier orders + WhatsApp
│   │   │   │   └── customers/page.tsx # Inbound customer orders
│   │   │   ├── suppliers/page.tsx     # Supplier directory
│   │   │   ├── supplier/page.tsx      # Supplier portal
│   │   │   ├── settings/page.tsx      # Shop + account settings
│   │   │   ├── admin/page.tsx         # Admin dashboard
│   │   │   ├── catalog/               # Public shop catalog (B2B2C)
│   │   │   ├── about/page.tsx
│   │   │   ├── contact/page.tsx
│   │   │   ├── help/page.tsx
│   │   │   ├── demo/page.tsx
│   │   │   ├── terms/page.tsx
│   │   │   └── privacy/page.tsx
│   │   ├── components/
│   │   │   └── layout/AppShell.tsx    # Sidebar + mobile nav
│   │   ├── instrumentation.ts         # Sentry server-side init (Next.js 16)
│   │   └── lib/
│   │       ├── api.ts                 # Typed fetch wrapper
│   │       └── i18n.ts                # Kiswahili / English translations
│   ├── instrumentation-client.ts  # Browser Sentry init and navigation tracing
│   ├── sentry.server.config.ts
│   ├── .env.example
│   └── package.json
│
└── docker-compose.yml
```

---

## Database Schema

```text
User ──────── Shop ──────────── Product ──────── StockMovement
               │                    │                 │
               ├──── Sale ──────────┘ (SaleItem)      └──── StockReceipt
               │       │                                      └──── (StockReceiptItem)
               │       └──── CashSession
               ├──── Order ──── Supplier
               │       └──── (OrderItem)
               └──── CustomerOrder
                         └──── (CustomerOrderItem)
```

**Core models:**

- `User` — merchant, supplier, or admin; identified by phone + PIN
- `Shop` — an operational location; the original shop owns the subscription and Pro can add child locations. See [branch setup and release checks](docs/BRANCHES.md). Pro includes four total locations; additional locations cost TZS 10,000/month.
- `Supplier` — can optionally have a User account (supplier portal)
- `Product` — name, optional short label name, SKU, barcode/type, buying/selling/wholesale price, stock level, minimum threshold, unit, and expiry date
- `LabelTemplate` + `PrinterProfile` + `LabelPrintJob` — shop-scoped label layouts, intended output profiles, and immutable print-job snapshots; profiles never contain printer passwords or network credentials
- `Sale` + `SaleItem` — each sale records profit per line item; supports POS and ONLINE channels
- `Debt` — customer credit balances with open, partial, paid, and cancelled statuses
- `Expense` — merchant cost tracking by category and date
- `StaffMember` — staff roster with optional PIN login and role permission flags
- `StockMovement` — full audit trail of every stock change (IN / OUT / ADJUSTMENT)
- `StockReceipt` + `StockReceiptItem` — landed-cost receiving with supplier, invoice, costs, items, and linked stock movements
- Purchase Analytics is a read-only report over `StockReceipt` and `StockReceiptItem`; it does not count draft purchase orders as received stock or create duplicate expense entries
- `CashSession` — per-cashier Daily Close opening cash, expected cash, counted cash, and variance
- `Order` + `OrderItem` — merchant-to-supplier purchase orders with status lifecycle
- `CustomerOrder` + `CustomerOrderItem` — customer-to-merchant orders from public catalog
- `AuditLog` — records significant actions with user, method, path, IP, and metadata

---

## Getting Started

### Prerequisites

- Docker + Docker Compose, **or** Node.js 20+ and PostgreSQL

### Quick Start with Docker

```bash
git clone https://github.com/kadioko/DukaPilot.git
cd DukaPilot

# Copy and fill in env files
cp backend/.env.example backend/.env
# Edit backend/.env: set DATABASE_URL and JWT_SECRET

# Start everything
docker-compose up --build

# In a separate terminal — seed test data
docker-compose exec backend node prisma/seed.js
```

The app will be available at:

- **Frontend:** [http://localhost:3000](http://localhost:3000)
- **Backend API:** [http://localhost:4000/api](http://localhost:4000/api)

### Local Development (without Docker)

```bash
# 1. Database
createdb dukapilot

# 2. Backend
cd backend
cp .env.example .env
# Edit .env: set DATABASE_URL and JWT_SECRET
npm install
npx prisma migrate dev --name init
node prisma/seed.js
npm run dev         # runs on :4000

# 3. Frontend (new terminal)
cd frontend
npm install
cp .env.example .env.local
# Edit .env.local: NEXT_PUBLIC_API_URL=http://localhost:4000/api
npm run dev         # runs on :3000
```

For a realistic 30-day chart on a demo shop, use the guarded Prisma command `npm run db:seed-demo-history` from `backend/`. It redistributes existing demo sales across 30 days before adding any missing history; it never enables backdating in the live sales API. Read [docs/DEMO_HISTORY_SEEDING.md](./docs/DEMO_HISTORY_SEEDING.md) before running it against a hosted database. As of 2026-10-02, each of the seven public merchant demo accounts has 72 illustrative completed sales across the last 30 days. These sales do not decrement stock or create Daily Close records.

To refresh the complete public business showcase used on `/demo`, run the separate guarded command `npm run db:seed-demo-showcase`. It creates or refreshes only named `isDemo` shops, their current operational examples, and the public cashier demo. Read [docs/DEMO_SHOWCASE_SEEDING.md](./docs/DEMO_SHOWCASE_SEEDING.md) before using it against Railway. Do not run either production seeder until Railway has applied the migrations required by the deployed backend.

### Local Verification Checklist

- Backend health responds at `http://localhost:4000/health`
- Status endpoint responds at `http://localhost:4000/status`
- Frontend loads at `http://localhost:3000`
- Test merchant can log in
- Dashboard `All Time` tab renders
- Sales page shows `Bank` as a payment option
- Language toggle persists after refresh

### Production Environment Variables

#### Backend (Railway)

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Private PostgreSQL connection URL |
| `DATABASE_MIGRATE_URL` | Yes | Public TCP proxy URL for `prisma migrate deploy` at startup |
| `JWT_SECRET` | Yes | Generate: `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"` |
| `NODE_ENV` | Yes | Set to `production` |
| `FRONTEND_URL` | Yes | Official frontend URL for CORS (`https://www.dukapilot.com`) |
| `SMS_PROVIDER` | Yes for live OTP | `NEXTSMS` |
| `NEXTSMS_API_KEY` | Yes for live OTP | NextSMS bearer token; Railway secret only |
| `NEXTSMS_SENDER_ID` | Yes for live OTP | Exact approved sender ID. Current approved value: `Dukapilot` |
| `NEXTSMS_API_URL` | Optional | Defaults to `https://messaging-service.co.tz/api/sms/v2/text/single` |
| `NEXTSMS_MONITOR_BASE_URL` | Optional | Platform-admin SMS balance and delivery reports. Defaults to `https://messaging-service.co.tz/api/v2` |
| `MAIL_FROM` | Optional | Outbound sender, for example `DukaPilot <noreply@dukapilot.com>` |
| `MAIL_REPLY_TO` | Optional | Reply-to address, usually `support@dukapilot.com` |
| `MAILTRAP_API_TOKEN` | Optional | Mailtrap Email API token for outbound email |
| `MAILTRAP_SMTP_HOST` | Optional | Mailtrap SMTP host, usually `live.smtp.mailtrap.io` |
| `MAILTRAP_SMTP_PORT` | Optional | Mailtrap SMTP port, usually `587` |
| `MAILTRAP_SMTP_USER` | Optional | Mailtrap SMTP username |
| `MAILTRAP_SMTP_PASS` | Optional | Mailtrap SMTP password |
| `SENTRY_DSN` | Yes | Backend Sentry project DSN. Configured in Railway production; never commit or print it. |
| `VAPID_SUBJECT` | Required for push | `mailto:support@dukapilot.com` |
| `VAPID_PUBLIC_KEY` | Required for push | Public key from the private DukaPilot secrets vault |
| `VAPID_PRIVATE_KEY` | Required for push | Private key from the private DukaPilot secrets vault. Never commit it. |
| `WHATSAPP_API_URL` | Optional | WhatsApp Cloud API URL |
| `WHATSAPP_API_TOKEN` | Optional | Meta system-user access token; Railway secret only |
| `WHATSAPP_PHONE_ID` | Optional | WhatsApp Business phone number ID |
| `WHATSAPP_OTP_TEMPLATE` | Required for WhatsApp PIN recovery | Approved Meta authentication template name |
| `WHATSAPP_OTP_TEMPLATE_LANGUAGE` | Required for WhatsApp PIN recovery | Exact Meta template language code, for example `en_US` |
| `WHATSAPP_ENABLE_FREEFORM` | Optional | Keep `false`; set `true` only for customer-initiated 24-hour WhatsApp service windows |
| `META_WHATSAPP_VERIFY_TOKEN` | Required for Meta webhooks | Random secret entered both in Railway and Meta's webhook verification screen. |
| `META_WHATSAPP_APP_SECRET` | Required for Meta webhooks | App Secret from Meta App Settings; validates signed delivery callbacks. Never commit it. |
| `NTZS_API_KEY` | Required for nTZS payments | Live provider key stored in Railway only; never expose it to Vercel or the browser. |
| `NTZS_WEBHOOK_SECRET` | Required for nTZS payments | Verifies signed provider callbacks using the raw request body. Railway only. |
| `NTZS_ENABLED` | Required for online subscriptions | Enables owner-only nTZS subscription checkout collected directly to DukaPilot treasury. Independent from Merchant Balance. |
| `NTZS_MERCHANT_BALANCE_ENABLED` | Required to launch wallet | Global emergency switch. Keep `false` until controlled deposit/withdrawal acceptance has passed; normal production availability uses `true`. Separate from subscription checkout. |
| `NTZS_MERCHANT_BALANCE_PILOT_SHOP_IDS` | Optional emergency rollout control | Leave empty for all merchant owners. Set comma-separated root shop IDs only to temporarily restrict new wallet operations. |
| `NTZS_MERCHANT_BALANCE_USER_ID` | Required to launch wallet | Private nTZS pooled merchant-balance user ID; Railway only. |
| `NTZS_MERCHANT_BALANCE_WALLET_ADDRESS` | Required operational record | Private nTZS pooled settlement wallet address; Railway only, never send to a browser. |
| `NTZS_TREASURY_WALLET_ADDRESS` | Required for balance-funded subscriptions | DukaPilot's partner treasury address from nTZS. It must differ from the Merchant Balance wallet; Railway only. |
| `NTZS_MERCHANT_BALANCE_WITHDRAWAL_FEE_BPS` | Optional | DukaPilot withdrawal fee in basis points; default `200` = 2%. |
| `NTZS_MERCHANT_BALANCE_MIN_WITHDRAWAL_TZS` | Optional | Minimum recipient amount; default `5000`. |
| `MERCHANT_WALLET_RECONCILE_CRON_SECRET` | Required to automate nTZS checks | Strong random value shared only with the GitHub Actions secret of the same name; the bounded job reconciles known wallet and subscription provider IDs. |
| `BACKUP_DIR` | Optional | Directory for pg_dump backups (default: `./backups`) |
| `BACKUP_RETAIN_DAYS` | Optional | Days to keep backups (default: `7`) |

#### Frontend (Vercel)

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | Yes | `https://dukapilotproduction.up.railway.app/api` — no trailing slash or newline |
| `NEXT_PUBLIC_SENTRY_DSN` | Yes | Frontend browser Sentry DSN. Configured in Vercel production. |
| `SENTRY_DSN` | Yes | Next.js server-side Sentry DSN. Configured in Vercel production. |

### Production Database Workflow

- **Startup command:** `node scripts/migrate-and-start.js` (runs `prisma migrate deploy` then starts the app; fatal migration failures cause `process.exit(1)` so Railway restarts rather than serving stale schema)
- **Manual migration:** `npm run db:deploy`
- **Policy:** create and commit Prisma migrations in git, then let production apply them with `prisma migrate deploy`
- **Do not use in production:** `prisma migrate dev`, `prisma db push`
- **Latest project migration:** `20261016005000_supplier_return_handoff_tracking`. Apply it to production before serving the matching supplier-return UI. Railway's `node scripts/migrate-and-start.js` runs `prisma migrate deploy` before the API starts. This migration adds an append-only, merchant-entered return progress history and backfills historical returns as **Recorded**; it does not claim delivery or supplier receipt. Earlier farm and printer migrations are documented in [Farm Operations](./docs/FARM_OPERATIONS.md) and [Barcode and Label Management](./docs/BARCODE_MANAGEMENT.md).

### Deployment Checklist

1. Push changes to `main`.
2. Confirm Railway has `DATABASE_URL`, `DATABASE_MIGRATE_URL`, `JWT_SECRET`, and `FRONTEND_URL` set.
3. Deploy backend from the `backend/` root using the Dockerfile (`node scripts/migrate-and-start.js` is the container entrypoint via `railway.toml`).
4. Deploy frontend on Vercel with `NEXT_PUBLIC_API_URL=https://dukapilotproduction.up.railway.app/api`.
5. Verify Railway healthcheck path is `/health`.
6. Run `cd backend && npm run smoke:prod` and `cd frontend && npm run smoke` against the live URLs.
7. Run `cd backend && npm run monitor:prod` for health, CORS, catalog, login, dashboard, and stale API URL checks.
8. Run `cd backend && npm run email:dns-check` to verify Mailtrap outbound and ImprovMX inbound DNS.
9. Run `cd frontend && npm run smoke:login` for the browser login/dashboard/sales/logout smoke flow.
10. Confirm Railway startup logs include `[sentry] Initialized`; run `cd backend && railway run npm run sentry:test` after Sentry configuration changes.
11. Confirm the `CI` workflow passes backend tests, PostgreSQL migration/integrity, npm audits, frontend typecheck/build, production-mode Playwright, and the Android wrapper build.
12. Run the `nTZS Payment Reconciliation` workflow and investigate any non-zero pending/review or treasury-settlement result before declaring a payment release healthy.
13. For the label release, verify one generated barcode/SKU, one 40 x 30 mm browser print, one PDF, and one raw ZPL or TSPL file against the intended printer or approved bridge.
14. Review `TESTING.md` for the full manual and automated test checklist.

### Production Monitoring

- Sentry reports unexpected backend, browser, and Next.js server exceptions with stack traces, route context, occurrence counts, and high-priority email alerts.
- The scheduled production monitor checks availability and known workflows; Sentry does not replace it.
- Backups and restore drills protect data recovery; Sentry does not replace them.
- Backend and frontend Sentry issue/email alert paths were tested successfully on 2026-08-06.
- See [docs/SENTRY_MONITORING.md](./docs/SENTRY_MONITORING.md) and [docs/PRODUCTION_ALERTS_AND_RESTORE.md](./docs/PRODUCTION_ALERTS_AND_RESTORE.md).

### Launch Notes

- Staff members can log in with their phone and PIN after the owner creates them on `/staff`; backend route permissions enforce sell, stock, expense-entry, staff, and reports access for staff sessions. A shop attendant can sell, adjust stock, record debts, and record expenses without seeing shop-wide profit reports or buying costs.
- Offline support includes an already-open Sales screen and, for farms, already-open Crop operations or Field plan screens. Queued work is scoped to the business, branch, and actor, with retry history and admin sync-failure resolution by shop/device. Reopening the app without a connection still shows `/offline.html`; inventory, debts, expenses, stock counts, Daily Close, and catalog checkout remain online-only.
- The frontend rewrites the old Railway API URL to the current DukaPilot API URL at runtime as a safety net for stale Vercel env values.
- Expired shops can still view data and open **Billing**, where they can use nTZS or a sufficient Merchant Balance for automatic activation, or submit a manual payment reference for admin review. Deliberately suspended shops must contact support before paying. Operational changes resume after activation.
- Merchant Balance remains separate from sales, expenses, and Daily Close. All merchant owners may deposit, withdraw, and apply sufficient balance to DukaPilot subscriptions through the atomic Billing flow; staff cannot access it. The feature flag remains the global emergency stop, and the optional shop allowlist can temporarily narrow access during an incident.
- nTZS online subscription checkout omits a merchant `userId`, so new subscription collections settle directly to DukaPilot treasury. Merchant Balance deposits include the pooled provider user and can only credit a merchant after readback confirms they were not routed to treasury.
- A Merchant Balance subscription debit is followed by an idempotent nTZS transfer of the same amount from the pooled merchant wallet to DukaPilot treasury. An interrupted transfer is retried by reconciliation without debiting the merchant or extending the subscription twice.
- Keep the nTZS dashboard Platform Fee at `0%`. DukaPilot's disclosed withdrawal fee is calculated by DukaPilot; enabling the provider transfer fee would add a second fee layer.
- Merchant Balance history reports the actual ledger effect. Failed or reversed operations show no balance change; pending/review withdrawals continue to show the reserved total until provider reconciliation resolves them.
- Withdrawal confirmation is valid only for the exact server-quoted amount, normalized phone, provider fee, total deduction, recipient, and payout rail. If any value changes, the owner must request and approve a fresh quote.
- Sale stock deduction is guarded inside the database transaction, so concurrent checkouts cannot push inventory below zero.
- Debt collections guard the debt amount, prior collection total, and status together. Stock-count completion refuses to overwrite sales or receipts recorded after the count began, and one count can only be finalized once.
- Browser-extension console warnings from injected `contentscript.js` files are not DukaPilot app errors; investigate DukaPilot only when the failing URL is a DukaPilot API/frontend URL.
- Push notifications are opt-in per browser/device. Staff receive only alerts allowed by their current permissions, disabled staff subscriptions are revoked, and private previews hide both the title and details. Run `npm run push:process` in a dedicated Railway cron service once daily; it queues alerts and retries transient failures. The API remains harmless until all three VAPID variables are set.

---

## Demo Accounts (after seeding)

Merchant and supplier demo PINs: `1234`. Admin credentials are not published in the repository.

| Role | Phone | Name / Shop | Key scenarios |
| --- | --- | --- | --- |
| **Merchant** | **+255700000002** | **Mama Amina / Duka la Amina** | **FEATURED** — 12 products (all stock/expiry states), 72 illustrative sales across 30 days (as of 2026-10-02), 5 supplier order statuses, 6 customer order statuses, stock movements IN/OUT/ADJUSTMENT |
| Merchant | +255700000003 | Bwana Salum / Salum Pharmacy | Pharmacy, Kinondoni — orders from Jumla Traders visible in supplier portal |
| Cashier / stock | +255700000008 | Rehema - Sales & Stock / Duka la Amina | Can sell and manage stock without reports or profit access |
| Merchant | +255700000004 | Hassan Juma / Hassan Bar & Kitchen | Bar, Buguruni (Ilala) — drinks, prepared food, sample recipe, and preparation batch |
| Merchant | +255700000009 | Mama Ntilie / Mama Ntilie Restaurant | Restaurant — ingredients, menu plates, sample recipe, and preparation batch |
| Merchant | +255700000012 | Asha Macha / Kijani Mazao Farm | Crops-only farm — plots, cycles, inputs, two harvests, field plan, and crop sale |
| Merchant | +255700000013 | Musa Selemani / Upendo Poultry & Pigs Farm | Livestock farm — layers, pigs, feed, egg/pork production, and egg packing |
| Merchant | +255700000005 | Fatuma Ally / Fatuma Beauty Shop | Beauty shop, Tegeta (Kinondoni) — online channel + Beauty Supplies TZ orders |
| **Supplier** | **+255700000001** | **Jumla Traders Ltd** | **FEATURED** — all 5 order statuses visible in supplier portal, orders from 2 merchants |
| Supplier | +255700000006 | Rafiki Beverages Ltd | Hassan's beverage supplier |
| Supplier | +255700000007 | Beauty Supplies TZ | Fatuma's cosmetics supplier |

> For a full per-scenario breakdown of what is seeded for Mama Amina and Jumla Traders, see [TESTING.md](./TESTING.md#featured-accounts--all-scenarios-reference).
> For the repeatable bar, restaurant, crop, livestock, and cashier showcase data, see [Demo Showcase Seeding](./docs/DEMO_SHOWCASE_SEEDING.md).
