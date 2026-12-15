const { parse } = require("csv-parse/sync");
const { randomUUID } = require("node:crypto");
const prisma = require("../lib/prisma");
const { getShopIdForUser } = require("../lib/shopAccess");
const { tanzaniaDateKey } = require("../lib/businessTime");
const { owner, businessDate, lockedShop } = require("./journal.controller");

const accounts = ["BANK", "MOBILE"];
const categories = ["CASH", "EQUIPMENT", "LOANS", "CAPITAL", "DRAWINGS", "OTHER_INCOME", "EXPENSES", "TAX_DUE"];
const lineFields = { id: true, account: true, day: true, amount: true, reference: true, description: true, status: true };
const entryFields = { id: true, day: true, debit: true, credit: true, amount: true, memo: true, sourceType: true, sourceId: true };
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const key = value => value.toUpperCase().replace(/\s+/g, "");
const signed = (entry, account) => entry.debit === account ? entry.amount : -entry.amount;
const page = value => Math.max(1, Math.min(10000, parseInt(value, 10) || 1));
function accountFor(value) {
  if (!accounts.includes(value)) fail("Choose bank or mobile money.");
  return value;
}
function movementWhere(account) {
  return { OR: [{ debit: account }, { credit: account }] };
}
const comparable = { OR: [{ sourceType: null }, { sourceType: { notIn: ["Opening", "Statement suspense", "Statement clear", "Statement reversal"] } }] };

function parseCsv(csv) {
  if (typeof csv !== "string" || Buffer.byteLength(csv) > 500000) fail("Choose a CSV file smaller than 500 KB.");
  let records;
  try { records = parse(csv, { bom: true, trim: true, skip_empty_lines: true, max_record_size: 4096 }); }
  catch { fail("The CSV could not be read. Check the header, commas and quoted fields."); }
  const [header, ...lines] = records;
  const names = header?.map(value => value.toLowerCase());
  if (!names || ![3, 4].includes(names.length) || new Set(names).size !== names.length ||
      !["date", "reference", "amount"].every(name => names.includes(name)) || names.some(name => !["date", "reference", "amount", "description"].includes(name))) {
    fail("Use the CSV columns date, reference, amount and optional description.");
  }
  if (!lines.length || lines.length > 2000) fail("Import 1 to 2,000 rows at a time.");
  const read = (row, name) => row[names.indexOf(name)] || "";
  const seen = new Map();
  for (const [index, row] of lines.entries()) {
    const reference = read(row, "reference");
    const rawAmount = read(row, "amount");
    const description = read(row, "description");
    const amount = Number(rawAmount);
    let day;
    try { day = businessDate(read(row, "date")); } catch { fail("CSV row " + (index + 2) + " needs a valid date in YYYY-MM-DD format."); }
    if (!reference || reference.length > 160 || description.length > 250 || !/^-?\d+$/.test(rawAmount) ||
        !Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 2147483647) {
      fail("Check the reference, signed whole TZS amount and description on CSV row " + (index + 2) + ".");
    }
    const referenceKey = key(reference);
    const prior = seen.get(referenceKey);
    if (prior && (+prior.day !== +day || prior.amount !== amount)) fail("A reference has conflicting amounts or dates on CSV row " + (index + 2) + ".");
    if (!prior) seen.set(referenceKey, { day, reference, referenceKey, amount, description });
  }
  return { rows: [...seen.values()], count: lines.length };
}

const importCsv = owner(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const account = accountFor(req.body.account);
  const { rows, count } = parseCsv(req.body.csv);
  const added = await prisma.$transaction(async tx => {
    await lockedShop(tx, shopId);
    const existing = await tx.statementLine.findMany({ where: { shopId, account, referenceKey: { in: rows.map(row => row.referenceKey) } },
      select: { referenceKey: true, day: true, amount: true } });
    const byReference = new Map(existing.map(row => [row.referenceKey, row]));
    const fresh = rows.filter(row => {
      const prior = byReference.get(row.referenceKey);
      if (prior && (+prior.day !== +row.day || prior.amount !== row.amount)) fail("An imported reference conflicts with an existing amount or date. Check the file before importing.", 409);
      return !prior;
    });
    if (fresh.length) await tx.statementLine.createMany({ data: fresh.map(row => ({ ...row, shopId, account })) });
    return fresh.length;
  }, { timeout: 15000 });
  req.audit = { action: "statement.import", resourceType: "shop", resourceId: shopId, metadata: { account, added, repeated: count - added } };
  res.status(added ? 201 : 200).json({ added, repeated: count - added });
});

const list = owner(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const account = accountFor(req.query.account);
  const filter = req.query.status || "OPEN";
  if (!["OPEN", "MATCHED", "SUSPENSE", "CLEARED", "EXCLUDED", "ALL"].includes(filter)) fail("Choose a statement status.");
  const start = businessDate(req.query.from);
  const through = businessDate(req.query.through);
  if (start > through) fail("Check the statement date range.");
  const base = { shopId, account, day: { gte: start, lte: through } };
  const unmatchedBooks = { shopId, day: base.day, AND: [movementWhere(account), comparable],
    reversalOfId: null, reversal: null, statementMatches: { none: { account } } };
  const closing = { shopId, day: { lte: through } };
  const [lines, states, unmatchedDebits, unmatchedCredits, bookDebit, bookCredit, suspense, bookRows] = await prisma.$transaction([
    prisma.statementLine.findMany({ where: { ...base, ...(filter === "ALL" ? {} : { status: filter }) },
      select: lineFields, orderBy: [{ day: "desc" }, { id: "desc" }], skip: (page(req.query.page) - 1) * 25, take: 26 }),
    prisma.statementLine.groupBy({ where: base, by: ["status"], _count: true, _sum: { amount: true } }),
    prisma.journalEntry.aggregate({ where: { ...unmatchedBooks, debit: account }, _count: true, _sum: { amount: true } }),
    prisma.journalEntry.aggregate({ where: { ...unmatchedBooks, credit: account }, _count: true, _sum: { amount: true } }),
    prisma.journalEntry.aggregate({ where: { ...closing, debit: account }, _sum: { amount: true } }),
    prisma.journalEntry.aggregate({ where: { ...closing, credit: account }, _sum: { amount: true } }),
    prisma.statementLine.groupBy({ where: { shopId, account, status: "SUSPENSE" }, by: ["status"], _count: true }),
    prisma.journalEntry.findMany({ where: unmatchedBooks, select: entryFields, orderBy: [{ day: "desc" }, { id: "desc" }],
      skip: (page(req.query.bookPage) - 1) * 25, take: 26 }),
  ], { isolationLevel: "RepeatableRead" });
  res.set("Cache-Control", "private, no-store");
  res.json({ lines: lines.slice(0, 25), more: lines.length > 25, states, suspenseCount: suspense[0]?._count || 0,
    bookRows: bookRows.slice(0, 25), booksMore: bookRows.length > 25,
    bookBalance: (bookDebit._sum.amount || 0) - (bookCredit._sum.amount || 0),
    unmatchedBookCount: unmatchedDebits._count + unmatchedCredits._count,
    unmatchedBookNet: (unmatchedDebits._sum.amount || 0) - (unmatchedCredits._sum.amount || 0) });
});

async function findLine(req, db, shopId) {
  const row = await db.statementLine.findFirst({ where: { id: req.params.id, shopId },
    include: { matches: { include: { entry: { select: entryFields } } } } });
  if (!row) fail("Statement line not found.", 404);
  return row;
}

const offsetDay = (date, days) => new Date(+date + days * 86400000);
const sameGroup = (a, b) => a.sourceId && a.sourceId === b.sourceId && ["Sale", "Sale tax"].includes(a.sourceType)
  && ["Sale", "Sale tax"].includes(b.sourceType) && +a.day === +b.day;
async function candidates(db, row) {
  if (row.status !== "OPEN") return [];
  const entries = await db.journalEntry.findMany({ where: {
    shopId: row.shopId, day: { gte: offsetDay(row.day, -7), lte: offsetDay(row.day, 7) },
    amount: { lte: Math.abs(row.amount) }, ...(row.amount > 0 ? { debit: row.account } : { credit: row.account }),
    AND: [comparable], reversalOfId: null, reversal: null, statementMatches: { none: { account: row.account } },
  }, select: entryFields, take: 201, orderBy: [{ day: "desc" }, { id: "desc" }] });
  const groups = new Map();
  for (const entry of entries.slice(0, 200)) {
    const id = sameGroup(entry, entry) ? entry.sourceId + ":" + entry.day.toISOString() : entry.id;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(entry);
  }
  // References are read from the originating transaction. Journal text may only have a shortened ID.
  const sources = [...new Set(entries.map(entry => entry.sourceId).filter(Boolean))];
  const references = new Map();
  if (sources.length) {
    const found = await db.$queryRaw`
      SELECT id, 'Sale' AS kind, "paymentRef" AS ref FROM sales WHERE "shopId" = ${row.shopId} AND id = ANY(${sources}::text[])
      UNION ALL SELECT p.id, 'Debt payment', p."paymentRef" FROM debt_payments p JOIN debts d ON d.id = p."debtId"
        WHERE d."shopId" = ${row.shopId} AND p.id = ANY(${sources}::text[])
      UNION ALL SELECT p.id, 'Quote deposit', p."paymentRef" FROM quotation_payments p JOIN quotations q ON q.id = p."quotationId"
        WHERE q."shopId" = ${row.shopId} AND p.id = ANY(${sources}::text[])
      UNION ALL SELECT id, 'Paid at receipt', "paymentReference" FROM stock_receipts WHERE "shopId" = ${row.shopId} AND id = ANY(${sources}::text[])
      UNION ALL SELECT id, 'Supplier payment', "paymentReference" FROM supplier_payments WHERE "shopId" = ${row.shopId} AND id = ANY(${sources}::text[])
      UNION ALL SELECT id, 'Sale refund', "paymentRef" FROM sale_returns WHERE "shopId" = ${row.shopId} AND id = ANY(${sources}::text[])
      UNION ALL SELECT id, 'Refund recovery', "paymentRef" FROM sale_return_reversals WHERE "shopId" = ${row.shopId} AND id = ANY(${sources}::text[])`;
    for (const entry of found) if (entry.ref) references.set(entry.kind + ":" + entry.id, entry.ref);
  }
  return [...groups.values()].filter(entries => entries.reduce((sum, e) => sum + signed(e, row.account), 0) === row.amount)
    .map(entries => {
      const first = entries[0];
      const reference = references.get((first.sourceType === "Sale tax" ? "Sale" : first.sourceType) + ":" + first.sourceId) || null;
      return { entries, reference, exactReference: Boolean(reference && key(reference) === row.referenceKey) };
    }).sort((a, b) => Number(b.exactReference) - Number(a.exactReference) || Math.abs(+a.entries[0].day - +row.day) - Math.abs(+b.entries[0].day - +row.day));
}

const detail = owner(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const result = await prisma.$transaction(async tx => {
    const line = await findLine(req, tx, shopId);
    const suggestions = await candidates(tx, line);
    const { shopId: _shopId, referenceKey: _referenceKey, events, ...visible } = line;
    const history = events.map(({ action, at, reason, day }) => ({ action, at, reason, day }));
    return { line: { ...visible, events: history }, suggestions: suggestions.slice(0, 30) };
  }, { isolationLevel: "RepeatableRead" });
  res.set("Cache-Control", "private, no-store");
  res.json(result);
});

async function postEntry(tx, row, shop, input) {
  const day = businessDate(input.day);
  const latestPosting = row.events.findLast(event => event.entryId);
  if (day < row.day || (latestPosting && day < new Date(latestPosting.day + "T00:00:00Z"))) {
    fail("Choose a posting date on or after the statement date and previous posting.");
  }
  if (shop.journalClosedThrough && day <= shop.journalClosedThrough) fail("This journal period is locked. Choose an open day.", 409);
  const { debit, credit, memo, sourceType, reversalOfId } = input;
  return tx.journalEntry.create({ data: {
    shopId: row.shopId, day, debit, credit, amount: Math.abs(row.amount), memo,
    requestKey: "statement:" + randomUUID(), sourceType, sourceId: row.id,
    recordedBy: input.actor, reversalOfId,
  } });
}

const change = owner(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const { action, requestKey, entryIds, category, day, confirm } = req.body;
  if (entryIds !== undefined && (!Array.isArray(entryIds) || entryIds.length > 2 || entryIds.some(id => typeof id !== "string" || id.length > 100))) fail("Check the selected entries.");
  const reason = typeof req.body.reason === "string" ? req.body.reason.trim() : "";
  if (typeof requestKey !== "string" || !/^[a-f0-9-]{16,80}$/i.test(requestKey) || reason.length > 240) fail("Check the reason or retry key.");
  const signature = JSON.stringify([action, entryIds, category, day, confirm, reason]);
  const actor = req.user.userId;
  const result = await prisma.$transaction(async tx => {
    const shop = await lockedShop(tx, shopId);
    const row = await findLine(req, tx, shopId);
    const prior = row.events.find(event => event.requestKey === requestKey);
    if (prior) {
      if (prior.signature !== signature) fail("This retry key belongs to a different action.", 409);
      return { status: row.status, replay: true };
    }
    let status;
    let posted;
    if (action === "MATCH" && row.status === "OPEN") {
      if (!Array.isArray(entryIds) || !entryIds.length || entryIds.length > 2 || entryIds.some(id => typeof id !== "string") ||
          new Set(entryIds).size !== entryIds.length || confirm !== true) fail("Select matching journal entries and confirm.");
      const entries = await tx.journalEntry.findMany({ where: { id: { in: entryIds }, shopId, AND: [movementWhere(row.account), comparable],
        statementMatches: { none: { account: row.account } }, reversalOfId: null, reversal: null }, select: entryFields });
      if (entries.length !== entryIds.length || entries.some(e => Math.sign(signed(e, row.account)) !== Math.sign(row.amount)) ||
          entries.reduce((sum, e) => sum + signed(e, row.account), 0) !== row.amount ||
          (entries.length === 2 && !sameGroup(entries[0], entries[1]))) fail("These journal entries are no longer eligible for this amount and account.", 409);
      const first = entries[0];
      if (sameGroup(first, first)) {
        const legs = await tx.journalEntry.count({ where: { shopId, sourceId: first.sourceId, day: first.day,
          sourceType: { in: ["Sale", "Sale tax"] }, ...movementWhere(row.account) } });
        if (legs !== entries.length) fail("Match the sale and its tax together.", 409);
      }
      if (entries.some(e => Math.abs(+e.day - +row.day) > 7 * 86400000)) fail("Choose entries within seven days of the statement date.");
      await tx.statementMatch.createMany({ data: entryIds.map(entryId => ({ lineId: row.id, account: row.account, entryId })) });
      status = "MATCHED";
    } else if (action === "UNMATCH" && row.status === "MATCHED" && reason) {
      await tx.statementMatch.deleteMany({ where: { lineId: row.id } });
      status = "OPEN";
    } else if (action === "EXCLUDE" && row.status === "OPEN" && reason) {
      status = "EXCLUDED";
    } else if (action === "RESTORE" && row.status === "EXCLUDED" && reason) {
      status = "OPEN";
    } else if (action === "SUSPENSE" && row.status === "OPEN" && reason && confirm === true) {
      const incoming = row.amount > 0;
      posted = await postEntry(tx, row, shop, { day, actor, sourceType: "Statement suspense", memo: reason,
        debit: incoming ? row.account : "SUSPENSE_OUT", credit: incoming ? "SUSPENSE_IN" : row.account });
      status = "SUSPENSE";
    } else if (action === "CLEAR" && row.status === "SUSPENSE" && reason && categories.includes(category)) {
      const incoming = row.amount > 0;
      posted = await postEntry(tx, row, shop, { day, actor, sourceType: "Statement clear", memo: reason,
        debit: incoming ? "SUSPENSE_IN" : category, credit: incoming ? category : "SUSPENSE_OUT" });
      status = "CLEARED";
    } else if ((action === "UNDO_SUSPENSE" && row.status === "SUSPENSE" || action === "UNDO_CLEAR" && row.status === "CLEARED") && reason) {
      const latest = row.events.findLast(event => event.action === (action === "UNDO_CLEAR" ? "CLEAR" : "SUSPENSE"));
      const entry = await tx.journalEntry.findFirstOrThrow({ where: { id: latest.entryId, shopId } });
      if (businessDate(day) < entry.day) fail("Choose a date on or after the previous journal posting.");
      posted = await postEntry(tx, row, shop, { day, actor, sourceType: "Statement reversal", memo: reason,
        debit: entry.credit, credit: entry.debit, reversalOfId: entry.id });
      status = action === "UNDO_CLEAR" ? "SUSPENSE" : "OPEN";
    } else {
      fail("Choose an available action and enter a reason when required.", 409);
    }
    const event = { action, requestKey, signature, reason, actor, at: new Date().toISOString(),
      ...(entryIds ? { entryIds } : {}), ...(posted ? { day, entryId: posted.id } : {}), ...(category ? { category } : {}) };
    await tx.statementLine.update({ where: { id: row.id }, data: { status, events: [...row.events, event] } });
    return { status };
  });
  if (!result.replay) req.audit = { action: "statement." + action.toLowerCase(), resourceType: "statement_line", resourceId: req.params.id };
  res.json(result);
});

module.exports = { importCsv, list, detail, change };
