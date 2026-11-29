/**
 * DukaPilot Translations
 * sw = Kiswahili (default)
 * en = English
 */

import { useSyncExternalStore } from "react";

export type Lang = "sw" | "en";

const STORAGE_KEY = "dukapilot_language";
const LEGACY_STORAGE_KEY = "dukaos_language";
const PUBLIC_LANGUAGE_CHOICE_KEY = "dukapilot_public_language_choice";
let publicLanguageChoice: Lang | null = null;
const listeners = new Set<() => void>();

const translations: Record<string, Record<Lang, string>> = {
  "nav.dashboard": { sw: "Dashibodi", en: "Dashboard" },
  "nav.inventory": { sw: "Hifadhi ya Bidhaa", en: "Inventory" },
  "nav.stockHistory": { sw: "Historia ya stock", en: "Stock history" },
  "nav.sales": { sw: "Mauzo", en: "Sales" },
  "nav.debts": { sw: "Madeni", en: "Debts" },
  "nav.expenses": { sw: "Matumizi", en: "Expenses" },
  "nav.orders": { sw: "Maagizo", en: "Orders" },
  "nav.suppliers": { sw: "Wasambazaji", en: "Suppliers" },
  "nav.staff": { sw: "Wafanyakazi", en: "Staff" },
  "nav.assistant": { sw: "Msaidizi wa AI", en: "AI Assistant" },
  "nav.barcodes": { sw: "Barkodi", en: "Barcodes" },
  "nav.profit": { sw: "Uchambuzi", en: "Analytics" },
  "nav.dailyClose": { sw: "Funga Siku", en: "Daily Close" },
  "nav.receiving": { sw: "Pokea Bidhaa", en: "Receive Stock" },
  "nav.supplierBalances": { sw: "Salio la Wasambazaji", en: "Supplier Balances" },
  "nav.foodPreparation": { sw: "Andaa Chakula", en: "Prepare Food" },
  "nav.farm": { sw: "Ufugaji", en: "Farm" },
  "nav.crops": { sw: "Mazao", en: "Crops" },
  "staff.recordExpenses": { sw: "Kurekodi matumizi", en: "Record expenses" },
  "nav.settings": { sw: "Mipangilio", en: "Settings" },
  "nav.customerOrders": { sw: "Maagizo ya Wateja", en: "Customer Orders" },
  "nav.quotations": { sw: "Nukuu za Bei", en: "Quotations" },
  "nav.billing": { sw: "Malipo na Plan", en: "Billing" },
  "nav.wallet": { sw: "Salio la Duka", en: "Merchant Balance" },
  "nav.cashOnHand": { sw: "Fedha zilizopo", en: "Cash on hand" },
  "nav.supplierPortal": { sw: "Portal ya Msambazaji", en: "Supplier Portal" },
  "nav.reportIssue": { sw: "Ripoti Tatizo", en: "Report Issue" },
  "nav.referrals": { sw: "Mialiko na Zawadi", en: "Refer & Earn" },
  "app.language": { sw: "Lugha", en: "Language" },
  "app.swahili": { sw: "Kiswahili", en: "Swahili" },
  "app.english": { sw: "Kiingereza", en: "English" },
  "app.logout": { sw: "Toka", en: "Log out" },
  "app.merchant": { sw: "Mfanyabiashara", en: "Merchant" },
  "app.supplier": { sw: "Msambazaji", en: "Supplier" },

  "dashboard.title": { sw: "Muhtasari wa Biashara", en: "Business Overview" },
  "dashboard.sales": { sw: "Mauzo", en: "Sales" },
  "dashboard.profit": { sw: "Faida", en: "Profit" },
  "dashboard.salesCount": { sw: "Idadi ya Mauzo", en: "Sales Count" },
  "dashboard.pendingOrders": { sw: "Maagizo Yanayosubiri", en: "Pending Orders" },
  "dashboard.lowStock": { sw: "Bidhaa Zinazokwisha", en: "Low Stock Items" },
  "dashboard.outOfStock": { sw: "Bidhaa Zilizokwisha", en: "Out of Stock" },
  "dashboard.weeklyChart": { sw: "Mauzo ya Siku 7 Zilizopita", en: "Last 7 Days Sales" },
  "dashboard.topProducts": { sw: "Bidhaa Zinazouzwa Zaidi", en: "Top Selling Products" },
  "dashboard.recentSales": { sw: "Mauzo ya Hivi Karibuni", en: "Recent Sales" },
  "dashboard.allTime": { sw: "Muda Wote", en: "All Time" },
  "dashboard.allTimePerformance": { sw: "Utendaji wa Muda Wote", en: "All-Time Performance" },
  "dashboard.businessHistory": { sw: "Historia ya Biashara", en: "Business History" },
  "dashboard.paymentMix": { sw: "Mchanganyiko wa Malipo", en: "Payment Mix" },
  "dashboard.margin": { sw: "faida halisi", en: "margin" },
  "dashboard.noData": { sw: "Hakuna data bado", en: "No data yet" },
  "dashboard.remaining": { sw: "zilizobaki", en: "remaining" },
  "dashboard.more": { sw: "zaidi", en: "more" },
  "dashboard.started": { sw: "Imeanza", en: "Started" },
  "dashboard.transactions": { sw: "miamala", en: "transactions" },

  "inventory.title": { sw: "Hifadhi ya Bidhaa", en: "Inventory" },
  "inventory.addProduct": { sw: "Ongeza Bidhaa", en: "Add Product" },
  "inventory.search": { sw: "Tafuta bidhaa...", en: "Search products..." },
  "inventory.lowStockOnly": { sw: "Zinazokwisha tu", en: "Low stock only" },
  "inventory.stockFilters": { sw: "Chuja hifadhi", en: "Filter stock" },
  "inventory.inStock": { sw: "Iliyopo", en: "In Stock" },
  "inventory.expiryFilter": { sw: "Muda wa kuisha", en: "Expiry" },
  "inventory.allExpiry": { sw: "Muda wowote", en: "Any expiry" },
  "inventory.expiringSoon": { sw: "Inaisha muda karibuni", en: "Expiring soon" },
  "inventory.clearFilters": { sw: "Ondoa vichujio", en: "Clear filters" },
  "inventory.noMatchingProducts": { sw: "Hakuna bidhaa zinazolingana", en: "No matching products" },
  "inventory.noMatchingProductsHint": { sw: "Badilisha au ondoa vichujio ili uone bidhaa nyingine.", en: "Change or clear filters to see other products." },
  "inventory.allSuppliers": { sw: "Wasambazaji wote", en: "All suppliers" },
  "inventory.supplierFilter": { sw: "Chuja kwa msambazaji", en: "Supplier filter" },
  "inventory.product": { sw: "Bidhaa", en: "Product" },
  "inventory.stock": { sw: "Hifadhi", en: "Stock" },
  "inventory.buyingPrice": { sw: "Bei ya Kununua", en: "Buying Price" },
  "inventory.sellingPrice": { sw: "Bei ya Kuuza", en: "Selling Price" },
  "inventory.supplier": { sw: "Msambazaji", en: "Supplier" },
  "inventory.actions": { sw: "Vitendo", en: "Actions" },
  "inventory.adjustStock": { sw: "Badilisha Hifadhi", en: "Adjust Stock" },
  "inventory.reorder": { sw: "Agiza Tena", en: "Reorder" },
  "inventory.lowStockBadge": { sw: "Inakwisha", en: "Low Stock" },
  "inventory.outOfStockBadge": { sw: "Imekwisha", en: "Out of Stock" },
  "inventory.allProducts": { sw: "Bidhaa Zote", en: "All Products" },
  "inventory.lowStockCount": { sw: "Zinazokwisha", en: "Low Stock" },
  "inventory.outOfStockCount": { sw: "Zimekwisha", en: "Out of Stock" },
  "inventory.editTitle": { sw: "Hariri Bidhaa", en: "Edit Product" },
  "inventory.addTitle": { sw: "Ongeza Bidhaa Mpya", en: "Add New Product" },
  "inventory.nameLabel": { sw: "Jina la Bidhaa *", en: "Product Name *" },
  "inventory.namePlaceholder": { sw: "Unga wa Sembe (2kg)", en: "All-Purpose Flour (2kg)" },
  "inventory.skuLabel": { sw: "SKU / Nambari", en: "SKU / Code" },
  "inventory.unitLabel": { sw: "Kipimo", en: "Unit" },
  "inventory.buyingPriceLabel": { sw: "Bei ya Kununua (TZS) *", en: "Buying Price (TZS) *" },
  "inventory.sellingPriceLabel": { sw: "Bei ya Kuuza (TZS) *", en: "Selling Price (TZS) *" },
  "inventory.currentStockLabel": { sw: "Hifadhi ya Sasa", en: "Current Stock" },
  "inventory.minimumStockLabel": { sw: "Kiwango cha Chini", en: "Minimum Stock" },
  "inventory.supplierLabel": { sw: "Msambazaji", en: "Supplier" },
  "inventory.selectSupplier": { sw: "-- Chagua msambazaji --", en: "-- Select supplier --" },
  "inventory.fieldRequired": { sw: "Jaza sehemu zote zinazohitajika", en: "Fill in all required fields" },
  "inventory.saving": { sw: "Inahifadhi...", en: "Saving..." },
  "inventory.noProducts": { sw: "Hakuna bidhaa", en: "No products" },
  "inventory.noProductsHint": { sw: "Bonyeza \"Ongeza Bidhaa\" kuanza", en: "Press \"Add Product\" to begin" },
  "inventory.currentStockOf": { sw: "Hifadhi ya sasa:", en: "Current stock:" },
  "inventory.adjustIn": { sw: "Ongeza", en: "Add" },
  "inventory.adjustOut": { sw: "Punguza", en: "Remove" },
  "inventory.adjustSet": { sw: "Rekebisha", en: "Set Amount" },
  "inventory.adjustQty": { sw: "Idadi", en: "Quantity" },
  "inventory.adjustNewQty": { sw: "Idadi Mpya", en: "New Quantity" },
  "inventory.adjustNote": { sw: "Maelezo (hiari)", en: "Notes (optional)" },
  "inventory.adjustNotePlaceholder": { sw: "Sababu ya mabadiliko...", en: "Reason for adjustment..." },
  "inventory.marginLabel": { sw: "Faida", en: "Profit" },
  "inventory.expirySection": { sw: "Tarehe ya Kuisha Muda", en: "Expiry Date" },
  "inventory.doesNotExpire": { sw: "Bidhaa hii haiishi muda", en: "This product does not expire" },
  "inventory.expiryDateLabel": { sw: "Tarehe ya Kuisha Muda", en: "Expiry Date" },
  "inventory.noExpiry": { sw: "Haiishi muda", en: "Does not expire" },
  "inventory.expired": { sw: "Imekwisha muda", en: "Expired" },
  "inventory.deleteProduct": { sw: "Futa bidhaa", en: "Delete product" },
  "inventory.deleted": { sw: "Bidhaa imefichwa kwenye inventory.", en: "Product hidden from inventory." },

  "sales.title": { sw: "Rekodi ya Mauzo", en: "Record Sale" },
  "sales.history": { sw: "Historia ya Mauzo", en: "Sales History" },
  "sales.addItem": { sw: "Ongeza Bidhaa", en: "Add Item" },
  "sales.total": { sw: "Jumla", en: "Total" },
  "sales.payment": { sw: "Malipo", en: "Payment" },
  "sales.complete": { sw: "Kamilisha Mauzo", en: "Complete Sale" },
  "sales.cash": { sw: "Pesa Taslimu", en: "Cash" },
  "sales.mpesa": { sw: "M-Pesa", en: "M-Pesa" },
  "sales.tigopesa": { sw: "Tigo Pesa", en: "Tigo Pesa" },
  "sales.airtel": { sw: "Airtel Money", en: "Airtel Money" },
  "sales.halopesa": { sw: "HaloPesa", en: "HaloPesa" },
  "sales.bank": { sw: "Benki", en: "Bank" },
  "sales.credit": { sw: "Mkopo", en: "Credit" },
  "sales.profit": { sw: "Faida", en: "Profit" },
  "sales.pos": { sw: "POS", en: "POS" },
  "sales.cart": { sw: "Kapu", en: "Cart" },
  "sales.chooseProduct": { sw: "Chagua bidhaa kuanza", en: "Choose products to begin" },
  "sales.paymentReference": { sw: "Nambari ya muamala (hiari)", en: "Transaction reference (optional)" },
  "sales.saving": { sw: "Inahifadhi...", en: "Saving..." },
  "sales.completed": { sw: "Mauzo yamehifadhiwa!", en: "Sale saved successfully!" },
  "sales.noSales": { sw: "Hakuna mauzo bado", en: "No sales yet" },
  "sales.retail": { sw: "Rejareja", en: "Retail" },
  "sales.wholesale": { sw: "Jumla", en: "Wholesale" },
  "nav.salePrices": { sw: "Bei za kuuza", en: "Sale prices" },
  "sales.priceMode": { sw: "Aina ya Bei", en: "Price Mode" },
  "sales.wholesaleMinHint": { sw: "Bei ya jumla huanza {n}+", en: "Wholesale from {n}+" },
  "sales.noWholesalePrice": { sw: "Hakuna bei ya jumla", en: "No wholesale price" },
  "sales.startSale": { sw: "Anza Mauzo", en: "Start Sale" },
  "catalog.title": { sw: "Bidhaa Zinazopatikana", en: "Available Products" },
  "catalog.subtitle": { sw: "Tazama bidhaa na bei kutoka maduka yetu", en: "Browse products and prices from our shops" },
  "catalog.browse": { sw: "Tazama Bidhaa", en: "Browse Products" },
  "catalog.backToLogin": { sw: "Rudi Kuingia", en: "Back to Login" },
  "catalog.allShops": { sw: "Maduka Yote", en: "All Shops" },
  "catalog.filterShop": { sw: "Chuja kwa Duka", en: "Filter by Shop" },
  "catalog.search": { sw: "Tafuta bidhaa...", en: "Search products..." },
  "catalog.noProducts": { sw: "Hakuna bidhaa zinazopatikana", en: "No products available" },
  "catalog.retail": { sw: "Bei ya Rejareja", en: "Retail Price" },
  "catalog.wholesale": { sw: "Bei ya Jumla", en: "Wholesale Price" },
  "catalog.from": { sw: "kuanzia", en: "from" },
  "catalog.inStock": { sw: "zipo", en: "in stock" },
  "catalog.loginCta": { sw: "Je, una duka? Ingia kuuza", en: "Own a shop? Log in to sell" },
  "inventory.wholesalePriceLabel": { sw: "Bei ya Jumla (TZS)", en: "Wholesale Price (TZS)" },
  "inventory.wholesaleMinQtyLabel": { sw: "Idadi ya Chini ya Jumla", en: "Wholesale Min Qty" },
  "inventory.wholesaleSection": { sw: "Bei ya Jumla (hiari)", en: "Wholesale Pricing (optional)" },

  "orders.title": { sw: "Maagizo ya Bidhaa", en: "Supplier Orders" },
  "orders.newOrder": { sw: "Agizo Jipya", en: "New Order" },
  "orders.newOrderTitle": { sw: "Agizo Jipya", en: "New Order" },
  "orders.sendWhatsApp": { sw: "Tuma WhatsApp", en: "Send via WhatsApp" },
  "orders.reorder": { sw: "Agiza Tena", en: "Reorder" },
  "orders.confirmDelivery": { sw: "Pokea stock", en: "Receive stock" },
  "orders.confirmDeliveryPrompt": { sw: "Thibitisha kupokea bidhaa? Hifadhi itaongezwa.", en: "Confirm goods received? Stock will be updated." },
  "orders.status.PENDING": { sw: "Inasubiri", en: "Pending" },
  "orders.status.CONFIRMED": { sw: "Imethibitishwa", en: "Confirmed" },
  "orders.status.OUT_FOR_DELIVERY": { sw: "Inakuja", en: "Out for Delivery" },
  "orders.status.PARTIALLY_RECEIVED": { sw: "Imepokelewa kwa sehemu", en: "Partially received" },
  "orders.status.DELIVERED": { sw: "Imepokelewa", en: "Delivered" },
  "orders.status.CANCELLED": { sw: "Imefutwa", en: "Cancelled" },
  "orders.all": { sw: "Yote", en: "All" },
  "orders.none": { sw: "Hakuna maagizo", en: "No orders yet" },
  "orders.supplierLabel": { sw: "Msambazaji *", en: "Supplier *" },
  "orders.selectSupplier": { sw: "-- Chagua msambazaji --", en: "-- Select supplier --" },
  "orders.productsLabel": { sw: "Bidhaa *", en: "Products *" },
  "orders.fillLowStock": { sw: "Jaza Zinazokwisha", en: "Fill Low Stock" },
  "orders.remaining": { sw: "zilizobaki", en: "remaining" },
  "orders.noteLabel": { sw: "Maelezo (hiari)", en: "Notes (optional)" },
  "orders.notePlaceholder": { sw: "Maagizo maalum...", en: "Special instructions..." },
  "orders.submit": { sw: "Tuma Agizo", en: "Place Order" },
  "orders.whatsappTitle": { sw: "Tuma WhatsApp", en: "Send WhatsApp" },
  "orders.copyMessage": { sw: "Nakili Ujumbe", en: "Copy Message" },
  "orders.openWhatsApp": { sw: "Fungua WhatsApp", en: "Open WhatsApp" },

  "suppliers.title": { sw: "Wasambazaji", en: "Suppliers" },
  "suppliers.addBtn": { sw: "Ongeza Msambazaji", en: "Add Supplier" },
  "suppliers.privateBadge": { sw: "Msambazaji wako binafsi", en: "Your private supplier" },
  "suppliers.privateHelp": { sw: "Msambazaji huyu ataonekana kwa biashara yako na wasimamizi wa DukaPilot pekee. Hataongezwa kwenye orodha ya pamoja ya wasambazaji.", en: "This supplier is visible only to your business and DukaPilot administrators. They will not be added to the shared supplier directory." },
  "suppliers.none": { sw: "Hakuna wasambazaji bado", en: "No suppliers yet" },
  "suppliers.addFirst": { sw: "Ongeza msambazaji wako wa kwanza", en: "Add your first supplier" },
  "suppliers.productsCount": { sw: "bidhaa", en: "products" },
  "suppliers.ordersCount": { sw: "maagizo", en: "orders" },
  "suppliers.editTitle": { sw: "Hariri Msambazaji", en: "Edit Supplier" },
  "suppliers.newTitle": { sw: "Msambazaji Mpya", en: "New Supplier" },
  "suppliers.companyName": { sw: "Jina la Kampuni *", en: "Company Name *" },
  "suppliers.phoneNumber": { sw: "Nambari ya Simu *", en: "Phone Number *" },
  "suppliers.address": { sw: "Anwani", en: "Address" },
  "suppliers.validationError": { sw: "Jina na nambari ya simu zinahitajika", en: "Name and phone number are required" },

  "auth.welcome": { sw: "Karibu!", en: "Welcome back!" },
  "auth.register": { sw: "Jisajili", en: "Register" },
  "auth.login": { sw: "Ingia", en: "Sign in" },
  "auth.createAccount": { sw: "Tengeneza akaunti yako", en: "Create your account" },
  "auth.enterShop": { sw: "Ingia kwenye duka/biashara yako", en: "Sign in to your business" },
  "auth.yourName": { sw: "Jina lako", en: "Your name" },
  "auth.iAm": { sw: "Mimi ni", en: "I am a" },
  "auth.shopName": { sw: "Jina la duka/biashara", en: "Shop/business name" },
  "auth.phone": { sw: "Nambari ya Simu", en: "Phone number" },
  "auth.pin": { sw: "PIN (nambari 4+)", en: "PIN (4+ digits)" },
  "auth.noAccount": { sw: "Huna akaunti? -> Jisajili", en: "No account? -> Register" },
  "auth.haveAccount": { sw: "Nina akaunti -> Ingia", en: "Already have an account? -> Sign in" },
  "auth.loading": { sw: "Inaendelea...", en: "Please wait..." },
  "auth.error": { sw: "Hitilafu. Jaribu tena.", en: "Something went wrong. Please try again." },
  "auth.error.invalidPhone": { sw: "Weka nambari sahihi ya simu, kwa mfano 07... au +255...", en: "Enter a valid phone number, for example 07... or +255...." },
  "auth.error.invalidPin": { sw: "PIN lazima iwe nambari 4 hadi 8.", en: "PIN must be 4 to 8 digits." },
  "auth.error.nameRequired": { sw: "Jina lako linahitajika ili kufungua akaunti.", en: "Your name is required to create an account." },
  "auth.error.invalidCredentials": { sw: "Nambari ya simu au PIN si sahihi. Jaribu tena.", en: "Invalid phone number or PIN. Please try again." },
  "auth.error.accountNotFound": { sw: "Hakuna akaunti yenye nambari hii. Jisajili ili kuanza, au angalia nambari yako.", en: "There is no account with this phone number. Register to get started, or check the number." },
  "auth.error.sessionExpired": { sw: "Muda wa sesi yako umeisha. Tafadhali ingia tena.", en: "Your session expired. Please sign in again." },
  "auth.error.loginRequired": { sw: "Tafadhali ingia ili uendelee kutumia DukaPilot.", en: "Please sign in to continue using DukaPilot." },
  "auth.error.rateLimited": { sw: "Umejaribu mara nyingi sana. Tafadhali subiri dakika chache kabla ya kujaribu tena.", en: "Too many attempts. Please wait a few minutes before trying again." },
  "auth.error.serverOffline": { sw: "Imeshindikana kufikia seva ya DukaPilot. Hakikisha API URL ni sahihi na backend ipo hewani.", en: "Unable to reach the DukaPilot server. Confirm the API URL is correct and the backend is online." },
  "auth.connectionError": { sw: "Imeshindikana kuunganishwa tena na DukaPilot. Taarifa zako za kuingia bado zimehifadhiwa. Angalia intaneti kisha ujaribu tena.", en: "Couldn't reconnect to DukaPilot. Your sign-in is still saved. Check your connection and retry." },
  "auth.error.unexpectedResponse": { sw: "Seva ya DukaPilot imerudisha majibu yasiyotegemewa.", en: "The DukaPilot server returned an unexpected response format." },
  "api.error.unavailable": { sw: "Seva ya DukaPilot haipatikani kwa sasa. Angalia intaneti yako kisha jaribu tena.", en: "DukaPilot is temporarily unavailable. Check your connection and try again." },
  "api.error.timeout": { sw: "Ombi limechukua muda mrefu sana. Angalia intaneti yako kisha jaribu tena.", en: "The request timed out. Check your connection and try again." },
  "api.error.permissionDenied": { sw: "Huna ruhusa ya kufanya kitendo hiki.", en: "You do not have permission to do this." },
  "api.error.notFound": { sw: "Taarifa hii haipatikani tena.", en: "This item was not found or is no longer available." },
  "api.error.temporary": { sw: "Seva ina tatizo la muda. Tafadhali jaribu tena baada ya muda mfupi.", en: "DukaPilot has a temporary server problem. Please try again shortly." },
  "billing.subscriptionRequired": { sw: "Jaribio au usajili umeisha. Wasiliana WhatsApp +255743910580 ili kuendelea kutumia DukaPilot.", en: "Your trial or subscription has expired. Contact WhatsApp +255743910580 to continue using DukaPilot." },

  "common.save": { sw: "Hifadhi", en: "Save" },
  "common.cancel": { sw: "Ghairi", en: "Cancel" },
  "common.edit": { sw: "Hariri", en: "Edit" },
  "common.delete": { sw: "Futa", en: "Delete" },
  "common.loading": { sw: "Inapakia...", en: "Loading..." },
  "common.add": { sw: "Ongeza", en: "Add" },
  "common.remove": { sw: "Ondoa", en: "Remove" },
  "common.error": { sw: "Hitilafu", en: "Error" },
  "common.success": { sw: "Imefanikiwa", en: "Success" },
  "common.confirm": { sw: "Thibitisha", en: "Confirm" },
  "common.retry": { sw: "Jaribu tena", en: "Retry" },
  "common.today": { sw: "Leo", en: "Today" },
  "common.yesterday": { sw: "Jana", en: "Yesterday" },
  "common.week": { sw: "Wiki hii", en: "This week" },
  "common.month": { sw: "Mwezi", en: "Month" },
  "common.lastMonth": { sw: "Mwezi uliopita", en: "Last month" },
  "common.all": { sw: "Muda Wote", en: "All Time" },

  "catalog.viewShop": { sw: "Tazama Duka ->", en: "View Shop ->" },
  "catalog.contactWhatsApp": { sw: "Wasiliana WhatsApp", en: "Contact via WhatsApp" },
  "catalog.addToCart": { sw: "Ongeza Kwenye Kapu", en: "Add to Cart" },
  "catalog.outOfStock": { sw: "Imekwisha", en: "Out of Stock" },
  "catalog.cart": { sw: "Kapu", en: "Cart" },
  "catalog.cartEmpty": { sw: "Kapu lako ni tupu", en: "Your cart is empty" },
  "catalog.cartTotal": { sw: "Jumla ya Kapu", en: "Cart Total" },
  "catalog.clearCart": { sw: "Futa Kapu", en: "Clear Cart" },
  "catalog.checkout": { sw: "Maliza Agizo", en: "Checkout" },
  "catalog.customerName": { sw: "Jina lako *", en: "Your name *" },
  "catalog.customerPhone": { sw: "Nambari ya simu *", en: "Phone number *" },
  "catalog.orderNote": { sw: "Maelezo (hiari)", en: "Notes (optional)" },
  "catalog.placeOrder": { sw: "Tuma Agizo", en: "Place Order" },
  "catalog.placingOrder": { sw: "Inatuma...", en: "Placing order..." },
  "catalog.orderSuccess": { sw: "Agizo Limetumwa!", en: "Order Placed!" },
  "catalog.orderRef": { sw: "Nambari ya Agizo", en: "Order Reference" },
  "catalog.orderSuccessMsg": { sw: "Duka litawasiliana nawe hivi karibuni.", en: "The shop will contact you shortly." },
  "catalog.contactShopNow": { sw: "Wasiliana na Duka Sasa (WhatsApp)", en: "Contact Shop Now (WhatsApp)" },
  "catalog.backToCatalog": { sw: "Rudi Kwenye Orodha", en: "Back to Catalog" },
  "catalog.backToShop": { sw: "Rudi Dukani", en: "Back to Shop" },
  "catalog.items": { sw: "bidhaa", en: "items" },
  "catalog.qty": { sw: "Idadi", en: "Qty" },
  "catalog.pricingTier": { sw: "Aina ya Bei", en: "Pricing" },
  "catalog.shopNotFound": { sw: "Duka halijapatikana", en: "Shop not found" },
  "catalog.orderError": { sw: "Imeshindikana kutuma agizo. Jaribu tena.", en: "Failed to place order. Please try again." },
  "catalog.nameRequired": { sw: "Jina linahitajika", en: "Name is required" },
  "catalog.phoneRequired": { sw: "Nambari ya simu inahitajika", en: "Phone number is required" },
  "settings.title": { sw: "Mipangilio", en: "Settings" },
  "settings.shopSection": { sw: "Taarifa za duka/biashara", en: "Business Details" },
  "settings.shopName": { sw: "Jina la duka/biashara", en: "Shop/Business Name" },
  "settings.location": { sw: "Jiji / Mji", en: "City / Town" },
  "settings.district": { sw: "Mtaa / Wilaya", en: "District / Area" },
  "settings.category": { sw: "Aina ya biashara", en: "Business Category" },
  "settings.languageSection": { sw: "Lugha", en: "Language" },
  "settings.pinSection": { sw: "Badilisha PIN", en: "Change PIN" },
  "settings.currentPin": { sw: "PIN ya Sasa", en: "Current PIN" },
  "settings.newPin": { sw: "PIN Mpya", en: "New PIN" },
  "settings.confirmNewPin": { sw: "Thibitisha PIN Mpya", en: "Confirm New PIN" },
  "settings.pinMismatch": { sw: "PIN mpya hazifanani", en: "New PINs do not match" },
  "settings.saved": { sw: "Imehifadhiwa!", en: "Saved!" },
  "settings.pinChanged": { sw: "PIN imebadilishwa!", en: "PIN changed!" },
  "settings.profileSection": { sw: "Taarifa za Mtumiaji", en: "Profile" },
  "settings.displayName": { sw: "Jina la Kuonyesha", en: "Display Name" },
  "settings.phone": { sw: "Nambari ya Simu", en: "Phone Number" },
  "settings.role": { sw: "Aina ya Akaunti", en: "Account Type" },
  "customerOrders.title": { sw: "Maagizo ya Wateja", en: "Customer Orders" },
  "customerOrders.none": { sw: "Hakuna maagizo ya wateja bado", en: "No customer orders yet" },
  "customerOrders.status.PENDING": { sw: "Inasubiri", en: "Pending" },
  "customerOrders.status.CONFIRMED": { sw: "Imethibitishwa", en: "Confirmed" },
  "customerOrders.status.OUT_FOR_DELIVERY": { sw: "Inakuja", en: "Out for Delivery" },
  "customerOrders.status.DELIVERED": { sw: "Imepokelewa", en: "Delivered" },
  "customerOrders.status.CANCELLED": { sw: "Imefutwa", en: "Cancelled" },
  "customerOrders.confirm": { sw: "Thibitisha Agizo", en: "Confirm Order" },
  "customerOrders.dispatch": { sw: "Tuma kwa Mteja", en: "Mark Dispatched" },
  "customerOrders.deliver": { sw: "Imetolewa", en: "Mark Delivered" },
  "customerOrders.completeSale": { sw: "Kamilisha mauzo", en: "Complete sale" },
  "customerOrders.paymentMethod": { sw: "Njia ya malipo", en: "Payment method" },
  "customerOrders.paymentRef": { sw: "Namba ya kumbukumbu (hiari)", en: "Payment reference (optional)" },
  "customerOrders.saleRecorded": { sw: "Mauzo yamehifadhiwa", en: "Sale recorded" },
  "customerOrders.cancel": { sw: "Futa Agizo", en: "Cancel Order" },
  "customerOrders.stockWarning": { sw: "Hifadhi itapunguzwa unapothibitisha.", en: "Stock will be reserved when you confirm." },
  "customerOrders.customer": { sw: "Mteja", en: "Customer" },
  "customerOrders.all": { sw: "Yote", en: "All" },
};

const DEFAULT_LANG: Lang = "sw";
let currentLang: Lang = DEFAULT_LANG;

export function setLanguage(lang: Lang) {
  currentLang = lang;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch { /* The language still works for this page when storage is unavailable. */ }
  }
  listeners.forEach((listener) => listener());
}

export function markPublicLanguageChoice(lang: Lang) {
  publicLanguageChoice = lang;
  try { window.sessionStorage.setItem(PUBLIC_LANGUAGE_CHOICE_KEY, lang); } catch { /* Storage is optional. */ }
}

export function getPublicLanguageChoice(): Lang | null {
  try {
    const value = window.sessionStorage.getItem(PUBLIC_LANGUAGE_CHOICE_KEY);
    return value === "sw" || value === "en" ? value : publicLanguageChoice;
  } catch { return publicLanguageChoice; }
}

export function clearPublicLanguageChoice() {
  publicLanguageChoice = null;
  try { window.sessionStorage.removeItem(PUBLIC_LANGUAGE_CHOICE_KEY); } catch { /* Storage is optional. */ }
}

export function getLanguage(): Lang {
  return currentLang;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (typeof window !== "undefined") {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (stored === "sw" || stored === "en") {
        window.localStorage.setItem(STORAGE_KEY, stored);
        window.localStorage.removeItem(LEGACY_STORAGE_KEY);
        if (stored !== currentLang) {
          currentLang = stored;
          // Restore the browser preference after hydration.
          queueMicrotask(listener);
        }
      }
    } catch { /* Continue with the in-memory preference. */ }
  }
  return () => listeners.delete(listener);
}

export function t(key: string, lang?: Lang): string {
  const l = lang || getLanguage();
  return translations[key]?.[l] ?? key;
}

export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLanguage, () => DEFAULT_LANG);
}

export { currentLang };
