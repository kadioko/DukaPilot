# Purchase Currency and Batch Intake

Receipt batch details show what arrived. **Inventory > Batches on hand**
shows what remains for products whose owner has enabled batch tracking.
Other products still use product-level stock, expiry, and costing.

## Receive batches

1. Open **Receive Stock / Pokea Stock** and select a product as usual.
2. Enter the total quantity received. Choose **Add batch / Ongeza fungu** to
   enter each expiry date, quantity, and optional supplier batch number.
3. The batch quantities must add up to the received quantity. For example,
   12 units expiring on one date and 24 on another go on one product line
   with a received quantity of 36.
4. Review the saved batch dates in the receipt under Receive Stock or Purchases.
   These are intake records and are not changed by a later sale or return.

## Track and sell batches

1. As owner, open **Inventory > product menu > Enable batch tracking**.
   Start with one expiring product. Physically count all its remaining
   stock, including expired units. Enter quantity, expiry, optional printed
   batch number, and original cost per unit for each opening batch. The
   quantities must match Inventory. If stock is zero, start without any
   opening batches. DukaPilot does not infer opening stock from old receipt
   records. Tracking cannot be turned off after activation.
2. In **Receive Stock**, enter the actual unit cost in TZS or USD and record
   all received batches. Estimated grocery-bill allocation is not available
   for tracked items. Batches on the same receipt line share that line's
   landed unit cost; rounding differences are allocated in whole TZS.
3. In **Sales**, pick the suggested earliest-expiring stock (or specify a
   different eligible batch), then confirm what you physically picked.
   Checkout verifies availability online. If the outcome is uncertain,
   check the sales sync queue before trying to record it again.
4. Inventory separates physical stock from the quantity that can be sold.
   The printed expiry date is the last sellable date in Tanzania business
   time. Expired stock remains on hand until the owner writes it off from
   **Batches on hand**, with a reason. The action appears in Stock History
   and does not post an expense or change old sale profit. In-app Notifications
   link to expired and soon-to-expire stock in the selected branch.
5. In **Sales History**, choose the original line and batch when returning
   stock. A sellable return restores the original units and cost; an expired
   or untraceable return can be refunded but cannot go back into stock.
   A return correction can only take the restored cost and units back from
   the same batch. Profit reports use the recorded cost of each sold batch,
   not the latest product buying price.

The first release is for POS sale products with expiry dates. Tracked items
are excluded from the public catalog and cannot use stock-changing transfers,
supplier returns, legacy adjustments or counts, receipt quantity corrections,
or quotation conversion until those workflows can identify physical batches.
Complete or cancel any open customer orders before enabling tracking. Do not
activate it on items that rely on those workflows yet.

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

Apply `20261225000100_receipt_batches_and_usd_costs` and
`20261225000200_live_stock_batches` before deploying the matching backend
and frontend. There is no historical backfill. Verify first on a demo shop
with a mix of expired and unexpired stock.
