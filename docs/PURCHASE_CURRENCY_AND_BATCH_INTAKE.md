# Purchase Currency and Batch Intake

This release records batches on receipt lines. It does not yet track which
batch remains on the shelf or which batch was sold. Inventory and POS keep
their existing product-level stock, expiry checks, and costing. Do not use
receipt batch details as a count of remaining or sellable units.

## Receive batches

1. Open **Receive Stock / Pokea Stock** and select a product as usual.
2. Enter the total quantity received. Choose **Add batch / Ongeza fungu** to
   enter each expiry date, quantity, and optional supplier batch number.
3. The batch quantities must add up to the received quantity. For example,
   12 units expiring on one date and 24 on another go on one product line
   with a received quantity of 36.
4. Review the saved batch dates in the receipt under Receive Stock or Purchases.
   These are intake records and are not changed by a later sale or return.

No batches or expiry dates are inferred for existing stock. A full batch
ledger needs opening-stock setup and batch-aware sales, returns, transfers,
and adjustments before it can replace product-level expiry checks.

## Log a USD purchase

1. Owners can switch on **Settings > Purchase currency > Allow USD purchase
   costs** for the business. It is off by default.
2. In **Receive Stock**, select **USD** and enter the original USD unit cost
   for each product. The estimated total-bill mode remains TZS-only.
3. Enter the purchase date and the **mean** USD-to-TZS rate from the
   [Bank of Tanzania](https://www.bot.go.tz/ExchangeRate/excRates?lang=en).
   Enter the publication date. If you use an earlier applicable rate, confirm
   that choice before saving. DukaPilot records the rate as manually entered;
   it does not verify or download historical rates automatically.
4. Review the converted product cost, extra charges, and amount paid before
   saving. Transport, other costs, payment, and balances are still in TZS.
   Each USD product line is converted to whole TZS before totals are summed.
   The receipt keeps the original USD cents, purchase date, rate date, and
   applied rate. Changes to the setting do not rewrite saved receipts.
5. In **Analytics > Purchases**, use the **Display currency** selector when
   the filtered results contain USD receipts. USD shows original entered
   product costs only. It excludes TZS-only receipts and TZS extras from
   the USD subtotal. Report-wide landed, payment, and other operational
   figures remain in TZS. The CSV includes both original USD and TZS fields.

Receipt payments and inventory costs are separate. Reviewing a payment
does not revalue product costs. Existing invoice and note corrections are
available, but changing quantities on USD or batch receipts needs a reviewed
correction, so historical batch quantities and FX snapshots cannot drift.

Apply the receipt batch and USD costs database migration before deploying
the matching backend and frontend. There is no historical backfill.
