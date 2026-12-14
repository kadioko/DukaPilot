const crypto = require("node:crypto");
const prisma = require("../lib/prisma");
const { cashSessionActorId } = require("../lib/cashSession");
const { getShopIdForUser } = require("../lib/shopAccess");
const { dailyCollections, dayRange } = require("../services/dailyCollections.service");

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
const hash = data => crypto.createHash("sha256").update(JSON.stringify(data)).digest("hex");
const toDate = day => new Date(day + "T00:00:00Z");
const dateKey = date => date.toISOString().slice(0, 10);
const revision = summary => hash([summary.day, summary.methods.map(m => [m.method, m.net, m.count, m.missing, m.duplicates])]);

const list = wrap(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const actor = cashSessionActorId(req.user);
  const summary = await dailyCollections(prisma, shopId, req.query.day);
  const token = revision(summary);
  const records = await prisma.collectionReview.findMany({
    where: { shopId, day: toDate(summary.day) }, orderBy: [{ recordedAt: "desc" }, { id: "desc" }], take: 20,
  });
  res.set("Cache-Control", "private, no-store");
  res.json({ ...summary, revision: token, reviews: records.map((record, index) => ({
    id: record.id, recordedAt: record.recordedAt, approvedAt: record.approvedAt, note: record.note,
    methods: record.snapshot.methods, stale: record.snapshot.revision !== token,
    canApprove: index === 0 && !record.approvedAt && record.recordedBy !== actor && record.snapshot.revision === token,
  })) });
});

const save = wrap(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const recordedBy = cashSessionActorId(req.user);
  const { day, actual, requestKey, revision: expected } = req.body;
  const note = String(req.body.note || "").trim();
  if (!day || typeof requestKey !== "string" || !/^[a-f0-9-]{16,80}$/i.test(requestKey) || !actual || typeof actual !== "object" || note.length > 500) {
    fail("Provide a date, statement amounts, a retry key and at most 500 characters of notes.");
  }
  dayRange(day);
  const fingerprint = hash([day, recordedBy, expected, Object.entries(actual).sort(), note]);
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM shops WHERE id = ${shopId} FOR UPDATE`;
    const prior = await tx.collectionReview.findUnique({ where: { shopId_requestKey: { shopId, requestKey } } });
    if (prior) {
      if (prior.fingerprint !== fingerprint) fail("This retry key belongs to another review.", 409);
      return { id: prior.id, replay: true };
    }
    const summary = await dailyCollections(tx, shopId, day);
    if (revision(summary) !== expected) fail("Collections changed. Reload before saving.", 409);
    const methods = summary.methods.map(row => {
      const amount = actual[row.method];
      if (!Number.isSafeInteger(amount) || Math.abs(amount) > 9999999999999) fail("Enter whole TZS for each channel.");
      return { ...row, actual: amount, difference: amount - row.net };
    });
    if (methods.some(row => row.difference !== 0) && !note) fail("Explain the differences before saving.");
    return tx.collectionReview.create({ data: {
      shopId, day: toDate(day), recordedBy, requestKey, fingerprint, note, snapshot: { revision: expected, methods },
    }, select: { id: true } });
  });
  req.audit = { action: "collections.record", resourceType: "collection_review", resourceId: result.id, metadata: { day } };
  res.status(result.replay ? 200 : 201).json(result);
});

const approve = wrap(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const actor = cashSessionActorId(req.user);
  const id = req.params.id;
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM shops WHERE id = ${shopId} FOR UPDATE`;
    const review = await tx.collectionReview.findFirst({ where: { id, shopId } });
    if (!review) fail("Review not found.", 404);
    if (review.recordedBy === actor) fail("A different manager or the owner must sign off.", 403);
    if (review.approvedBy === actor) return { id, approvedAt: review.approvedAt };
    if (review.approvedAt) fail("Already approved.", 409);
    const latest = await tx.collectionReview.findFirst({
      where: { shopId, day: review.day }, orderBy: [{ recordedAt: "desc" }, { id: "desc" }], select: { id: true },
    });
    if (latest.id !== id) fail("Review the latest comparison.", 409);
    const summary = await dailyCollections(tx, shopId, dateKey(review.day));
    if (revision(summary) !== review.snapshot.revision) fail("Collections changed. Save a new comparison.", 409);
    return tx.collectionReview.update({ where: { id }, data: { approvedAt: new Date(), approvedBy: actor },
      select: { id: true, approvedAt: true } });
  });
  req.audit = { action: "collections.approve", resourceType: "collection_review", resourceId: id };
  res.json(result);
});

module.exports = { list, save, approve };
