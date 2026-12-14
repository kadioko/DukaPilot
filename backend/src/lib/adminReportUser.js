// Keep payment evidence out of merchant-facing report responses.
module.exports = {
  id: true, name: true, phone: true, role: true,
  shop: { select: {
    id: true, name: true, plan: true, subscriptionEndsAt: true,
    subscriptionPayments: {
      where: { status: "CONFIRMED" }, orderBy: [{ paidAt: "desc" }, { id: "desc" }], take: 1,
      select: { amount: true, reference: true, paidAt: true, method: true, sourceReportId: true },
    },
  } },
};
