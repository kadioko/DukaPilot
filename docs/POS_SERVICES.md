# Services in POS

Use a saved service for work such as a car wash, haircut, or installation. It has a selling price but no inventory quantity. Services use the existing quotation service catalogue for the selected branch.

## Add, sell, and edit

1. The owner or staff member with **Manage Stock** opens **Inventory > Services > Add service**.
2. Enter the name and selling price in whole TZS. Enter an estimated cost per service only if known, then save.
3. Open **Sales**, search for the service, and add it to the cart. Change the quantity or add physical products to the same sale if needed. Complete the sale using the usual payment method.
4. To change the name or default price for future sales, return to **Inventory > Services** and choose the edit icon. Previously recorded sale snapshots do not change. The same saved service can be used in a quotation; existing quotation lines keep their saved details.

Service creation uses a retry ID while the form remains open. If the save response is lost, retry unchanged to avoid a duplicate. After closing or reloading the form, search the services list before starting a new entry.

## Stock, returns, and payment

Selling or voiding a service does not deduct or restore physical stock. An owner or staff member with **Reports** permission may open **Sales > History > Record return** to record a service return and, when applicable, a refund or credit-debt reduction. The service line does not ask for sellable or damaged quantities and creates no stock movement. Cash refunds require the recording user to have an open shift and are recorded in Daily Close. DukaPilot records refunds; it does not send money or verify an external transfer. For the rules on corrections and voiding, see [Product performance and returns](./PRODUCT_PERFORMANCE_AND_RETURNS.md).

## Costs and reporting

A cost that is blank or zero is treated as **unknown**, not confirmed zero. Reports flag the related revenue as having incomplete cost coverage; they do not present it as known-cost gross profit. A positive estimated unit cost is saved on each sale and does not recalculate older sales when later edited. Avoid double-counting supplies: including the same cost both in the service estimate and again as an operating expense can understate net profit. Track physical supplies separately as appropriate, and do not assume a service sale automatically consumes them.

Analytics includes service lines by the name saved on the sale. Renaming a service can split historical rankings. The individual product-performance screen does not include unlinked service lines.

## Access and limits

- The owner or staff with **Manage Stock** may add and edit services. Staff with **Sell** may add them to sales. Staff need **Reports** and access to the services list to see estimated costs; editing costs also requires **Manage Stock**. Users without Reports do not receive costs through the services API.
- Stock-only staff cannot access the services catalogue without additional Sell, View sale prices, or Manage Stock permission. Branch selection scopes the catalogue to that branch.
- Services use the same default price in retail and wholesale. The owner's existing **Settings > Sale prices > Allow price changes at checkout** setting controls a per-sale override.
- Saved services are not included in product CSV import/export, the public product catalog, barcode lookup, or individual product-performance screens.
- Use the question-mark button on the Services screen to open the bilingual guide in Help.
