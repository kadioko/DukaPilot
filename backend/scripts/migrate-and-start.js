/**
 * Railway startup script.
 * Runs prisma migrate deploy using DATABASE_MIGRATE_URL (public TCP proxy)
 * so it works before Railway's private network is fully available.
 * Fail startup if the database cannot be migrated.
 */
const { execSync } = require("child_process");
const path = require("path");

const appRoot = path.resolve(__dirname, "..");
// Match the datasource precedence in prisma.config.js.
const migrateUrl = process.env.DATABASE_MIGRATE_URL || process.env.DATABASE_URL;

console.log("Attempting prisma migrate deploy...");
try {
  execSync("npm run db:deploy", {
    stdio: "inherit",
    cwd: appRoot,
    env: { ...process.env, DATABASE_URL: migrateUrl },
  });
  console.log("Migrations complete.");
} catch (err) {
  const msg = err.message || "";
  // Non-fatal: schema is already current or no pending migrations
  if (
    msg.includes("already applied") ||
    msg.includes("no pending migrations") ||
    msg.includes("up to date")
  ) {
    console.log("No pending migrations — schema already current.");
  } else {
    // Fatal: unexpected migration failure — exit so Railway restarts rather than
    // serving traffic with a potentially outdated schema
    console.error("FATAL: Migration failed unexpectedly:", msg);
    process.exit(1);
  }
}

require(path.resolve(appRoot, "src/app.js"));
