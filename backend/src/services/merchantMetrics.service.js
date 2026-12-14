const { priceSubscription } = require("../lib/subscriptionPricing");
const { startOfTanzaniaDay } = require("../lib/businessTime");

async function merchantMetrics(db, now = new Date()) {
  const today = startOfTanzaniaDay(now);
  const from = new Date(+today - 30 * 86400000);
  const plans = await db.shop.groupBy({
    by: ["plan", "additionalBranchSlots"],
    where: { isDemo: false, isActive: true, parentShopId: null, plan: { in: ["BASIC", "PRO"] },
      subscriptionEndsAt: { gt: now }, subscriptionPayments: { some: { status: "CONFIRMED", kind: "RENEWAL", amount: { gt: 0 } } } },
    _count: { id: true },
  });
  const monthlyPlanValue = plans.reduce((sum, plan) =>
    sum + priceSubscription(plan, {}).monthlyAmount * plan._count.id, 0);
  // Use only completed Tanzania calendar days. Each business contributes once,
  // even when an owner runs several branches.
  const [cohort] = await db.$queryRaw`
    WITH businesses AS (
      SELECT id, "createdAt" AS joined,
        date_trunc('day', "createdAt" + interval '3 hours') - interval '3 hours' AS day
      FROM shops WHERE "parentShopId" IS NULL AND NOT "isDemo"
        AND "createdAt" >= ${from} AND "createdAt" < ${today}
    ), activity AS (
      SELECT b.id, b.joined, b.day, min(s."createdAt") AS first_sale,
        bool_or(s."createdAt" >= b.day+interval '1 day' AND s."createdAt" < b.day+interval '2 days') AS next_day,
        bool_or(s."createdAt" >= b.day+interval '7 days' AND s."createdAt" < b.day+interval '8 days') AS day_seven
      FROM businesses b LEFT JOIN shops branch ON (branch.id=b.id OR branch."parentShopId"=b.id) AND NOT branch."isDemo"
      LEFT JOIN sales s ON s."shopId"=branch.id AND s.status='COMPLETED' AND s."createdAt">=b.joined AND s."createdAt"<${today}
      GROUP BY b.id, b.joined, b.day
    )
    SELECT count(*)::int AS businesses, count(first_sale)::int AS activated,
      round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_sale-joined)/60))::numeric)::int AS "medianMinutes",
      count(*) FILTER (WHERE day + interval '2 days' <= ${today})::int AS "eligibleNext",
      count(*) FILTER (WHERE next_day)::int AS "nextDay",
      count(*) FILTER (WHERE day + interval '8 days' <= ${today})::int AS "eligibleSeven",
      count(*) FILTER (WHERE day_seven)::int AS "daySeven",
      count(*) FILTER (WHERE EXISTS (SELECT 1 FROM subscription_payments p WHERE p."shopId"=activity.id
        AND p.status='CONFIRMED' AND p.kind='RENEWAL' AND p.amount>0 AND p."paidAt">=activity.joined AND p."paidAt"<${today}))::int AS converted
    FROM activity`;
  return { ...cohort, monthlyPlanValue, activePaid: plans.reduce((sum, row) => sum + row._count.id, 0) };
}
module.exports = { merchantMetrics };
