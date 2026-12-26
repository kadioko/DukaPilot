# Mobile and Retail Setup

## Open DukaPilot from your Android home screen

1. On your Samsung or other Android phone, open [DukaPilot](https://www.dukapilot.com/) in Chrome. If the link opened inside WhatsApp, open it in Chrome first.
2. Tap the three-dot menu next to the address bar. Look for **Install and create shortcut**, **Install app**, or **Add to Home screen**. The wording can vary with your Chrome version.
3. Choose **Install** when offered, or **Create shortcut**, then confirm **Add**. Open DukaPilot using the new icon on your home screen.

The shortcut opens the same DukaPilot account. Adding it does not create a new account or make every workflow available offline. See [Chrome's Android shortcut instructions](https://support.google.com/chrome/answer/15085120?co=GENIE.Platform%3DAndroid&hl=en).

## Track shoes by size and colour

DukaPilot can sell shoes as regular inventory items or as sizes under one design. **Clothing** in shop Settings is a business category; it does not create variants.

1. As owner, go to **Settings > Product variants > Enable sizes and colours**. It's off by default. The setting is business-wide; designs and stock belong to the selected branch.
2. Open **Inventory > Product designs > New design**. Enter the design name and its shared retail price per pair. Add each size, an optional colour, opening pairs, and buying cost per pair. If the goods are a new purchase, leave opening stock at zero and use **Receive Stock** to record the purchase.
3. For sizes already in Inventory, use **Link existing inventory item**. Select an ungrouped item with the same retail price and no wholesale or promotion pricing. Its existing stock, barcode and sales references stay attached to the same item. Its displayed name becomes the design, size and colour.
4. Open the design to see total stock and the breakdown. **Edit design** updates the shared price and lets you add sizes. Edit the individual Inventory item to add its own SKU or barcode. If sizes share a printed barcode, generate a separate DukaPilot barcode for each instead.
5. In **Receive Stock**, pick the exact size. In **Sales**, open the design and select a size, or scan that size's barcode. A sellable return from Sales History restores the original size. Analytics can compare the individual size records. Recorded sale prices do not change when you edit a design.

Switching variants off stops new designs and sizes from being added. Existing
ones can still be received, sold, returned, and updated at the design price.
The first release uses one shared retail price, without design promotions
or wholesale pricing. The public catalog has no grouped size picker. Newly
created sizes are hidden there until the owner publishes them individually.

Deployment requires migration `20261226000100_product_designs`.

See [Public Catalog](./PUBLIC_CATALOG_GUIDE.md), [Barcodes](./BARCODE_MANAGEMENT.md), and [Product Performance](./PRODUCT_PERFORMANCE_AND_RETURNS.md).
