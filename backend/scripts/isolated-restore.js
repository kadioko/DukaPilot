#!/usr/bin/env node

// Restore a local backup in an ephemeral, network-isolated PostgreSQL server.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { createHash, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { performance } = require("node:perf_hooks");

const archive = process.argv[2];
assert(archive && archive.endsWith(".dump"), "Pass a PostgreSQL .dump backup with its checksum manifest.");
const file = path.resolve(archive);
const manifest = JSON.parse(fs.readFileSync(file + ".json", "utf8"));
const actualHash = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
assert(manifest.sha256 === actualHash && manifest.bytes === fs.statSync(file).size, "The backup does not match its manifest.");

const name = "dukapilot-restore-" + randomUUID().slice(0, 8);
const db = "dukapilot_restore";
function docker(args, quiet = false) {
  const result = spawnSync("docker", args, { encoding: "utf8", windowsHide: true, timeout: 120000,
    stdio: quiet ? "ignore" : ["ignore", "pipe", "pipe"] });
  if (quiet) return result.status === 0;
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("Docker " + args[0] + " failed: " + (result.stderr || "").trim());
  return result.stdout.trim();
}
const exec = (...args) => docker(["exec", name, ...args]);
const sql = query => exec("psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", db, "-c", query);

async function main() {
  const start = performance.now();
  docker(["run", "--detach", "--rm", "--name", name, "--network", "none",
    "--tmpfs", "/var/lib/postgresql/data:rw,noexec,nosuid,size=512m",
    "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "-e", "POSTGRES_DB=" + db, "postgres:17"]);
  try {
    let ready = false;
    for (let attempt = 0; attempt < 45 && !ready; attempt++) {
      ready = docker(["exec", name, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"], true);
      if (!ready) await new Promise(resolve => setTimeout(resolve, 1000));
    }
    assert(ready, "The isolated PostgreSQL server did not become ready.");
    docker(["cp", file, name + ":/tmp/backup.dump"]);
    exec("pg_restore", "-U", "postgres", "--dbname=" + db, "--no-owner", "--no-privileges", "--exit-on-error", "/tmp/backup.dump");
    const summary = JSON.parse(sql(`
      SELECT json_build_object(
        'migrations', (SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
        'shops', (SELECT count(*) FROM shops),
        'sales', (SELECT count(*) FROM sales),
        'receipts', (SELECT count(*) FROM stock_receipts),
        'journalEntries', (SELECT count(*) FROM journal_entries),
        'statementLines', (SELECT count(*) FROM statement_lines),
        'statementMatches', (SELECT count(*) FROM statement_matches),
        'journalTriggers', (SELECT count(*) FROM pg_trigger WHERE tgname LIKE 'book_%' AND tgenabled = 'O' AND NOT tgisinternal),
        'unvalidatedConstraints', (SELECT count(*) FROM pg_constraint WHERE NOT convalidated AND connamespace = 'public'::regnamespace))`));
    assert(summary.migrations > 0 && summary.journalTriggers > 0 && summary.unvalidatedConstraints === 0, "Restored schema checks failed.");
    console.log(JSON.stringify({ backup: path.basename(file), elapsedMs: Math.round(performance.now() - start), ...summary }));
  } finally {
    docker(["stop", name]);
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
