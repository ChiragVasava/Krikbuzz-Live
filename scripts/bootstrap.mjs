// Repeatable setup for the local Docker profile, never for a hosted database.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { parseEnv } from "node:util";
import { readFileSync } from "node:fs";

function run(command, ...args) {
  execFileSync(command, args, { stdio: "inherit" });
}
function npm(...args) {
  run(process.execPath, process.env.npm_execpath, ...args);
}

if (!existsSync(".env")) await import("./setup.mjs");
const local = parseEnv(readFileSync(".env", "utf8"));
const url = new URL(local.DATABASE_URL);
if (
  url.host !== "127.0.0.1:55439" ||
  url.pathname !== "/krik" ||
  url.username !== "kb" ||
  url.search ||
  (process.env.DATABASE_URL && process.env.DATABASE_URL !== local.DATABASE_URL)
) {
  throw Error(
    "Expected the local Compose configuration. See README for external PostgreSQL.",
  );
}

npm("ci", "--include=dev");
run("docker", "compose", "up", "-d", "--wait", "db");
npm("run", "migrate");
npm("run", "seed");
const { default: pg } = await import("pg");
const client = new pg.Client({ connectionString: local.DATABASE_URL });
await client.connect();
try {
  for (const name of ["krik_demo", "krik_test", "krik_capture"]) {
    const result = await client.query(
      "SELECT 1 FROM pg_database WHERE datname=$1",
      [name],
    );
    // Identifiers come exclusively from the fixed list above.
    if (!result.rowCount) await client.query('CREATE DATABASE "' + name + '"');
    console.log(name + ": ready");
  }
} finally {
  await client.end();
}
npm("run", "build");
console.log("Ready. Choose npm run demo (3100) or npm start (3000).");
