// Read-only operational summary. Never print provider IDs or customer information.
const { Client } = require("pg");

async function main() {
  const connectionString = process.env.DATABASE_MIGRATE_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new Error("No database configured");
  const client = new Client({ connectionString, connectionTimeoutMillis: 8000, statement_timeout: 6000 });
  await client.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const { rows } = await client.query(`
      SELECT CASE WHEN "failureCode" ~ '^[A-Za-z_]{1,60}$' THEN "failureCode"
                  WHEN "failureCode" IS NULL THEN 'UNCLASSIFIED' ELSE 'OTHER' END AS reason,
             ("providerId" IS NOT NULL) AS has_transfer_reference,
             count(*)::int AS count, min("createdAt") AS oldest, max("updatedAt") AS last_update
      FROM merchant_wallet_transactions
      WHERE kind='SUBSCRIPTION' AND status='COMPLETED'
        AND ("providerId" IS NULL OR lower(coalesce("providerStatus", '')) <> 'completed')
      GROUP BY 1, 2 ORDER BY 4 LIMIT 25`);
    const balances = await client.query(`
      SELECT s."isDemo", count(*)::int AS wallets, sum(w."balanceTzs") AS total,
        count(*) FILTER (WHERE w."balanceTzs" <> coalesce(e.net,0))::int AS mismatched_wallets
      FROM merchant_wallets w JOIN shops s ON s.id=w."businessShopId"
      LEFT JOIN (SELECT "walletId", sum(CASE WHEN direction='CREDIT' THEN "amountTzs" ELSE -"amountTzs" END) AS net
                 FROM merchant_wallet_entries GROUP BY "walletId") e ON e."walletId"=w.id
      GROUP BY 1`);
    const entries = await client.query(`
      SELECT s."isDemo", e.type, e.direction, count(*)::int AS count, sum(e."amountTzs") AS total
      FROM merchant_wallet_entries e JOIN shops s ON s.id=e."shopId" GROUP BY 1,2,3 ORDER BY 1,2`);
    const adjustments = await client.query(`
      SELECT s."isDemo", coalesce(e.description ~* 'demo|test|jaribio|seed|synthetic|sandbox|qa[^a-z]',false) AS test_label,
             count(*)::int AS entries, sum(CASE WHEN direction='CREDIT' THEN e."amountTzs" ELSE -e."amountTzs" END) AS net
      FROM merchant_wallet_entries e JOIN shops s ON s.id=e."shopId"
      WHERE e.type IN ('ADMIN_ADJUSTMENT_CREDIT','ADMIN_ADJUSTMENT_DEBIT') GROUP BY 1,2`);
    console.log(JSON.stringify({ outstandingGroups: rows, balances: balances.rows, entries: entries.rows, adjustments: adjustments.rows }));
  } finally {
    await client.query("ROLLBACK").finally(() => client.end());
  }
}

main().catch((error) => {
  console.error("Treasury diagnostics unavailable", error.code || "CONNECTION_ERROR");
  process.exitCode = 1;
});
